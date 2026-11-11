// Conexão do celular com a TV: hello, reconexão automática e um comando por vez.
//
// O celular nunca guarda a partida: a cada mudança a TV manda o estado inteiro. Se a tela apagar
// ou a página recarregar, basta reconectar. O clientId (localStorage) faz a TV reconhecer o mesmo
// celular e devolver o controle; o seq evita aplicar duas vezes um comando reenviado.
import {PROTOCOL_VERSION, WS_PATH} from '../../shared/protocol.ts';
import type {ClientMsg, ServerMsg} from '../../shared/protocol.ts';
import type {Command, PackInfo, Role, View} from '../../shared/game.ts';

export type Status = 'connecting' | 'online' | 'offline' | 'denied';

export interface NetState {
  status: Status;
  role: Role | null;
  view: View | null;
  packs: PackInfo[];
  pending: Command | null;
  /** Erro do último comando (some sozinho). */
  error: string | null;
  deniedReason: string | null;
}

const PENDING_TIMEOUT_MS = 6000;
const RETRY_MAX_MS = 4000;

export function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // modo privado ou armazenamento bloqueado: segue sem lembrar
  }
}

// crypto.randomUUID só existe em contexto seguro (https); a página da TV é http.
function makeId(): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

function clientId(): string {
  let id = load('palavras:clientId');
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id = makeId();
    save('palavras:clientId', id);
  }
  return id;
}

export class Connection {
  state: NetState = {
    status: 'connecting',
    role: null,
    view: null,
    packs: [],
    pending: null,
    error: null,
    deniedReason: null,
  };
  onChange: () => void = () => {};

  private readonly room: string;
  private readonly id = clientId();
  private ws: WebSocket | null = null;
  private seq = Number(load('palavras:seq')) || 0;
  private pendingSeq = 0;
  private retryMs = 500;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private errorTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(room: string) {
    this.room = room;
    // Voltando para a aba (tela desbloqueada): reconecta na hora, sem esperar o próximo retry.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.connectNow();
    });
    window.addEventListener('online', () => this.connectNow());
  }

  start(): void {
    this.connect();
  }

  /** Manda um comando. false se já há um esperando resposta (evita toque duplo). */
  send(cmd: Command): boolean {
    if (this.state.pending || this.state.role !== 'operator') return false;
    this.seq += 1;
    save('palavras:seq', String(this.seq));
    this.pendingSeq = this.seq;
    this.set({pending: cmd, error: null});
    this.transmit();
    this.clearTimer('pendingTimer');
    this.pendingTimer = setTimeout(() => {
      // Sem resposta: a conexão provavelmente morreu sem avisar. Força reconectar e reenviar.
      if (this.state.pending) this.ws?.close();
    }, PENDING_TIMEOUT_MS);
    return true;
  }

  // ---------------------------------------------------------------- conexão

  private connectNow(): void {
    if (this.state.status === 'denied') return;
    this.clearTimer('retryTimer');
    this.retryMs = 500;
    this.connect();
  }

  private connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}${WS_PATH}`);
    this.ws = ws;
    ws.onopen = () => this.raw({t: 'hello', v: PROTOCOL_VERSION, room: this.room, clientId: this.id});
    ws.onmessage = e => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.state.status === 'denied') return;
      this.set({status: this.state.view ? 'offline' : 'connecting'});
      this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
    };
  }

  private onMessage(msg: ServerMsg): void {
    switch (msg.t) {
      case 'welcome': {
        this.retryMs = 500;
        this.seq = Math.max(this.seq, msg.lastSeq);
        save('palavras:seq', String(this.seq));
        this.set({status: 'online', role: msg.role, packs: msg.packs});
        if (this.state.pending) {
          // A TV já aplicou? Então só falta o estado. Senão, reenvia com o mesmo seq.
          if (msg.role !== 'operator' || this.pendingSeq <= msg.lastSeq) this.finishPending(null);
          else this.transmit();
        }
        break;
      }
      case 'state':
        this.set({view: msg.view});
        break;
      case 'ack':
        if (this.state.pending && msg.seq === this.pendingSeq) this.finishPending(msg.ok ? null : msg.error ?? 'Erro.');
        break;
      case 'denied':
        this.set({status: 'denied', deniedReason: msg.reason, pending: null});
        break;
    }
  }

  private finishPending(error: string | null): void {
    this.clearTimer('pendingTimer');
    this.set({pending: null, error});
    if (error) {
      this.clearTimer('errorTimer');
      this.errorTimer = setTimeout(() => this.set({error: null}), 4000);
    }
  }

  private transmit(): void {
    if (this.state.pending) this.raw({t: 'cmd', seq: this.pendingSeq, cmd: this.state.pending});
  }

  private raw(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private clearTimer(name: 'retryTimer' | 'pendingTimer' | 'errorTimer'): void {
    const t = this[name];
    if (t) clearTimeout(t);
    this[name] = null;
  }

  private set(patch: Partial<NetState>): void {
    this.state = {...this.state, ...patch};
    this.onChange();
  }
}
