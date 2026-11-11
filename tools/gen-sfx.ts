// Gera os efeitos sonoros (WAV PCM 16 bits, mono, 22050 Hz) em phone/public/sfx/.
// O Vite copia phone/public para phone/dist, que vai para o pacote da TV: a TV serve os arquivos
// em http://<tv>:8090/sfx/<nome>.wav e o próprio app toca de lá.
// Sintetizados aqui para não depender de arquivo de terceiros. Uso: node tools/gen-sfx.ts
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const RATE = 22050;
type Voice = (t: number) => number; // amostra em [-1, 1] no instante t (s)

function render(seconds: number, voice: Voice): Buffer {
  const n = Math.round(seconds * RATE);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, voice(i / RATE)));
    data.writeInt16LE(Math.round(v * 32000), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const sine = (f: number, t: number) => Math.sin(2 * Math.PI * f * t);
/** Envelope: ataque curto e decaimento exponencial. */
const env = (t: number, start: number, len: number, attack = 0.005) => {
  const x = t - start;
  if (x < 0 || x > len) return 0;
  return Math.min(1, x / attack) * Math.exp((-5 * x) / len);
};
/** Nota com um pouco de 2º harmônico, para soar menos "bip". */
const note = (f: number, t: number, start: number, len: number) =>
  env(t, start, len) * (0.75 * sine(f, t) + 0.25 * sine(2 * f, t));

// Ruído determinístico (o arquivo sai igual a cada geração).
let seed = 1;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

const SFX: Record<string, [number, Voice]> = {
  // Carta virando: sopro curto que sobe + estalo.
  flip: [0.22, t => 0.35 * noise() * env(t, 0, 0.12, 0.01) + 0.5 * note(1400 + 2000 * t, t, 0.1, 0.1)],
  // Hora do palpite: dois toques de sino.
  guess: [0.6, t => 0.5 * note(880, t, 0, 0.35) + 0.5 * note(1318.5, t, 0.16, 0.42)],
  // Acertou: arpejo maior subindo.
  correct: [0.9, t => 0.45 * [523.25, 659.25, 783.99, 1046.5].reduce((s, f, i) => s + note(f, t, i * 0.09, 0.5), 0)],
  // Errou: dois tons graves descendo.
  wrong: [0.55, t => 0.5 * (note(311, t, 0, 0.22) + note(233, t, 0.2, 0.32))],
  // Fim de jogo: pequena fanfarra.
  fanfare: [
    1.5,
    t =>
      0.4 *
      [
        [523.25, 0],
        [659.25, 0.15],
        [783.99, 0.3],
        [1046.5, 0.45],
        [783.99, 0.7],
        [1046.5, 0.82],
      ].reduce((s, [f, at]) => s + note(f, t, at, 0.6), 0),
  ],
};

const dir = join(import.meta.dirname, '..', 'phone', 'public', 'sfx');
mkdirSync(dir, {recursive: true});
for (const [name, [len, voice]] of Object.entries(SFX)) {
  const buf = render(len, voice);
  writeFileSync(join(dir, `${name}.wav`), buf);
  console.log(`${name}.wav ${(buf.length / 1024).toFixed(0)} KB`);
}
