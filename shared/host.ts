// Anfitrião da partida: recebe os eventos do servidor (conexão abriu, mensagem, fechou), decide
// quem é o operador, aplica os comandos e manda o estado para todo mundo.
//
// Os eventos têm o formato que o módulo nativo da TV emite (HostServer.setListener). O servidor de
// desenvolvimento e os testes produzem o mesmo formato.
import {initialState, reduce, viewFor} from './game.ts';
import type {Command, GameState, Pack, PackInfo, Result, Role, View} from './game.ts';
import {indexPacks, mixedPack, packInfo} from './packs.ts';
import {MAX_CLIENT_MSG, PROTOCOL_VERSION} from './protocol.ts';
import type {ClientMsg, ServerMsg} from './protocol.ts';

export interface Transport {
  send(connId: number, text: string): boolean;
  close(connId: number): void;
}

export interface HostEvent {
  type: string;
  id?: number;
  data?: string;
  path?: string;
  addr?: string;
  status?: number;
  msg?: string;
}

export interface HostInfo {
  operatorConnected: boolean;
  /** Celulares identificados (operador + quem assiste). */
  clients: number;
}

export type HostListener = (view: View, info: HostInfo, state: GameState) => void;

export interface HostOptions {
  transport: Transport;
  packs: Pack[];
  random?: () => number;
  log?: (line: string) => void;
}

interface Client {
  id: number;
  addr: string;
  clientId: string | null;
  role: Role | null;
}

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

export class GameHost {
  private readonly transport: Transport;
  private readonly packs: Record<string, Pack>;
  private readonly packList: PackInfo[];
  private readonly random: () => number;
  private readonly log: (line: string) => void;
  private readonly clients = new Map<number, Client>();
  private readonly lastSeq = new Map<string, number>();
  private readonly listeners = new Set<HostListener>();
  private operatorClientId: string | null = null;
  private current: GameState = initialState();

  constructor(opts: HostOptions) {
    this.transport = opts.transport;
    // "Todos os temas" vem primeiro na lista do celular (e é o escolhido de saída).
    const mixed = mixedPack(opts.packs);
    const all = mixed ? [mixed, ...opts.packs] : opts.packs;
    this.packs = indexPacks(all);
    this.packList = all.map(packInfo);
    this.random = opts.random ?? Math.random;
    this.log = opts.log ?? (() => {});
  }

  get state(): GameState {
    return this.current;
  }

  info(): HostInfo {
    let operatorConnected = false;
    let clients = 0;
    for (const c of this.clients.values()) {
      if (!c.role) continue;
      clients++;
      if (c.role === 'operator') operatorConnected = true;
    }
    return {operatorConnected, clients};
  }

  /** A TV desenha a partir daqui. Chama na hora com o estado atual. */
  subscribe(fn: HostListener): () => void {
    this.listeners.add(fn);
    fn(viewFor(this.current, 'viewer'), this.info(), this.current);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Aplica um comando sem passar pela rede (testes, depuração). */
  apply(cmd: Command): Result {
    const r = reduce(this.current, cmd, {packs: this.packs, random: this.random});
    if (r.ok) {
      this.current = r.state;
      this.broadcast();
    }
    return r;
  }

  /**
   * Evento do servidor nativo. Nunca lança: na TV, uma exceção aqui vira erro fatal do JS e
   * derruba o app (medido: `players: [{"toString": 1}]` derrubava o devhost).
   */
  handleEvent(raw: HostEvent | string): void {
    try {
      this.dispatch(raw);
    } catch (e) {
      this.log(`erro tratando evento: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private dispatch(raw: HostEvent | string): void {
    let ev: HostEvent;
    try {
      ev = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      this.log('evento ilegível');
      return;
    }
    const id = ev.id ?? -1;
    switch (ev.type) {
      case 'open':
        this.clients.set(id, {id, addr: ev.addr ?? '', clientId: null, role: null});
        this.log(`#${id} conectou de ${ev.addr ?? '?'}`);
        break;
      case 'msg':
        this.onMessage(id, ev.data ?? '');
        break;
      case 'close': {
        const c = this.clients.get(id);
        this.clients.delete(id);
        this.log(`#${id} saiu${c?.role ? ` (${c.role})` : ''}`);
        if (c?.role) this.notify();
        break;
      }
      case 'error':
        this.log(`erro do servidor: ${ev.msg ?? ''}`);
        break;
      default:
        break; // 'http' e outros: nada a fazer
    }
  }

  // ---------------------------------------------------------------- mensagens

  private onMessage(id: number, data: string): void {
    const c = this.clients.get(id);
    if (!c || data.length > MAX_CLIENT_MSG) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') this.onHello(c, msg);
    else if (msg.t === 'cmd') this.onCommand(c, msg);
  }

  private onHello(c: Client, msg: Extract<ClientMsg, {t: 'hello'}>): void {
    if (msg.v !== PROTOCOL_VERSION) return this.deny(c, 'Versão diferente da TV. Recarregue a página.');
    if (typeof msg.clientId !== 'string' || !CLIENT_ID.test(msg.clientId)) return this.deny(c, 'Identificação inválida.');

    const clientId = msg.clientId;
    const opConnected = [...this.clients.values()].some(o => o.role === 'operator' && o.id !== c.id);
    // Reconexão do mesmo celular, ou ninguém no controle, ou ainda no lobby: vira operador.
    // Com a partida rolando e o operador conectado, quem chega só assiste (e não vê a resposta).
    const role: Role =
      this.operatorClientId === null ||
      this.operatorClientId === clientId ||
      this.current.phase === 'lobby' ||
      !opConnected
        ? 'operator'
        : 'viewer';

    if (role === 'operator') {
      for (const o of this.clients.values()) {
        if (o.id === c.id || o.role !== 'operator') continue;
        if (o.clientId === clientId) {
          // Aba antiga do mesmo celular.
          o.role = null;
          this.transport.close(o.id);
        } else {
          o.role = 'viewer';
          this.sendWelcome(o);
        }
      }
      this.operatorClientId = clientId;
    }
    c.clientId = clientId;
    c.role = role;
    this.log(`#${c.id} entrou como ${role === 'operator' ? 'operador' : 'espectador'}`);
    this.sendWelcome(c);
    this.notify();
  }

  private onCommand(c: Client, msg: Extract<ClientMsg, {t: 'cmd'}>): void {
    const seq = Number(msg.seq);
    if (!c.role || !c.clientId) return;
    if (c.role !== 'operator') {
      this.send(c, {t: 'ack', seq, ok: false, error: 'Só o operador controla a partida.'});
      return;
    }
    if (!Number.isInteger(seq) || seq <= 0) return;
    const last = this.lastSeq.get(c.clientId) ?? 0;
    if (seq <= last) {
      // Já aplicado: confirma de novo e reenvia o estado.
      this.send(c, {t: 'ack', seq, ok: true});
      this.send(c, {t: 'state', view: viewFor(this.current, 'operator')});
      return;
    }
    this.lastSeq.set(c.clientId, seq);
    const cmd = msg.cmd;
    if (!cmd || typeof cmd !== 'object' || typeof cmd.type !== 'string') {
      this.send(c, {t: 'ack', seq, ok: false, error: 'Comando inválido.'});
      return;
    }
    const r = reduce(this.current, cmd, {packs: this.packs, random: this.random});
    if (!r.ok) {
      this.log(`#${c.id} ${cmd.type} recusado: ${r.error}`);
      this.send(c, {t: 'ack', seq, ok: false, error: r.error});
      return;
    }
    this.current = r.state;
    const detail = cmd.type === 'reveal' ? ` ${cmd.index + 1}` : cmd.type === 'guess' ? ` "${r.state.lastGuess?.text}" ${r.state.lastGuess?.correct ? 'certo' : 'errado'}` : '';
    this.log(`#${c.id} ${cmd.type}${detail} -> ${r.state.phase}`);
    this.send(c, {t: 'ack', seq, ok: true});
    this.broadcast();
  }

  // ---------------------------------------------------------------- envio

  private deny(c: Client, reason: string): void {
    this.log(`#${c.id} recusado: ${reason}`);
    this.send(c, {t: 'denied', reason});
    this.transport.close(c.id);
  }

  private sendWelcome(c: Client): void {
    if (!c.role || !c.clientId) return;
    this.send(c, {t: 'welcome', role: c.role, lastSeq: this.lastSeq.get(c.clientId) ?? 0, packs: this.packList});
    this.send(c, {t: 'state', view: viewFor(this.current, c.role)});
  }

  private broadcast(): void {
    const views: Partial<Record<Role, string>> = {};
    for (const c of this.clients.values()) {
      if (!c.role) continue;
      views[c.role] ??= JSON.stringify({t: 'state', view: viewFor(this.current, c.role)} satisfies ServerMsg);
      this.transport.send(c.id, views[c.role]!);
    }
    this.notify();
  }

  private notify(): void {
    const view = viewFor(this.current, 'viewer');
    const info = this.info();
    for (const fn of this.listeners) {
      try {
        fn(view, info, this.current);
      } catch (e) {
        this.log(`listener falhou: ${String(e)}`);
      }
    }
  }

  private send(c: Client, msg: ServerMsg): void {
    this.transport.send(c.id, JSON.stringify(msg));
  }
}
