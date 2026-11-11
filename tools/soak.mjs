// Testes longos e de robustez contra a TV (ou o devhost), com o PC no papel do celular.
//
//   node tools/soak.mjs play  --host 192.168.15.4 [--cmds 3000] [--pace 0] [--sample 30] [--csv f.csv]
//   node tools/soak.mjs churn --host ... [--ws 500] [--http 2000] [--burst 40]
//   node tools/soak.mjs stall --host ... [--cmds 400] [--pace ms]   espectador que para de ler; operador joga
//   node tools/soak.mjs ghost --host ...                operador que some sem fechar; quando um
//                                                       celular novo consegue assumir?
//   node tools/soak.mjs bad   --host ...                mensagens malformadas; o app continua de pé?
//
// play: partidas inteiras em laço (setup, revelar, errar/acertar, próxima rodada, nova partida),
// medindo a latência de cada comando até o ack e amostrando a memória da TV (GET /status e o
// cabeçalho do GET /diag) num CSV.
import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs';
import WebSocket from 'ws';

const PORT = 8090;
const args = parseArgs(process.argv.slice(2));
const mode = args._[0];
const host = args.host ?? '127.0.0.1';
const base = `http://${host}:${PORT}`;
const wsUrl = `ws://${host}:${PORT}/ws`;

function parseArgs(list) {
  const out = {_: []};
  for (let i = 0; i < list.length; i++) {
    if (list[i].startsWith('--')) out[list[i].slice(2)] = list[i + 1]?.startsWith('--') || list[i + 1] === undefined ? true : list[++i];
    else out._.push(list[i]);
  }
  return out;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const newId = () => 'soak' + crypto.randomBytes(8).toString('hex');
const now = () => new Date().toISOString().slice(11, 19);
const log = (...a) => console.log(now(), ...a);

function stats(list) {
  if (!list.length) return {n: 0, p50: 0, p95: 0, p99: 0, max: 0};
  const s = [...list].sort((a, b) => a - b);
  const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {n: s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: s[s.length - 1]};
}

async function getJson(path, timeout = 4000) {
  const r = await fetch(base + path, {signal: AbortSignal.timeout(timeout)});
  return r.json();
}

/** /status (memória nativa) + primeira linha do /diag (resumo do app, inclusive heap do JS). */
async function sample() {
  const out = {};
  try {
    const st = await getJson('/status');
    Object.assign(out, st.mem ?? {});
  } catch (e) {
    out.statusErr = String(e.cause?.code ?? e.name ?? e);
  }
  try {
    const r = await fetch(base + '/diag', {signal: AbortSignal.timeout(4000)});
    const text = await r.text();
    const head = JSON.parse(text.split('\n')[0]);
    out.heapMb = head.js?.heapMb ?? '';
    out.allocMb = head.js?.allocMb ?? '';
    out.gcs = head.js?.gcs ?? '';
    out.diagLines = text.split('\n').length;
    out.errors = (text.match(/ERRO/g) ?? []).length;
  } catch (e) {
    out.diagErr = String(e.cause?.code ?? e.name ?? e);
  }
  return out;
}

// ---------------------------------------------------------------- operador (cliente ws)

class Operator {
  constructor(clientId = newId()) {
    this.clientId = clientId;
    this.seq = 0;
    this.view = null;
    this.role = null;
    this.packs = [];
    this.waiters = [];
    this.stateCount = 0;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      const t = setTimeout(() => reject(new Error('sem welcome em 8 s')), 8000);
      ws.on('open', () => ws.send(JSON.stringify({t: 'hello', v: 1, clientId: this.clientId})));
      ws.on('message', raw => {
        const m = JSON.parse(String(raw));
        if (m.t === 'welcome') {
          this.role = m.role;
          this.packs = m.packs;
          this.seq = Math.max(this.seq, m.lastSeq);
        } else if (m.t === 'state') {
          this.view = m.view;
          this.stateCount++;
          if (this.role) {
            clearTimeout(t);
            resolve(this);
          }
        } else if (m.t === 'denied') {
          reject(new Error('denied: ' + m.reason));
        }
        for (const w of [...this.waiters]) w(m);
      });
      ws.on('error', e => reject(e));
      ws.on('close', () => {
        this.closed = true;
        for (const w of [...this.waiters]) w({t: 'closed'});
      });
    });
  }

  /** Manda um comando e espera o ack (e o estado que vem logo depois). Devolve a latência em ms. */
  command(cmd, timeout = 10000) {
    const seq = ++this.seq;
    const t0 = performance.now();
    return new Promise((resolve, reject) => {
      let acked = null;
      const done = (fn, v) => {
        clearTimeout(timer);
        this.waiters = this.waiters.filter(w => w !== waiter);
        fn(v);
      };
      const waiter = m => {
        if (m.t === 'closed') return done(reject, new Error('conexão fechou'));
        if (m.t === 'ack' && m.seq === seq) {
          acked = {ok: m.ok, error: m.error, ms: performance.now() - t0};
          if (!m.ok) return done(resolve, acked);
        } else if (m.t === 'state' && acked) {
          done(resolve, acked);
        }
      };
      const timer = setTimeout(() => done(reject, new Error(`sem ack em ${timeout} ms (${cmd.type})`)), timeout);
      this.waiters.push(waiter);
      this.ws.send(JSON.stringify({t: 'cmd', seq, cmd}));
    });
  }

  /** Próximo comando de uma partida jogada ao acaso. */
  next() {
    const v = this.view;
    switch (v.phase) {
      case 'lobby': {
        const pack = this.packs[Math.floor(Math.random() * this.packs.length)];
        return {type: 'setup', players: ['Ana', 'Bia', 'Caio', 'Duda'], packId: pack.id, rounds: 4};
      }
      case 'choosing': {
        const hidden = v.words.map((_, i) => i).filter(i => !v.revealed.includes(i));
        return {type: 'reveal', index: hidden[Math.floor(Math.random() * hidden.length)]};
      }
      case 'guessing':
        return Math.random() < 0.25 ? {type: 'correct'} : {type: 'wrong'};
      case 'roundEnd':
        return {type: 'nextRound'};
      default:
        return {type: 'newGame'};
    }
  }

  close() {
    this.ws?.close();
  }
}

// ---------------------------------------------------------------- cliente cru (handshake à mão)

/** WebSocket feito à mão: dá para parar de ler, não responder ping e mandar lixo. */
function rawClient({read = true, pong = true} = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(PORT, host);
    let buf = Buffer.alloc(0);
    let open = false;
    const c = {
      sock,
      messages: [],
      send(text) {
        const payload = Buffer.from(text);
        const mask = crypto.randomBytes(4);
        const n = payload.length;
        const head = n < 126 ? Buffer.from([0x81, 0x80 | n]) : Buffer.from([0x81, 0x80 | 126, n >> 8, n & 255]);
        const body = Buffer.from(payload.map((b, i) => b ^ mask[i & 3]));
        sock.write(Buffer.concat([head, mask, body]));
      },
      stopReading() {
        sock.pause();
      },
      closed: false,
    };
    sock.on('connect', () => {
      sock.write(
        `GET /ws HTTP/1.1\r\nHost: ${host}:${PORT}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!open) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return;
        open = true;
        buf = buf.subarray(end + 4);
        resolve(c);
        if (!read) sock.pause();
      }
      while (buf.length >= 2) {
        const op = buf[0] & 15;
        let len = buf[1] & 127;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        if (buf.length < off + len) return;
        const pl = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        if (op === 9 && pong) sock.write(Buffer.from([0x8a, 0x80, 0, 0, 0, 0]));
        if (op === 1) c.messages.push(JSON.parse(pl.toString()));
      }
    });
    sock.on('error', e => (open ? (c.closed = true) : reject(e)));
    sock.on('close', () => (c.closed = true));
    setTimeout(() => !open && reject(new Error('handshake sem resposta')), 8000);
  });
}

// ---------------------------------------------------------------- modos

async function play() {
  const total = Number(args.cmds ?? 3000);
  const pace = Number(args.pace ?? 0);
  const every = Number(args.sample ?? 30) * 1000;
  const csv = args.csv;
  const op = await new Operator().connect();
  log(`operador conectado como ${op.role}; ${op.packs.length} temas; ${total} comandos, pausa ${pace} ms`);
  if (op.role !== 'operator') throw new Error('não virou operador (outro celular no controle?)');
  if (op.view.phase !== 'lobby') await op.command({type: 'newGame'});

  const header = 't,cmds,games,rssKb,hwmKb,vszKb,threads,fds,conns,ws,heapMb,allocMb,gcs,errors,p50,p95,max,failures';
  if (csv) fs.writeFileSync(csv, header + '\n');
  let lat = [];
  const all = [];
  let failures = 0;
  let games = 0;
  let lastSample = 0;
  const t0 = Date.now();
  const doSample = async (i) => {
    const s = await sample();
    const l = stats(lat);
    const row = [Math.round((Date.now() - t0) / 1000), i, games, s.rssKb, s.hwmKb, s.vszKb, s.threads, s.fds, s.conns, s.ws, s.heapMb, s.allocMb, s.gcs, s.errors,
      Math.round(l.p50), Math.round(l.p95), Math.round(l.max), failures];
    if (csv) fs.appendFileSync(csv, row.join(',') + '\n');
    log(`#${i} partidas=${games} rss=${s.rssKb}kB hwm=${s.hwmKb}kB threads=${s.threads} fds=${s.fds} conns=${s.conns} heap=${s.heapMb}MB gcs=${s.gcs} ` +
      `lat p50=${Math.round(l.p50)} p95=${Math.round(l.p95)} max=${Math.round(l.max)} falhas=${failures}${s.statusErr ? ' STATUS:' + s.statusErr : ''}`);
    lat = [];
  };
  await doSample(0);
  for (let i = 1; i <= total; i++) {
    const cmd = op.next();
    if (cmd.type === 'newGame') games++;
    try {
      const r = await op.command(cmd);
      lat.push(r.ms);
      all.push(r.ms);
      if (!r.ok) failures++;
    } catch (e) {
      failures++;
      log(`comando ${i} (${cmd.type}) falhou: ${e.message}`);
      if (op.closed) throw new Error('conexão caiu: a TV fechou ou o app morreu');
    }
    if (pace) await sleep(pace);
    if (Date.now() - lastSample >= every) {
      lastSample = Date.now();
      await doSample(i);
    }
  }
  await doSample(total);
  const s = stats(all);
  log(`FIM: ${s.n} comandos, ${games} partidas, falhas=${failures}, latência p50=${s.p50.toFixed(0)} p95=${s.p95.toFixed(0)} p99=${s.p99.toFixed(0)} max=${s.max.toFixed(0)} ms`);
  op.close();
}

async function churn() {
  const nWs = Number(args.ws ?? 500);
  const nHttp = Number(args.http ?? 2000);
  const burst = Number(args.burst ?? 40);
  log('antes', JSON.stringify(await sample()));
  let wsFail = 0;
  for (let i = 0; i < nWs; i++) {
    try {
      const c = await rawClient();
      c.send(JSON.stringify({t: 'hello', v: 1, clientId: newId()}));
      await sleep(5);
      c.sock.end();
      c.sock.destroy();
    } catch {
      wsFail++;
    }
    if (i % 100 === 99) log(`ws ${i + 1}/${nWs} falhas=${wsFail}`);
  }
  let httpFail = 0;
  for (let i = 0; i < nHttp; i += 10) {
    const rs = await Promise.allSettled(
      Array.from({length: 10}, (_, k) => fetch(base + (k % 2 ? '/' : '/sfx/flip.wav'), {signal: AbortSignal.timeout(5000)}).then(r => r.arrayBuffer())),
    );
    httpFail += rs.filter(r => r.status === 'rejected').length;
    if (i % 500 === 490) log(`http ${i + 10}/${nHttp} falhas=${httpFail}`);
  }
  await sleep(2000);
  log('depois da rotatividade', JSON.stringify(await sample()));

  // Rajada: muitas conexões abertas ao mesmo tempo (paradas no meio do cabeçalho).
  const socks = [];
  for (let i = 0; i < burst; i++) {
    socks.push(await new Promise(res => {
      const s = net.connect(PORT, host, () => res(s));
      s.on('error', () => {});
      s.on('close', () => (s.gone = true));
    }));
    s_write(socks[i]);
  }
  await sleep(1500);
  const mid = await sample();
  const gone = socks.filter(s => s.gone).length;
  log(`rajada de ${burst} conexões penduradas: fechadas pela TV=${gone}; TV agora`, JSON.stringify(mid));
  for (const s of socks) s.destroy();
  await sleep(2000);
  log('depois da rajada', JSON.stringify(await sample()));
  log(`ws falhas=${wsFail}, http falhas=${httpFail}`);
}
function s_write(s) {
  s.write('GET / HTTP/1.1\r\nHost: x\r\n'); // sem a linha em branco: a TV fica esperando o resto
}

async function stall() {
  const total = Number(args.cmds ?? 400);
  const op = await new Operator().connect();
  if (op.role !== 'operator') throw new Error('não virou operador');
  if (op.view.phase !== 'lobby') await op.command({type: 'newGame'});
  await op.command(op.next()); // setup: agora quem entrar é espectador
  const viewer = await rawClient();
  viewer.send(JSON.stringify({t: 'hello', v: 1, clientId: newId()}));
  await sleep(500);
  viewer.stopReading();
  log(`espectador conectado (${viewer.messages.map(m => m.t).join(',')}) e parou de ler; operador joga ${total} comandos`);
  const lat = [];
  let i = 0;
  try {
    for (i = 1; i <= total; i++) {
      const r = await op.command(op.next(), 10000);
      lat.push(r.ms);
      if (args.pace) await sleep(Number(args.pace));
      if (i % 50 === 0) {
        const s = stats(lat.slice(-50));
        log(`#${i} últimos 50: p50=${s.p50.toFixed(0)} max=${s.max.toFixed(0)} ms; espectador ${viewer.closed ? 'DERRUBADO pela TV' : 'ainda conectado'}`);
      }
    }
  } catch (e) {
    log(`TRAVOU no comando ${i}: ${e.message}`);
  }
  const s = stats(lat);
  log(`FIM stall: ${s.n}/${total} comandos, p50=${s.p50.toFixed(0)} p99=${s.p99.toFixed(0)} max=${s.max.toFixed(0)} ms; espectador ${viewer.closed ? 'derrubado' : 'conectado'}`);
  log('TV', JSON.stringify(await sample()));
  viewer.sock.destroy();
  op.close();
}

async function ghost() {
  // O fantasma vira operador, começa uma partida e some: o socket fica aberto, mas ele não lê
  // mais nada e não responde ping (como um celular congelado ou fora de alcance sem RST).
  const g = await rawClient({pong: false});
  const id = newId();
  g.send(JSON.stringify({t: 'hello', v: 1, clientId: id}));
  await sleep(500);
  const welcome = g.messages.find(m => m.t === 'welcome');
  if (welcome?.role !== 'operator') throw new Error('fantasma não virou operador (feche o celular/aba que está no controle)');
  const st = g.messages.filter(m => m.t === 'state').pop();
  let seq = welcome.lastSeq;
  if (st.view.phase !== 'lobby') g.send(JSON.stringify({t: 'cmd', seq: ++seq, cmd: {type: 'newGame'}}));
  await sleep(300);
  g.send(JSON.stringify({t: 'cmd', seq: ++seq, cmd: {type: 'setup', players: ['Ana', 'Bia'], packId: welcome.packs[0].id, rounds: 2}}));
  await sleep(500);
  g.stopReading();
  const t0 = Date.now();
  log('fantasma é o operador, partida começou, e ele sumiu. Testando um celular novo a cada 5 s...');
  while (Date.now() - t0 < Number(args.max ?? 120) * 1000) {
    await sleep(5000);
    const probe = new Operator();
    try {
      await probe.connect();
      const secs = Math.round((Date.now() - t0) / 1000);
      log(`${secs}s: celular novo entrou como ${probe.role}`);
      probe.close();
      if (probe.role === 'operator') {
        log(`RESULTADO: a TV soltou o fantasma; um celular novo assumiu depois de ${secs} s`);
        g.sock.destroy();
        return;
      }
    } catch (e) {
      log('sonda falhou:', e.message);
    }
  }
  log(`RESULTADO: depois de ${args.max ?? 120} s a TV ainda achava que o fantasma era o operador`);
  g.sock.destroy();
}

async function bad() {
  const c = await rawClient();
  const id = newId();
  c.send(JSON.stringify({t: 'hello', v: 1, clientId: id}));
  await sleep(400);
  const welcome = c.messages.find(m => m.t === 'welcome');
  log('papel:', welcome?.role);
  let seq = welcome?.lastSeq ?? 0;
  const st = c.messages.filter(m => m.t === 'state').pop();
  if (st?.view.phase !== 'lobby') c.send(JSON.stringify({t: 'cmd', seq: ++seq, cmd: {type: 'newGame'}}));
  const payloads = [
    'isto não é json',
    'null',
    '[]',
    '{"t":"cmd"}',
    JSON.stringify({t: 'cmd', seq: ++seq, cmd: null}),
    JSON.stringify({t: 'cmd', seq: ++seq, cmd: {type: 'reveal', index: '3'}}),
    JSON.stringify({t: 'cmd', seq: ++seq, cmd: {type: 'setup', players: 'Ana', packId: 'x'}}),
    JSON.stringify({t: 'cmd', seq: ++seq, cmd: {type: 'setup', players: [{toString: 1}, 'B'], packId: welcome?.packs[0].id}}),
    JSON.stringify({t: 'cmd', seq: ++seq, cmd: {type: 'setup', players: ['A', 'B'], packId: {toString: 1}, rounds: {valueOf: 1}}}),
    JSON.stringify({t: 'hello', v: 1, clientId: {toString: 1}}),
    'x'.repeat(5000),
  ];
  for (const p of payloads) {
    c.send(p);
    await sleep(300);
    let alive = true;
    try {
      await getJson('/status', 3000);
    } catch {
      alive = false;
    }
    log(`${alive ? 'TV de pé ' : 'TV NÃO RESPONDE'} depois de: ${p.slice(0, 90)}`);
    if (!alive) break;
  }
  const r = await fetch(base + '/diag', {signal: AbortSignal.timeout(4000)}).then(r => r.text()).catch(e => 'diag falhou: ' + e);
  log('últimas linhas do /diag:\n' + r.split('\n').slice(-12).join('\n'));
  c.sock.destroy();
}

const modes = {play, churn, stall, ghost, bad};
if (!modes[mode]) {
  console.error('uso: node tools/soak.mjs play|churn|stall|ghost|bad --host <ip> [...]');
  process.exit(1);
}
modes[mode]().then(
  () => process.exit(0),
  e => {
    log('ERRO:', e.message);
    process.exit(1);
  },
);
