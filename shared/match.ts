// Confere um palpite digitado contra a resposta (modo em que a TV julga e o operador não vê nada).
//
// Regra escolhida pelo João (11/11): o palpite acerta quando tem MAIS DA METADE das palavras
// importantes da resposta, em qualquer ordem, e nenhuma palavra que não esteja nela.
// - Acento, maiúscula e pontuação não contam ("villa lobos" = "Villa-Lobos").
// - Artigos e preposições (de, da, do, o, a...) não contam para a metade.
// - Palavras grudadas também valem ("villalobos", "saopaulo", "ai5").
// Exemplos: "Pedro Cabral" acerta "Pedro Álvares Cabral"; "Mar" não acerta "Mar Morto";
// "Júpiter Saturno" não acerta "Júpiter" (palavra a mais: não dá para chutar uma lista).

const STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas',
  'de', 'da', 'do', 'das', 'dos', 'd',
  'e', 'em', 'no', 'na', 'nos', 'nas', 'ao', 'aos', 'pelo', 'pela', 'por', 'para', 'com',
  'the', 'of', 'and',
]);

// Tabela própria em vez de normalize('NFD'): o Hermes da TV pode vir sem Intl.
const ACCENTS: Record<string, string> = {};
for (const [base, chars] of Object.entries({
  a: 'áàâãäå', e: 'éèêë', i: 'íìîï', o: 'óòôõö', u: 'úùûü', c: 'ç', n: 'ñ', y: 'ýÿ',
})) for (const ch of chars) ACCENTS[ch] = base;

/** Palavras sem acento, minúsculas, só letras e números. */
export function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ch => ACCENTS[ch] ?? ' ')
    .split(' ')
    .filter(Boolean);
}

/** As palavras que contam (sem artigos e preposições), sem repetição. */
export function keyWords(s: string): string[] {
  const all = words(s);
  const keys = all.filter(w => !STOPWORDS.has(w));
  return [...new Set(keys.length ? keys : all)];
}

export function guessMatches(guess: string, answer: string): boolean {
  const target = keyWords(answer);
  const said = keyWords(guess);
  if (!target.length || !said.length) return false;
  const covered = new Set<number>();
  for (const w of said) {
    const i = target.indexOf(w);
    if (i >= 0) {
      covered.add(i);
      continue;
    }
    // Grudada: "villalobos" = "villa" + "lobos", "riodejaneiro" (até 4 palavras seguidas).
    const run = findRun(words(answer), w);
    if (!run) return false; // palavra que não está na resposta
    for (const part of run) if (target.includes(part)) covered.add(target.indexOf(part));
  }
  return covered.size * 2 > target.length;
}

/** As palavras da resposta que, grudadas em sequência, formam `w`. */
function findRun(all: string[], w: string): string[] | null {
  for (let i = 0; i < all.length; i++) {
    let joined = all[i];
    for (let j = i + 1; j < Math.min(all.length, i + 4); j++) {
      joined += all[j];
      if (joined === w) return all.slice(i, j + 1);
    }
  }
  return null;
}
