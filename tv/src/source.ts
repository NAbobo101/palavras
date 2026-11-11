// De onde a tela tira a partida. Na TV: o GameHost no mesmo processo, ligado ao servidor nativo
// (nativeSource.ts). No simulador do navegador: o servidor de desenvolvimento (websim/).
import type {View} from '../../shared/game.ts';
import type {HostInfo} from '../../shared/host.ts';

export interface Snapshot {
  view: View;
  info: HostInfo;
  /** O endereço do QR code: http://<ip-da-tv>:8090/ ('' se a TV está sem rede). */
  joinUrl: string;
  /** Problema que impede o jogo (porta ocupada, sem Wi-Fi). */
  error: string | null;
}

export interface GameSource {
  /** Começa a entregar fotos da partida; devolve a função que para. */
  start(onSnapshot: (s: Snapshot) => void): () => void;
  /** App foi para segundo plano: solta a rede e o som (a partida fica na memória). */
  suspend?(): void;
  /** App voltou para a frente: reabre a porta e o som. */
  resume?(): void;
}
