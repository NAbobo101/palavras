// Mensagens trocadas pelo WebSocket entre o celular e a TV. Tudo JSON, uma mensagem por frame.
import type {Command, PackInfo, Role, View} from './game.ts';

export const PROTOCOL_VERSION = 1;

/** Caminho do WebSocket na TV (e no servidor de desenvolvimento). */
export const WS_PATH = '/ws';

/** Celular -> TV. */
export type ClientMsg =
  /** Primeira mensagem. `clientId` fica no localStorage do celular: identifica a reconexão. */
  | {t: 'hello'; v: number; room: string; clientId: string}
  /**
   * Comando do operador. `seq` cresce a cada comando novo; a TV ignora seq já visto, então
   * reenviar depois de reconectar, ou um toque duplo, não aplica duas vezes.
   */
  | {t: 'cmd'; seq: number; cmd: Command};

/** TV -> celular. */
export type ServerMsg =
  | {t: 'welcome'; role: Role; lastSeq: number; packs: PackInfo[]}
  | {t: 'state'; view: View}
  | {t: 'ack'; seq: number; ok: boolean; error?: string}
  /** Recusado (sala errada, versão incompatível). A TV fecha a conexão logo depois. */
  | {t: 'denied'; reason: string};

/** Tamanho máximo aceito de uma mensagem do celular. */
export const MAX_CLIENT_MSG = 4096;
