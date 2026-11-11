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
      {q: Array.from({length: 25}, (_, i) => `p${i}`).join(' '), a: 'y'},
      {q: 'pergunta sem resposta aqui', a: ''},
      {q: 'pergunta sem resposta aqui', a: 'z'},
      {q: 'dificuldade com acento errado', a: 'w', difficulty: 'Fácil'},
    ],
  });
  const all = bad.join('\n');
  assert.match(all, /"id"/);
  assert.match(all, /falta "name"/);
  assert.match(all, /pergunta 1: tem 1 palavras/);
  assert.match(all, /pergunta 2: tem 25 palavras/);
  assert.match(all, /pergunta 3: falta "a"/);
  assert.match(all, /pergunta 4: repetida/);
  assert.match(all, /pergunta 5: "difficulty"/);
});

test('indexPacks recusa id repetido', () => {
  const p = {id: 'x', name: 'X', questions: [{q: 'a b c', a: 'd'}]};
  assert.throws(() => indexPacks([p, p]), /repetido/);
});

test('"Todos os temas" junta os pacotes, marca a origem e reserva o id', async () => {
  const {mixedPack, MIXED_ID} = await import('../shared/packs.ts');
  const a = {id: 'a', name: 'Tema A', questions: [{q: 'um dois três', a: '1'}]};
  const b = {id: 'b', name: 'Tema B', questions: [{q: 'quatro cinco seis', a: '2'}, {q: 'sete oito nove', a: '3'}]};
  assert.equal(mixedPack([a]), null, 'com um tema só não há o que misturar');
  const m = mixedPack([a, b])!;
  assert.equal(m.id, MIXED_ID);
  assert.equal(m.mixed, true);
  assert.deepEqual(m.questions.map(q => q.theme), ['Tema A', 'Tema B', 'Tema B']);
  assert.equal((a.questions[0] as {theme?: string}).theme, undefined, 'não mexe nos pacotes de origem');
  assert.match(validatePack({...a, id: MIXED_ID}).join('\n'), /reservado/);
  const {packs} = loadPacks();
  assert.doesNotThrow(() => indexPacks([mixedPack(packs)!, ...packs]));
});
