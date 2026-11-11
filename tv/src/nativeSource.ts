// A partida na TV: GameHost ligado ao servidor HTTP/WebSocket nativo (native/hostserver).
import {HostServer} from '@amazon-devices/hostserver';
import {GameHost} from '../../shared/host.ts';
import {PORT} from '../../shared/protocol.ts';
import type {View} from '../../shared/game.ts';
import type {HostInfo} from '../../shared/host.ts';
import {PACKS} from './packsIndex';
import {refreshDiag, say, setLogSink} from './log';
import {playSfx, releaseSound, setSoundBase, soundStats, warmUpSound} from './sound';
import {sfxFor} from '../../shared/sfx.ts';
import type {GameSource} from './source';

/**
 * Intervalo mínimo entre dois redesenhos da TV. Medido (11/11): com comandos a cada ~25 ms, a TV
 * redesenhava e animava o tabuleiro a cada estado, o thread do JS nunca ficava ocioso e o sistema
 * matava o app em ~8 s ("AppNotResponding"). No jogo normal os comandos vêm a segundos de
 * distância e o redesenho sai na hora; numa rajada, sai o estado mais novo a cada 150 ms.
 */
const MIN_FRAME_MS = 150;

/** Onde o pacote do app guarda a página do celular (pasta assets/www do projeto). */
const WWW_ROOT = '/pkg/assets/www';

/** "wlan0=192.168.15.4,eth0=..." -> o IP do Wi-Fi (ou do cabo, ou o primeiro). */
export function pickAddress(list: string): string {
  const pairs = list
    .split(',')
    .map(p => p.split('='))
    .filter(p => p.length === 2 && p[1]);
  const best = pairs.find(([n]) => n.startsWith('wlan')) ?? pairs.find(([n]) => n.startsWith('eth')) ?? pairs[0];
  return best ? best[1] : '';
}

/** Memória do Hermes (MB), se o runtime expõe. */
function jsHeap(): Record<string, number> | null {
  const h = (globalThis as unknown as {HermesInternal?: {getInstrumentedStats?: () => Record<string, number>}}).HermesInternal;
  const st = h?.getInstrumentedStats?.();
  if (!st) return null;
  const mb = (n: number | undefined) => Math.round(((n ?? 0) / 1048576) * 100) / 100;
  return {heapMb: mb(st.js_heapSize), allocMb: mb(st.js_allocatedBytes), gcs: st.js_numGCs ?? 0};
}

function safeJson(fn: () => string): unknown {
  try {
    return JSON.parse(fn());
  } catch (e) {
    return String(e);
  }
}

export function createNativeSource(): GameSource {
  let controls: {suspend(): void; resume(): void} | null = null;
  return {
    suspend: () => controls?.suspend(),
    resume: () => controls?.resume(),
    start(onSnapshot) {
      const host = new GameHost({
        packs: PACKS,
        log: say,
        transport: {
          send: (id, text) => HostServer.send(id, text),
          close: id => HostServer.closeConn(id),
        },
      });
      // O C++ chama o listener de outra thread; a API do Turbo Module entrega no thread do JS.
      HostServer.setListener((raw: string) => host.handleEvent(raw));
      let startError = HostServer.start(PORT, WWW_ROOT);
      say(startError ? `servidor: ERRO ${startError}` : `servidor ouvindo na porta ${PORT}`);

      let ip = pickAddress(HostServer.getAddresses());
      say(`endereço: ${ip || '(sem rede)'}`);
      let last: {view: View; info: HostInfo} | null = null;
      let lastPaint = 0;
      let paintTimer: ReturnType<typeof setTimeout> | null = null;
      let coalesced = 0;

      const emit = () => {
        if (!last) return;
        const wait = lastPaint + MIN_FRAME_MS - Date.now();
        if (wait > 0) {
          coalesced++;
          paintTimer ??= setTimeout(() => {
            paintTimer = null;
            emit();
          }, wait);
          return;
        }
        lastPaint = Date.now();
        const error = startError
          ? `Não foi possível abrir a porta ${PORT}: ${startError}`
          : ip
            ? null
            : 'A TV não está conectada a uma rede Wi-Fi.';
        onSnapshot({...last, joinUrl: ip ? `http://${ip}:${PORT}/` : '', error});
      };

      // Os efeitos vêm do próprio servidor do app (phone/dist/sfx vai junto no pacote).
      setSoundBase(`http://127.0.0.1:${PORT}`);
      if (!startError) warmUpSound();

      const unsubscribe = host.subscribe((view, info) => {
        const sfx = sfxFor(last?.view ?? null, view);
        last = {view, info};
        emit();
        if (sfx) playSfx(sfx);
      });

      // O roteador pode trocar o IP da TV com o app aberto: o QR acompanha.
      const timer = setInterval(() => {
        const now = pickAddress(HostServer.getAddresses());
        refreshDiag(); // memória atualizada no /diag mesmo sem jogo
        if (now !== ip) {
          ip = now;
          say(`endereço mudou: ${ip || '(sem rede)'}`);
          emit();
        }
      }, 15000);

      setLogSink(
        text => HostServer.setDiag(text),
        () =>
          JSON.stringify({
            ip,
            fase: host.state.phase,
            rodada: `${host.state.round + 1}/${host.state.deck.length}`,
            ...host.info(),
            jogadores: host.state.players,
            pacotes: PACKS.length,
            mem: safeJson(() => HostServer.memStats()),
            js: jsHeap(),
            som: soundStats(),
            redesenhosAgrupados: coalesced,
          }),
      );

      // Segundo plano (Home, outro app): fecha a porta e solta os players de som, para não
      // segurar rede e pipelines de mídia enquanto outro app (YouTube) roda. A partida continua
      // na memória: ao voltar, a porta reabre e o celular reconecta sozinho.
      let suspended = false;
      controls = {
        suspend() {
          if (suspended) return;
          suspended = true;
          HostServer.stop();
          void releaseSound();
          say('segundo plano: porta ' + PORT + ' fechada e som liberado');
        },
        resume() {
          if (!suspended) return;
          suspended = false;
          startError = HostServer.start(PORT, WWW_ROOT);
          ip = pickAddress(HostServer.getAddresses());
          say(startError ? `de volta: ERRO ao reabrir a porta: ${startError}` : `de volta: porta ${PORT} aberta (${ip || 'sem rede'})`);
          if (!startError) warmUpSound();
          emit();
        },
      };

      return () => {
        controls = null;
        clearInterval(timer);
        if (paintTimer) clearTimeout(paintTimer);
        unsubscribe();
        HostServer.stop();
      };
    },
  };
}
