import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialState, reduce, viewFor} from '../shared/game.ts';
import type {Command, Ctx, GameState} from '../shared/game.ts';
import {sfxFor} from '../shared/sfx.ts';

const ctx: Ctx = {
  packs: {t: {id: 't', name: 'T', questions: [{q: 'a b c', a: 'x'}, {q: 'd e f', a: 'y'}]}},
  random: () => 0.9999,
};

function step(s: GameState, c: Command): GameState {
  const r = reduce(s, c, ctx);
  assert.ok(r.ok);
  return r.state;
}

test('cada transição da partida toca o efeito certo', () => {
  const v = (s: GameState) => viewFor(s, 'viewer');
  let s = step(initialState(), {type: 'setup', players: ['A', 'B'], packId: 't'});
  assert.equal(sfxFor(null, v(s)), null, 'abrir o app ou reconectar: silêncio');
  assert.equal(sfxFor(v(initialState()), v(s)), null, 'começar a partida: silêncio');

  let n = step(s, {type: 'reveal', index: 0});
  assert.equal(sfxFor(v(s), v(n)), 'flip');
  s = n;
  n = step(s, {type: 'wrong'});
  assert.equal(sfxFor(v(s), v(n)), 'wrong');
  s = step(n, {type: 'reveal', index: 1});
  n = step(s, {type: 'correct'});
  assert.equal(sfxFor(v(s), v(n)), 'correct');

  s = step(n, {type: 'nextRound'});
  assert.equal(sfxFor(v(n), v(s)), null);
  s = step(s, {type: 'reveal', index: 0});
  s = step(s, {type: 'wrong'});
  s = step(s, {type: 'reveal', index: 1});
  s = step(s, {type: 'wrong'});
  s = step(s, {type: 'reveal', index: 2});
  n = step(s, {type: 'wrong'});
  assert.equal(n.phase, 'roundEnd');
  assert.equal(sfxFor(v(s), v(n)), 'wrong', 'ninguém acertou');

  s = step(n, {type: 'nextRound'});
  assert.equal(s.phase, 'gameEnd');
  assert.equal(sfxFor(v(n), v(s)), 'fanfare');
});
