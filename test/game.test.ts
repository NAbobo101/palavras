import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currentValue, initialState, ranking, reduce, viewFor} from '../shared/game.ts';
import type {Command, Ctx, GameState, Pack} from '../shared/game.ts';

// Pergunta de 10 palavras para conferir a pontuação regressiva do enunciado.
const P10 = {q: 'um dois três quatro cinco seis sete oito nove dez', a: 'contagem'};
const P4 = {q: 'qual é a capital?', a: 'Brasília'};

const pack: Pack = {id: 'teste', name: 'Teste', questions: [P10, P4, {q: 'a b c', a: 'abc'}]};
// random() = 0.999... mantém a ordem original no Fisher-Yates (j = i).
const ctx: Ctx = {packs: {teste: pack}, random: () => 0.9999};

function run(cmds: Command[], from: GameState = initialState()): GameState {
  let s = from;
  for (const c of cmds) {
    const r = reduce(s, c, ctx);
    assert.ok(r.ok, `${c.type} falhou: ${!r.ok ? r.error : ''}`);
    s = r.state;
  }
  return s;
}

function err(s: GameState, c: Command): string {
  const r = reduce(s, c, ctx);
  assert.equal(r.ok, false, `${c.type} deveria falhar`);
  assert.equal(r.state, s, 'estado não muda quando o comando falha');
  return r.ok ? '' : r.error;
}

const setup3: Command = {type: 'setup', players: ['Ana', 'Bia', 'Caio'], packId: 'teste'};

test('setup valida jogadores e pacote', () => {
  const s = initialState();
  assert.match(err(s, {type: 'setup', players: ['Ana'], packId: 'teste'}), /pelo menos 2/);
  assert.match(err(s, {type: 'setup', players: ['Ana', ' ana '], packId: 'teste'}), /repetidos/);
  assert.match(err(s, {type: 'setup', players: ['Ana', '  '], packId: 'teste'}), /nome/);
  assert.match(err(s, {type: 'setup', players: ['Ana', 'Bia'], packId: 'nada'}), /não encontrado/);
  const nine = Array.from({length: 9}, (_, i) => `J${i}`);
  assert.match(err(s, {type: 'setup', players: nine, packId: 'teste'}), /máximo 8/);
});

test('setup começa a primeira rodada com o primeiro jogador', () => {
  const s = run([setup3]);
  assert.equal(s.phase, 'choosing');
  assert.equal(s.turn, 0);
  assert.deepEqual(s.players.map(p => p.name), ['Ana', 'Bia', 'Caio']);
  assert.equal(s.words.length, 10);
  assert.equal(s.answer, 'contagem');
  assert.equal(s.deck.length, 3);
  assert.equal(currentValue(s), 10, 'a rodada vale o número de palavras');
});

test('setup limita o número de rodadas e limpa nomes', () => {
  const s = run([{type: 'setup', players: ['  Ana   Maria ', 'Bia'], packId: 'teste', rounds: 2}]);
  assert.equal(s.deck.length, 2);
  assert.equal(s.players[0].name, 'Ana Maria');
  const all = run([{type: 'setup', players: ['Ana', 'Bia'], packId: 'teste', rounds: 99}]);
  assert.equal(all.deck.length, 3);
});

test('o embaralhamento usa o random injetado', () => {
  const r = reduce(initialState(), setup3, {...ctx, random: () => 0});
  assert.ok(r.ok);
  // Com random() = 0 o Fisher-Yates troca sempre com o índice 0: [P10, P4, abc] -> [P4, abc, P10].
  assert.deepEqual(r.state.deck.map(q => q.a), ['Brasília', 'abc', 'contagem']);
});

test('acerto na primeira palavra revelada vale o total', () => {
  let s = run([setup3, {type: 'reveal', index: 4}]);
  assert.equal(s.phase, 'guessing');
  assert.equal(currentValue(s), 10);
  s = run([{type: 'correct'}], s);
  assert.equal(s.phase, 'roundEnd');
  assert.equal(s.roundWinner, 0);
  assert.equal(s.lastPoints, 10);
  assert.equal(s.players[0].score, 10);
});

test('cada palavra revelada a mais tira um ponto', () => {
  let s = run([setup3, {type: 'reveal', index: 0}, {type: 'wrong'}]);
  assert.equal(s.turn, 1, 'errou: a vez passa');
  assert.equal(currentValue(s), 9, 'errou: o valor cai 1');
  s = run([{type: 'reveal', index: 9}, {type: 'wrong'}], s);
  assert.equal(s.turn, 2);
  assert.equal(currentValue(s), 8);
  s = run([{type: 'reveal', index: 5}], s);
  assert.equal(currentValue(s), 8, 'terceira palavra revelada: vale 8');
  s = run([{type: 'correct'}], s);
  assert.equal(s.players[2].score, 8);
  assert.equal(s.players[0].score + s.players[1].score, 0);
});

test('a vez volta ao primeiro depois do último', () => {
  const s = run([setup3, ...[0, 1, 2].flatMap(i => [{type: 'reveal', index: i} as Command, {type: 'wrong'} as Command])]);
  assert.equal(s.turn, 0);
  assert.equal(currentValue(s), 7);
});

test('revelar exige a fase certa e palavra válida e escondida', () => {
  const s = run([setup3, {type: 'reveal', index: 3}]);
  assert.match(err(s, {type: 'reveal', index: 4}), /não é hora/);
  const c = run([{type: 'wrong'}], s);
  assert.match(err(c, {type: 'reveal', index: 3}), /já foi revelada/);
  assert.match(err(c, {type: 'reveal', index: 10}), /inexistente/);
  assert.match(err(c, {type: 'reveal', index: -1}), /inexistente/);
  assert.match(err(c, {type: 'reveal', index: 1.5}), /inexistente/);
  assert.match(err(c, {type: 'correct'}), /palpite/);
});

test('erro com todas as palavras reveladas encerra sem vencedor', () => {
  // Segunda pergunta tem 4 palavras.
  let s = run([setup3, {type: 'skip'}, {type: 'nextRound'}]);
  assert.equal(s.words.length, 4);
  for (let i = 0; i < 3; i++) s = run([{type: 'reveal', index: i}, {type: 'wrong'}], s);
  s = run([{type: 'reveal', index: 3}], s);
  assert.equal(currentValue(s), 1, 'última palavra vale 1');
  s = run([{type: 'wrong'}], s);
  assert.equal(s.phase, 'roundEnd');
  assert.equal(s.roundWinner, null);
  assert.equal(s.lastPoints, 0);
  assert.ok(s.players.every(p => p.score === 0));
});

test('próxima rodada começa no jogador seguinte ao que abriu a anterior', () => {
  let s = run([setup3, {type: 'reveal', index: 0}, {type: 'wrong'}, {type: 'reveal', index: 1}, {type: 'correct'}]);
  assert.equal(s.roundWinner, 1);
  s = run([{type: 'nextRound'}], s);
  assert.equal(s.phase, 'choosing');
  assert.equal(s.turn, 1, 'Bia abre a segunda rodada');
  assert.deepEqual(s.revealed, []);
  assert.equal(s.lastRevealed, null);
  s = run([{type: 'skip'}, {type: 'nextRound'}], s);
  assert.equal(s.turn, 2, 'Caio abre a terceira');
  s = run([{type: 'skip'}, {type: 'nextRound'}], s);
  assert.equal(s.phase, 'gameEnd', 'acabaram as perguntas');
});

test('nextRound só depois do fim da rodada', () => {
  const s = run([setup3]);
  assert.match(err(s, {type: 'nextRound'}), /não terminou/);
});

test('encerrar e começar de novo mantém os nomes e zera os pontos', () => {
  let s = run([setup3, {type: 'reveal', index: 0}, {type: 'correct'}, {type: 'endGame'}]);
  assert.equal(s.phase, 'gameEnd');
  assert.match(err(s, {type: 'endGame'}), /Não há partida/);
  s = run([{type: 'newGame'}], s);
  assert.equal(s.phase, 'lobby');
  assert.deepEqual(s.players, [
    {name: 'Ana', score: 0},
    {name: 'Bia', score: 0},
    {name: 'Caio', score: 0},
  ]);
  assert.equal(s.deck.length, 0);
});

test('quem assiste não vê palavras escondidas nem a resposta', () => {
  const s = run([setup3, {type: 'reveal', index: 2}]);
  const v = viewFor(s, 'viewer');
  assert.equal(v.words.filter(w => w !== null).length, 1);
  assert.equal(v.words[2], 'três');
  assert.equal(v.answer, null);
  const text = JSON.stringify(v);
  assert.ok(!text.includes('contagem'), 'resposta não vaza');
  assert.ok(!text.includes('Brasília'), 'pergunta futura não vaza');
  assert.equal(v.round, 1);
  assert.equal(v.totalRounds, 3);
  assert.equal(v.value, 10);
});

test('o operador vê a rodada atual inteira, mas não as próximas', () => {
  const s = run([setup3, {type: 'reveal', index: 2}]);
  const v = viewFor(s, 'operator');
  assert.ok(v.words.every(w => w !== null));
  assert.equal(v.answer, 'contagem');
  assert.ok(!JSON.stringify(v).includes('Brasília'));
});

test('no fim da rodada todos veem a pergunta e a resposta', () => {
  const s = run([setup3, {type: 'reveal', index: 2}, {type: 'skip'}]);
  const v = viewFor(s, 'viewer');
  assert.ok(v.words.every(w => w !== null));
  assert.equal(v.answer, 'contagem');
});

test('ranking com empate', () => {
  const r = ranking([
    {name: 'A', score: 5},
    {name: 'B', score: 9},
    {name: 'C', score: 5},
    {name: 'D', score: 1},
  ]);
  assert.deepEqual(
    r.map(p => `${p.place}${p.name}`),
    ['1B', '2A', '2C', '4D'],
  );
});

test('tema misturado: sorteio alterna os temas e a visão mostra o tema da vez', async () => {
  const {mixThemes} = await import('../shared/game.ts');
  const themes = ['A', 'B', 'C'];
  const sizes = [10, 6, 3];
  const questions = themes.flatMap((t, k) =>
    Array.from({length: sizes[k]}, (_, i) => ({q: `pergunta ${t} ${i}`, a: `${t}${i}`, theme: t})),
  );
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let trial = 0; trial < 50; trial++) {
    const deck = mixThemes(questions, random);
    assert.equal(deck.length, questions.length, 'todas as perguntas entram, sem repetir');
    assert.equal(new Set(deck.map(q => q.a)).size, questions.length);
    // Enquanto os 3 temas têm pergunta, cada volta de 3 tem um de cada.
    for (let i = 0; i < 9; i += 3) assert.deepEqual(deck.slice(i, i + 3).map(q => q.theme).sort(), themes);
    // Mesmo tema seguido só quando sobrou um tema só (o A, que é o maior).
    for (let i = 1; i < deck.length; i++)
      if (deck[i].theme === deck[i - 1].theme) assert.ok(i >= 15 && deck[i].theme === 'A', `repetiu ${deck[i].theme} na posição ${i}`);
  }
  const mixed: Pack = {id: 'todos', name: 'Todos os temas', mixed: true, questions};
  const r = reduce(initialState(), {type: 'setup', players: ['Ana', 'Bia'], packId: 'todos', rounds: 6}, {packs: {todos: mixed}, random});
  assert.ok(r.ok);
  const v = viewFor(r.state, 'viewer');
  assert.equal(v.packName, 'Todos os temas');
  assert.ok(themes.includes(v.theme!));
  assert.deepEqual(r.state.deck.slice(0, 3).map(q => q.theme).sort(), themes);
  assert.equal(viewFor(run([{type: 'setup', players: ['Ana', 'Bia'], packId: 'teste'}]), 'viewer').theme, null);
});

test('modo "a TV confere": operador digita, a TV julga e o celular dele não vê nada escondido', () => {
  const typed = (cmds: Command[]) => run([{type: 'setup', players: ['Ana', 'Bia'], packId: 'teste', judge: 'typed'}, ...cmds]);
  let s = typed([{type: 'reveal', index: 0}]);
  assert.equal(s.judge, 'typed');
  const op = viewFor(s, 'operator');
  assert.equal(op.answer, null, 'o operador não vê a resposta');
  assert.deepEqual(op.words.filter(w => w !== null), ['um'], 'nem as palavras escondidas');
  assert.match(err(s, {type: 'correct'}), /digite/);
  assert.match(err(s, {type: 'guess', text: '   '}), /Digite/);

  // Erro: passa a vez e fica registrado o que foi chutado.
  s = run([{type: 'guess', text: 'números'}], s);
  assert.equal(s.phase, 'choosing');
  assert.equal(s.turn, 1);
  assert.deepEqual(s.lastGuess, {player: 0, text: 'números', correct: false});
  s = run([{type: 'reveal', index: 1}], s);
  assert.equal(s.lastGuess, null, 'nova revelação limpa o palpite anterior');

  // Acerto (sem acento, maiúscula): ganha o valor atual.
  s = run([{type: 'guess', text: 'CONTAGEM'}], s);
  assert.equal(s.phase, 'roundEnd');
  assert.equal(s.roundWinner, 1);
  assert.equal(s.players[1].score, 9);
  assert.equal(viewFor(s, 'operator').answer, 'contagem', 'no fim da rodada a resposta aparece');

  // "Passar a vez" sem palpite.
  s = run([{type: 'nextRound'}, {type: 'reveal', index: 0}, {type: 'wrong'}], s);
  assert.deepEqual(s.lastGuess, {player: 1, text: '', correct: false});

  // No modo de sempre, guess é recusado e o operador continua vendo tudo.
  const normal = run([{type: 'setup', players: ['Ana', 'Bia'], packId: 'teste'}, {type: 'reveal', index: 0}]);
  assert.match(err(normal, {type: 'guess', text: 'contagem'}), /Acertou ou Errou/);
  assert.equal(viewFor(normal, 'operator').answer, 'contagem');
});

test('modo "a TV confere": erro com todas as palavras à mostra termina sem pontos', () => {
  let s = run([{type: 'setup', players: ['Ana', 'Bia'], packId: 'teste', judge: 'typed'}, {type: 'skip'}, {type: 'nextRound'}]);
  assert.equal(s.words.length, 4);
  for (let i = 0; i < 3; i++) s = run([{type: 'reveal', index: i}, {type: 'guess', text: 'nada'}], s);
  s = run([{type: 'reveal', index: 3}, {type: 'guess', text: 'nada'}], s);
  assert.equal(s.phase, 'roundEnd');
  assert.equal(s.roundWinner, null);
});
