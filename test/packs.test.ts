import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadPacks} from '../devhost/loadPacks.ts';
import {indexPacks, validatePack} from '../shared/packs.ts';

test('todos os pacotes de packs/ são válidos', () => {
  const {packs, errors} = loadPacks();
  assert.deepEqual(errors, []);
  assert.ok(packs.length >= 3);
  assert.doesNotThrow(() => indexPacks(packs), 'ids únicos');
});

test('validatePack aponta os problemas', () => {
  assert.ok(validatePack(null).length > 0);
  const bad = validatePack({
    id: 'Com Espaço',
    name: '',
    questions: [
      {q: 'curta', a: 'x'},
      {q: Array.from({length: 21}, (_, i) => `p${i}`).join(' '), a: 'y'},
      {q: 'pergunta sem resposta aqui', a: ''},
      {q: 'pergunta sem resposta aqui', a: 'z'},
      {q: 'dificuldade com acento errado', a: 'w', difficulty: 'Fácil'},
    ],
  });
  const all = bad.join('\n');
  assert.match(all, /"id"/);
  assert.match(all, /falta "name"/);
  assert.match(all, /pergunta 1: tem 1 palavras/);
  assert.match(all, /pergunta 2: tem 21 palavras/);
  assert.match(all, /pergunta 3: falta "a"/);
  assert.match(all, /pergunta 4: repetida/);
  assert.match(all, /pergunta 5: "difficulty"/);
});

test('indexPacks recusa id repetido', () => {
  const p = {id: 'x', name: 'X', questions: [{q: 'a b c', a: 'd'}]};
  assert.throws(() => indexPacks([p, p]), /repetido/);
});
