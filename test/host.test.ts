import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GameHost} from '../shared/host.ts';
import type {HostInfo} from '../shared/host.ts';
import type {Command, Pack, View} from '../shared/game.ts';
import {PROTOCOL_VERSION} from '../shared/protocol.ts';
import type {ServerMsg} from '../shared/protocol.ts';

const pack: Pack = {
  id: 'teste',
  name: 'Teste',
  questions: [
    {q: 'qual é a capital do Brasil?', a: 'Brasília'},
    {q: 'qual é o maior planeta?', a: 'Júpiter'},
  ],
};

// Servidor falso: guarda o que cada conexão recebeu.
function setup() {
  const inbox = new Map<number, ServerMsg[]>();
  const closed: number[] = [];
  const host = new GameHost({
    packs: [pack],
    random: () => 0.9999,
    transport: {
      send(id, text) {
        if (!inbox.has(id)) inbox.set(id, []);
        inbox.get(id)!.push(JSON.parse(text));
        return true;
      },
      close(id) {
        closed.push(id);
      },
    },
  });
  let nextId = 1;
  const connect = (clientId: string) => {
    const id = nextId++;
    host.handleEvent({type: 'open', id, path: '/ws', addr: '192.168.15.20'});
    host.handleEvent({type: 'msg', id, data: JSON.stringify({t: 'hello', v: PROTOCOL_VERSION, clientId})});
    return id;
  };
  const cmd = (id: number, seq: number, c: Command) =>
    host.handleEvent({type: 'msg', id, data: JSON.stringify({t: 'cmd', seq, cmd: c})});
  const msgs = (id: number) => inbox.get(id) ?? [];
  const last = <T extends ServerMsg['t']>(id: number, t: T) =>
    msgs(id).filter(m => m.t === t).at(-1) as Extract<ServerMsg, {t: T}> | undefined;
  return {host, connect, cmd, msgs, last, closed, inbox};
}

const START: Command = {type: 'setup', players: ['Ana', 'Bia'], packId: 'teste'};

test('versão diferente é recusada', () => {
  const t = setup();
  t.host.handleEvent({type: 'open', id: 7});
  t.host.handleEvent({type: 'msg', id: 7, data: JSON.stringify({t: 'hello', v: 99, clientId: 'celular-aaaa'})});
  assert.match(t.last(7, 'denied')?.reason ?? '', /Versão/);
  assert.deepEqual(t.closed, [7]);
  assert.equal(t.host.info().clients, 0);
});

test('o primeiro celular vira operador e recebe pacotes e estado', () => {
  const t = setup();
  const id = t.connect('celular-aaaa');
  const w = t.last(id, 'welcome');
  assert.equal(w?.role, 'operator');
  assert.equal(w?.lastSeq, 0);
  assert.deepEqual(w?.packs, [{id: 'teste', name: 'Teste', count: 2}]);
  assert.equal(t.last(id, 'state')?.view.phase, 'lobby');
  assert.deepEqual(t.host.info(), {operatorConnected: true, clients: 1});
});

test('comando repetido (mesmo seq) é aplicado uma vez só', () => {
  const t = setup();
  const id = t.connect('celular-aaaa');
  t.cmd(id, 1, START);
  t.cmd(id, 2, {type: 'reveal', index: 0});
  t.cmd(id, 3, {type: 'wrong'});
  t.cmd(id, 3, {type: 'wrong'}); // toque duplo / reenvio
  t.cmd(id, 4, {type: 'reveal', index: 1});
  t.cmd(id, 4, {type: 'reveal', index: 1});
  const s = t.host.state;
  assert.deepEqual(s.revealed, [0, 1]);
  assert.equal(s.turn, 1, 'um erro só: a vez passou uma vez');
  const acks = t.msgs(id).filter(m => m.t === 'ack');
  assert.ok(acks.every(a => a.t === 'ack' && a.ok));
});

test('comando recusado responde com o erro e não muda nada', () => {
  const t = setup();
  const id = t.connect('celular-aaaa');
  t.cmd(id, 1, {type: 'reveal', index: 0});
  const a = t.last(id, 'ack');
  assert.equal(a?.ok, false);
  assert.match(a?.error ?? '', /não é hora/);
  assert.equal(t.host.state.phase, 'lobby');
});

test('reconexão do mesmo celular continua de onde parou', () => {
  const t = setup();
  const a = t.connect('celular-aaaa');
  t.cmd(a, 1, START);
  t.cmd(a, 2, {type: 'reveal', index: 3});
  t.host.handleEvent({type: 'close', id: a});
  assert.equal(t.host.info().operatorConnected, false);

  const b = t.connect('celular-aaaa');
  const w = t.last(b, 'welcome');
  assert.equal(w?.role, 'operator');
  assert.equal(w?.lastSeq, 2, 'o celular continua a numeração daqui');
  assert.equal(t.last(b, 'state')?.view.phase, 'guessing');
  t.cmd(b, 2, {type: 'reveal', index: 3}); // reenvio do que não teve ack
  assert.deepEqual(t.host.state.revealed, [3]);
});

test('aba nova do mesmo celular fecha a antiga', () => {
  const t = setup();
  const a = t.connect('celular-aaaa');
  const b = t.connect('celular-aaaa');
  assert.deepEqual(t.closed, [a]);
  assert.equal(t.last(b, 'welcome')?.role, 'operator');
});

test('no lobby, outro celular assume o controle', () => {
  const t = setup();
  const a = t.connect('celular-aaaa');
  const b = t.connect('celular-bbbb');
  assert.equal(t.last(b, 'welcome')?.role, 'operator');
  assert.equal(t.last(a, 'welcome')?.role, 'viewer', 'o antigo passa a assistir');
  t.cmd(a, 1, START);
  assert.match(t.last(a, 'ack')?.error ?? '', /operador/);
  assert.equal(t.host.state.phase, 'lobby');
});

test('com a partida rolando, quem escaneia o QR só assiste e não vê a resposta', () => {
  const t = setup();
  const op = t.connect('celular-aaaa');
  t.cmd(op, 1, START);
  t.cmd(op, 2, {type: 'reveal', index: 5});
  const spy = t.connect('celular-espiao');
  assert.equal(t.last(spy, 'welcome')?.role, 'viewer');
  const text = JSON.stringify(t.msgs(spy));
  assert.ok(!text.includes('Brasília'), 'resposta não vaza');
  assert.ok(!text.includes('Júpiter'), 'próxima pergunta não vaza');
  assert.ok(text.includes('Brasil?'), 'a palavra revelada aparece');
  assert.equal(t.last(op, 'state')?.view.answer, 'Brasília', 'o operador vê a resposta');
});

test('se o operador some no meio da partida, o próximo celular assume', () => {
  const t = setup();
  const op = t.connect('celular-aaaa');
  t.cmd(op, 1, START);
  t.host.handleEvent({type: 'close', id: op});
  const novo = t.connect('celular-bbbb');
  assert.equal(t.last(novo, 'welcome')?.role, 'operator');
  assert.equal(t.last(novo, 'welcome')?.lastSeq, 0);
  t.cmd(novo, 1, {type: 'reveal', index: 0});
  assert.deepEqual(t.host.state.revealed, [0]);
});

test('a TV recebe a visão de quem assiste e a situação da sala', () => {
  const t = setup();
  const seen: {view: View; info: HostInfo}[] = [];
  t.host.subscribe((view, info) => seen.push({view, info}));
  assert.equal(seen.length, 1, 'chama na hora com o estado atual');
  const op = t.connect('celular-aaaa');
  t.cmd(op, 1, START);
  t.cmd(op, 2, {type: 'reveal', index: 3});
  const last = seen.at(-1)!;
  assert.equal(last.view.phase, 'guessing');
  assert.equal(last.view.words[3], 'capital');
  assert.equal(last.view.answer, null, 'a TV não mostra a resposta antes da hora');
  assert.equal(last.info.operatorConnected, true);
});

test('mensagens estranhas não derrubam nada', () => {
  const t = setup();
  const id = t.connect('celular-aaaa');
  for (const data of ['', 'x', '{}', 'null', '[]', '{"t":"cmd"}', '{"t":"cmd","seq":5,"cmd":null}', 'a'.repeat(5000)])
    t.host.handleEvent({type: 'msg', id, data});
  t.host.handleEvent('não é json');
  t.host.handleEvent({type: 'msg', id: 999, data: '{}'});
  t.host.handleEvent({type: 'http', path: '/', status: 200});
  assert.equal(t.host.state.phase, 'lobby');
});

test('payload hostil (toString/valueOf que não são função) não lança nem muda o estado', () => {
  const logs: string[] = [];
  const host = new GameHost({packs: [pack], log: l => logs.push(l), transport: {send: () => true, close() {}}});
  host.handleEvent({type: 'open', id: 1});
  const hostile = [
    {t: 'hello', v: PROTOCOL_VERSION, clientId: {toString: 1}},
    {t: 'hello', v: PROTOCOL_VERSION, clientId: 'celular-aaaa'},
    {t: 'cmd', seq: 1, cmd: {type: 'setup', players: [{toString: 1}, 'Bia'], packId: 'teste'}},
    {t: 'cmd', seq: 2, cmd: {type: 'setup', players: ['Ana', 'Bia'], packId: {toString: 1}, rounds: {valueOf: 1}}},
    {t: 'cmd', seq: 3, cmd: {type: 'setup', players: 'Ana', packId: 'teste'}},
    {t: 'cmd', seq: 4, cmd: {type: 'reveal', index: '3'}},
    {t: 'cmd', seq: {valueOf: 1}, cmd: {type: 'newGame'}},
  ];
  for (const m of hostile) assert.doesNotThrow(() => host.handleEvent({type: 'msg', id: 1, data: JSON.stringify(m)}));
  assert.equal(host.state.phase, 'lobby');
  assert.ok(logs.some(l => l.startsWith('erro tratando evento')), 'o erro fica no log');
});

test('transporte que falha (celular que não recebe) não quebra o anfitrião', () => {
  let fail = false;
  const host = new GameHost({packs: [pack], transport: {send: () => !fail, close() {}}});
  host.handleEvent({type: 'open', id: 1});
  host.handleEvent({type: 'msg', id: 1, data: JSON.stringify({t: 'hello', v: PROTOCOL_VERSION, clientId: 'celular-aaaa'})});
  fail = true;
  host.handleEvent({type: 'msg', id: 1, data: JSON.stringify({t: 'cmd', seq: 1, cmd: START})});
  assert.equal(host.state.phase, 'choosing');
  host.handleEvent({type: 'close', id: 1});
  assert.deepEqual(host.info(), {operatorConnected: false, clients: 0});
});

test('com dois temas ou mais, "Todos os temas" aparece primeiro na lista do celular', () => {
  const outro: Pack = {id: 'outro', name: 'Outro', questions: [{q: 'um dois três', a: 'x'}]};
  const sent: ServerMsg[] = [];
  const host = new GameHost({packs: [pack, outro], transport: {send: (_id, t) => (sent.push(JSON.parse(t)), true), close() {}}});
  host.handleEvent({type: 'open', id: 1});
  host.handleEvent({type: 'msg', id: 1, data: JSON.stringify({t: 'hello', v: PROTOCOL_VERSION, clientId: 'celular-aaaa'})});
  const w = sent.find(m => m.t === 'welcome') as Extract<ServerMsg, {t: 'welcome'}>;
  assert.deepEqual(w.packs.map(p => [p.id, p.count]), [['todos', 3], ['teste', 2], ['outro', 1]]);
  host.handleEvent({type: 'msg', id: 1, data: JSON.stringify({t: 'cmd', seq: 1, cmd: {type: 'setup', players: ['Ana', 'Bia'], packId: 'todos'}})});
  assert.equal(host.state.phase, 'choosing');
  assert.equal(host.state.deck.length, 3);
});
