// Gera tv/src/packsIndex.ts com um import para cada packs/*.json (o Metro embute os JSON no app).
// Recusa gerar se algum pacote estiver com problema: melhor falhar aqui do que na TV.
// Uso: node tools/gen-packs.ts
import {readdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadPacks, PACKS_DIR} from '../devhost/loadPacks.ts';

const {packs, errors} = loadPacks();
if (errors.length) {
  console.error('Pacotes com problema:\n  ' + errors.join('\n  '));
  process.exit(1);
}

const files = readdirSync(PACKS_DIR)
  .filter(f => f.endsWith('.json'))
  .sort();
const lines = [
  '// GERADO por tools/gen-packs.ts a partir de packs/*.json. Não editar à mão.',
  "import type {Pack} from '../../shared/game.ts';",
  ...files.map((f, i) => `import p${i} from '../../packs/${f}';`),
  '',
  `export const PACKS: Pack[] = [${files.map((_, i) => `p${i}`).join(', ')}] as Pack[];`,
  '',
];
const out = join(import.meta.dirname, '..', 'tv', 'src', 'packsIndex.ts');
writeFileSync(out, lines.join('\n'));
console.log(`${packs.length} pacotes -> tv/src/packsIndex.ts`);
