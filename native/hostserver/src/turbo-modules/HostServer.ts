import type {KeplerTurboModule} from '@amazon-devices/keplerscript-turbomodule-api';
import {TurboModuleRegistry} from '@amazon-devices/keplerscript-turbomodule-api';

/**
 * Servidor HTTP + WebSocket que roda dentro do app da TV.
 *
 * Eventos chegam ao JS pelo listener como JSON:
 *   {"type":"open","id":1,"path":"/ws?sala=1234","addr":"192.168.15.20"}
 *   {"type":"msg","id":1,"data":"..."}
 *   {"type":"close","id":1}
 *   {"type":"http","path":"/","status":200,"addr":"..."}
 *   {"type":"error","msg":"..."}
 */
export interface HostServer extends KeplerTurboModule {
  getMajorVersion: () => number;
  getMinorVersion: () => number;
  getPatchVersion: () => number;
  /** Registra quem recebe os eventos. Chamar antes de start. */
  setListener: (callback: (event: string) => void) => void;
  /** Abre a porta. Devolve "" se deu certo, ou a mensagem de erro. */
  start: (port: number, rootDir: string) => string;
  stop: () => void;
  /** Manda um texto por WebSocket para a conexão. false se ela já fechou. */
  send: (connId: number, text: string) => boolean;
  closeConn: (connId: number) => void;
  /** "wlan0=192.168.15.4,eth0=..." (sem loopback). */
  getAddresses: () => string;
  /** Texto servido em GET /diag (o app publica ali o log e o estado, para depuração pela rede). */
  setDiag: (text: string) => void;
  /** JSON com memória e recursos do processo: rssKb, hwmKb, vszKb, threads, fds, conns, ws. */
  memStats: () => string;
  /** Diagnóstico: lista um diretório do aparelho e informa o diretório atual. */
  diag: (path: string) => string;
}

export default TurboModuleRegistry.getEnforcing<HostServer>('HostServer');
