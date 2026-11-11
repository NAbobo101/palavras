// Fonte da partida no simulador: o /display do servidor de desenvolvimento (devhost), que manda
// a visão de quem assiste a cada mudança, a mesma que o GameHost entrega à tela na TV.
import type {GameSource, Snapshot} from '../src/source';

export function createDisplaySource(url: string): GameSource {
  return {
    start(onSnapshot) {
      let ws: WebSocket | null = null;
      let stopped = false;
      let retry: ReturnType<typeof setTimeout> | null = null;
      const connect = () => {
        ws = new WebSocket(url);
        ws.onmessage = e => {
          const m = JSON.parse(String(e.data));
          if (m.t === 'display') onSnapshot({view: m.view, info: m.info, joinUrl: m.joinUrl, error: null} as Snapshot);
        };
        ws.onclose = () => {
          if (!stopped) retry = setTimeout(connect, 1000);
        };
      };
      connect();
      return () => {
        stopped = true;
        if (retry) clearTimeout(retry);
        ws?.close();
      };
    },
  };
}
