// Efeitos sonoros na TV, pelo AudioPlayer do Vega (W3C media).
//
// Os WAV vêm do próprio servidor do app (http://127.0.0.1:8090/sfx/*.wav, gerados por
// tools/gen-sfx.ts). Som é enfeite: nunca pode travar nem derrubar a partida.
//
// Medido na TV (11/11): as chamadas ao player rodam no thread do JS e o prendem (~200 ms ao trocar
// o `src` de um player só). Com efeitos pedidos em rajada (comandos a cada 30 ms), o thread ficou
// preso direto e o sistema matou o app por "AppNotResponding" (pilha no libkepler_media_player).
// Por isso:
//  - um player por efeito, carregado uma vez: tocar é só voltar ao começo e dar play;
//  - um efeito por vez, com intervalo mínimo; pedido que chega no meio substitui o que esperava
//    (o último vale: numa rajada, toca o som do estado mais novo);
//  - play() que não responde não segura a fila.
import {AudioPlayer} from '@amazon-devices/react-native-w3cmedia';
import {SFX_NAMES} from '../../shared/sfx.ts';
import type {SfxName as Sfx} from '../../shared/sfx.ts';
import {say} from './log';

const MAX_FAILURES = 3;
const MIN_GAP_MS = 350;
const PLAY_TIMEOUT_MS = 3000;
/** Chamada ao player acima disso vai para o log. */
const SLOW_MS = 60;

let base = '';
let failures = 0;
let pool: Promise<Map<Sfx, AudioPlayer> | null> | null = null;
let queued: Sfx | null = null;
let busy = false;
let lastStart = 0;
let played = 0;
let dropped = 0;
let worstBlock = 0;
/** Muda a cada liberação: um play() que estava no meio desiste. */
let generation = 0;
const released = new WeakSet<AudioPlayer>();

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export function setSoundBase(url: string): void {
  base = url.replace(/\/$/, '');
}

/** Contadores para o /diag. */
export function soundStats() {
  return {tocados: played, pulados: dropped, piorBloqueioMs: worstBlock, falhas: failures};
}

async function makePlayer(name: Sfx): Promise<AudioPlayer> {
  const p = new AudioPlayer();
  await p.initialize();
  p.addEventListener('error', () => {
    if (released.has(p)) return; // erro do próprio deinitialize: não conta
    failures++;
    const err = (p as unknown as {error?: {code?: number; message?: string}}).error;
    say(`som: ERRO em ${name} (code=${err?.code} ${err?.message ?? ''})`);
  });
  p.preload = 'auto';
  p.src = `${base}/sfx/${name}.wav`;
  return p;
}

function getPool(): Promise<Map<Sfx, AudioPlayer> | null> {
  if (!pool) {
    pool = (async () => {
      const players = new Map<Sfx, AudioPlayer>();
      for (const name of SFX_NAMES) {
        const t0 = Date.now();
        try {
          players.set(name, await makePlayer(name));
          say(`som: player de ${name} pronto em ${Date.now() - t0} ms`);
        } catch (e) {
          say(`som: player de ${name} falhou: ${String(e)}`);
        }
      }
      if (players.size === 0) {
        failures = MAX_FAILURES;
        return null;
      }
      return players;
    })();
  }
  return pool;
}

/** Pede um efeito. Nunca espera nem lança. */
export function playSfx(name: Sfx): void {
  if (!base || failures >= MAX_FAILURES) return;
  if (queued) dropped++;
  queued = name;
  void pump();
}

async function pump(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    while (queued && failures < MAX_FAILURES) {
      const wait = lastStart + MIN_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      const name = queued;
      queued = null;
      const gen = generation;
      const players = await getPool();
      if (gen !== generation) continue; // som liberado enquanto esperava
      const p = players?.get(name);
      if (!p) continue;
      const t0 = Date.now();
      try {
        p.currentTime = 0;
      } catch {
        // tocando pela primeira vez: já está no começo
      }
      const t1 = Date.now();
      let started: Promise<void> | void;
      try {
        started = p.play();
      } catch (e) {
        failures++;
        say(`som: play(${name}) falhou: ${String(e)}`);
        continue;
      }
      const t2 = Date.now();
      lastStart = t2;
      played++;
      worstBlock = Math.max(worstBlock, t2 - t0);
      if (t2 - t0 >= SLOW_MS) say(`som: ${name} prendeu o JS ${t1 - t0} ms (seek) + ${t2 - t1} ms (play)`);
      const ok = await Promise.race([
        Promise.resolve(started).then(
          () => true,
          (e: unknown) => {
            failures++;
            say(`som: play(${name}) recusado: ${String(e)}`);
            return true;
          },
        ),
        sleep(PLAY_TIMEOUT_MS).then(() => false),
      ]);
      if (!ok) say(`som: play(${name}) sem resposta em ${PLAY_TIMEOUT_MS} ms`);
    }
  } catch (e) {
    failures++;
    say(`som: erro inesperado: ${String(e)}`);
  } finally {
    busy = false;
  }
}

/**
 * Libera os players (app em segundo plano). Cada player segura um pipeline de mídia nativo
 * (~11 threads); não podem ficar presos enquanto outro app, como o YouTube, toca vídeo.
 * O próximo playSfx ou warmUpSound cria de novo.
 */
export async function releaseSound(): Promise<void> {
  queued = null;
  generation++;
  const current = pool;
  pool = null;
  const players = current ? await current.catch(() => null) : null;
  if (!players) return;
  let ok = 0;
  for (const [name, p] of players) {
    released.add(p);
    try {
      await p.deinitialize();
      ok++;
    } catch (e) {
      say(`som: deinitialize de ${name} falhou: ${String(e)}`);
    }
  }
  say(`som: ${ok} de ${players.size} players liberados`);
}

/** Prepara os players antes do primeiro efeito (o initialize demora). */
export function warmUpSound(): void {
  void getPool();
}
