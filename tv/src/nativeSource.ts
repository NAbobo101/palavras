// A partida na TV: GameHost ligado ao servidor HTTP/WebSocket nativo (native/hostserver).
import {HostServer} from '@amazon-devices/hostserver';
import {GameHost} from '../../shared/host.ts';
import {PORT} from '../../shared/protocol.ts';
import type {View} from '../../shared/game.ts';
import type {HostInfo} from '../../shared/host.ts';
import {PACKS} from './packsIndex';
import {say, setLogSink} from './log';
import {playSfx, setSoundBase, warmUpSound} from './sound';
import {sfxFor} from '../../shared/sfx.ts';
import type {GameSource} from './source';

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

export function createNativeSource(): GameSource {
  return {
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
      const startError = HostServer.start(PORT, WWW_ROOT);
      say(startError ? `servidor: ERRO ${startError}` : `servidor ouvindo na porta ${PORT}`);

      let ip = pickAddress(HostServer.getAddresses());
      say(`endereço: ${ip || '(sem rede)'}`);
      let last: {view: View; info: HostInfo} | null = null;

      const emit = () => {
        if (!last) return;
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
        if (sfx) void playSfx(sfx);
      });

      // O roteador pode trocar o IP da TV com o app aberto: o QR acompanha.
      const timer = setInterval(() => {
        const now = pickAddress(HostServer.getAddresses());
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
          }),
      );

      return () => {
        clearInterval(timer);
        unsubscribe();
        HostServer.stop();
      };
    },
  };
}
