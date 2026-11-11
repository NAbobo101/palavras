import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guessMatches, keyWords, words} from '../shared/match.ts';
import {loadPacks} from '../devhost/loadPacks.ts';

test('normaliza acento, maiúscula e pontuação', () => {
  assert.deepEqual(words('PELÉ, Villa-Lobos! Ação'), ['pele', 'villa', 'lobos', 'acao']);
  assert.deepEqual(keyWords('O Rei do Futebol'), ['rei', 'futebol']);
  assert.deepEqual(keyWords('O'), ['o'], 'resposta só com artigo ainda tem o que conferir');
});

test('acerta com mais da metade das palavras importantes (regra do João)', () => {
  const yes: [string, string][] = [
    ['pele', 'Pelé'],
    ['villa lobos', 'Heitor Villa-Lobos'],
    ['villalobos', 'Heitor Villa-Lobos'],
    ['Pedro Cabral', 'Pedro Álvares Cabral'],
    ['cabral pedro', 'Pedro Álvares Cabral'],
    ['mar morto', 'Mar Morto'],
    ['rio janeiro', 'Rio de Janeiro'],
    ['riodejaneiro', 'Rio de Janeiro'],
    ['rei leao', 'O Rei Leão'],
    ['ai 5', 'AI-5'],
    ['guerra paraguai', 'Guerra do Paraguai'],
    ['  HOMEM   aranha ', 'Homem-Aranha'],
  ];
  const no: [string, string][] = [
    ['Mar', 'Mar Morto'],
    ['Ronaldo', 'Cristiano Ronaldo'],
    ['Rio', 'Rio de Janeiro'],
    ['Cabral', 'Pedro Álvares Cabral'],
    ['Júpiter Saturno', 'Júpiter'],
    ['de', 'Mar de Aral'],
    ['', 'Pelé'],
    ['Saturno', 'Júpiter'],
  ];
  for (const [g, a] of yes) assert.equal(guessMatches(g, a), true, `"${g}" deveria acertar "${a}"`);
  for (const [g, a] of no) assert.equal(guessMatches(g, a), false, `"${g}" não deveria acertar "${a}"`);
});

test('toda resposta dos temas acerta a si mesma, e quase nenhuma acerta a de outra pergunta', () => {
  const {packs} = loadPacks();
  const answers = packs.flatMap(p => p.questions.map(q => q.a));
  for (const a of answers) assert.ok(guessMatches(a, a), `"${a}" não acerta a si mesma`);
  let cross = 0;
  for (const a of answers) for (const b of answers) if (a !== b && keyWords(a).join() !== keyWords(b).join() && guessMatches(a, b)) cross++;
  assert.ok(cross <= 5, `${cross} respostas acertam a de outra pergunta`);
});
