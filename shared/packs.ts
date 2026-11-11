// Validação dos pacotes de perguntas (packs/*.json).
import {DIFFICULTIES, MAX_WORDS, MIN_WORDS, splitWords} from './game.ts';
import type {Difficulty, Pack, PackInfo} from './game.ts';

/** Id do tema misturado, montado na hora com todos os outros. Nenhum arquivo pode usar. */
export const MIXED_ID = 'todos';

/** "Todos os temas": as perguntas de todos os pacotes, cada uma marcada com o tema de origem. */
export function mixedPack(packs: Pack[]): Pack | null {
  const sources = packs.filter(p => !p.mixed && p.questions.length > 0);
  if (sources.length < 2) return null;
  return {
    id: MIXED_ID,
    name: 'Todos os temas',
    description: `Sorteio entre os ${sources.length} temas, alternando a cada rodada`,
    mixed: true,
    questions: sources.flatMap(p => p.questions.map(q => ({...q, theme: p.name}))),
  };
}

/** Lista de problemas; vazia = pacote válido. */
export function validatePack(raw: unknown, origin = 'pacote'): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return [`${origin}: não é um objeto JSON`];
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || !/^[a-z0-9-]+$/.test(p.id))
    errors.push(`${origin}: "id" precisa ser texto com letras minúsculas, números e hífen`);
  else if (p.id === MIXED_ID) errors.push(`${origin}: o id "${MIXED_ID}" é reservado para o tema misturado`);
  if (typeof p.name !== 'string' || !p.name.trim()) errors.push(`${origin}: falta "name"`);
  if (p.description !== undefined && typeof p.description !== 'string')
    errors.push(`${origin}: "description" precisa ser texto`);
  if (!Array.isArray(p.questions) || p.questions.length === 0) {
    errors.push(`${origin}: "questions" precisa ser uma lista com pelo menos uma pergunta`);
    return errors;
  }
  const seen = new Set<string>();
  p.questions.forEach((q: unknown, i: number) => {
    const where = `${origin}, pergunta ${i + 1}`;
    if (!q || typeof q !== 'object') return errors.push(`${where}: não é um objeto`);
    const {q: text, a, difficulty} = q as Record<string, unknown>;
    if (typeof text !== 'string' || !text.trim()) return errors.push(`${where}: falta "q"`);
    if (typeof a !== 'string' || !a.trim()) errors.push(`${where}: falta "a"`);
    if (difficulty !== undefined && !DIFFICULTIES.includes(difficulty as Difficulty))
      errors.push(`${where}: "difficulty" precisa ser ${DIFFICULTIES.join(', ')}`);
    const n = splitWords(text).length;
    if (n < MIN_WORDS || n > MAX_WORDS)
      errors.push(`${where}: tem ${n} palavras; o limite é de ${MIN_WORDS} a ${MAX_WORDS}`);
    const key = text.trim().toLocaleLowerCase('pt-BR');
    if (seen.has(key)) errors.push(`${where}: repetida`);
    seen.add(key);
  });
  return errors;
}

export function packInfo(p: Pack): PackInfo {
  const info: PackInfo = {id: p.id, name: p.name, count: p.questions.length};
  if (p.description) info.description = p.description;
  return info;
}

/** Junta os pacotes por id; recusa ids repetidos. */
export function indexPacks(list: Pack[]): Record<string, Pack> {
  const out: Record<string, Pack> = {};
  for (const p of list) {
    if (out[p.id]) throw new Error(`Pacote com id repetido: ${p.id}`);
    out[p.id] = p;
  }
  return out;
}
