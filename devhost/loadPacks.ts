// Lê packs/*.json do disco (Node). A TV embute os mesmos arquivos pelo Metro.
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Pack} from '../shared/game.ts';
import {validatePack} from '../shared/packs.ts';

export const PACKS_DIR = join(import.meta.dirname, '..', 'packs');

export function loadPacks(dir = PACKS_DIR): {packs: Pack[]; errors: string[]} {
  const packs: Pack[] = [];
  const errors: string[] = [];
  for (const file of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      errors.push(`${file}: JSON inválido (${(e as Error).message})`);
      continue;
    }
    const problems = validatePack(raw, file);
    if (problems.length) errors.push(...problems);
    else packs.push(raw as Pack);
  }
  return {packs, errors};
}
