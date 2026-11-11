// Efeitos sonoros na TV, pelo AudioPlayer do Vega (W3C media).
//
// Os WAV vêm do próprio servidor do app (http://127.0.0.1:8090/sfx/*.wav, gerados por
// tools/gen-sfx.ts). Um player só, reaproveitado: cada AudioPlayer é um pipeline nativo.
// Se o player falhar, o jogo segue mudo: som é enfeite, nunca pode travar a partida.
import {AudioPlayer} from '@amazon-devices/react-native-w3cmedia';
import type {SfxName as Sfx} from '../../shared/sfx.ts';
import {say} from './log';

let base = '';
let init: Promise<AudioPlayer | null> | null = null;
let failures = 0;
let current = '';
let startedAt = 0;
const MAX_FAILURES = 3;

export function setSoundBase(url: string): void {
  base = url.replace(/\/$/, '');
}

function getPlayer(): Promise<AudioPlayer | null> {
  if (failures >= MAX_FAILURES) return Promise.resolve(null);
  if (!init) {
    init = (async () => {
      try {
        const p = new AudioPlayer();
        await p.initialize();
        p.addEventListener('playing', () => say(`som: ${current} tocando ${Date.now() - startedAt} ms depois do pedido`));
        p.addEventListener('ended', () => say(`som: ${current} terminou`));
        p.addEventListener('error', (e: unknown) => {
          failures++;
          const err = (p as unknown as {error?: {code?: number; message?: string}}).error;
          say(`som: ERRO em ${current} (code=${err?.code} ${err?.message ?? ''}) ${String((e as {type?: string})?.type ?? '')}`);
        });
        say('som: player pronto');
        return p;
      } catch (e) {
        failures = MAX_FAILURES;
        say(`som: initialize falhou: ${String(e)}`);
        return null;
      }
    })();
  }
  return init;
}

export async function playSfx(name: Sfx): Promise<void> {
  if (!base) return;
  const p = await getPlayer();
  if (!p) return;
  try {
    current = name;
    startedAt = Date.now();
    p.src = `${base}/sfx/${name}.wav`;
    await p.play();
  } catch (e) {
    failures++;
    say(`som: play(${name}) falhou: ${String(e)}`);
  }
}

/** Prepara o player antes do primeiro efeito (o initialize demora). */
export function warmUpSound(): void {
  void getPlayer();
}
