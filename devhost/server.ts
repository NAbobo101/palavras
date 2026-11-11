// Servidor de desenvolvimento: faz o papel da TV no PC.
//
// Mesmo protocolo e mesmo GameHost da TV. Serve a página do celular (phone/dist) e o WebSocket em
// /ws. Para as telas da TV no navegador (websim), há também /display, que recebe a visão de quem
// assiste a cada mudança. Isso só existe aqui: na TV a tela lê o GameHost direto, no mesmo processo.
//
// Uso: node devhost/server.ts [--port 8090] [--room 1234]
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {extname, join, normalize} from 'node:path';
import {WebSocketServer} from 'ws';
import type {WebSocket} from 'ws';
import {GameHost} from '../shared/host.ts';
import {WS_PATH} from '../shared/protocol.ts';
import {loadPacks} from './loadPacks.ts';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const PORT = Number(arg('port', '8090'));
const ROOM = arg('room', '');
const PHONE_DIST = join(import.meta.dirname, '..', 'phone', 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function lanAddress(): string {
  const all = Object.values(networkInterfaces())
    .flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal)
    .map(a => a!.address);
  return all.find(a => a.startsWith('192.168.')) ?? all[0] ?? '127.0.0.1';
}

const stamp = () => new Date().toTimeString().slice(0, 8);
const log = (line: string) => console.log(`${stamp()} ${line}`);

const {packs, errors} = loadPacks();
for (const e of errors) log(`PACOTE COM PROBLEMA: ${e}`);

// ---------------------------------------------------------------- conexões -> eventos do GameHost

const sockets = new Map<number, WebSocket>();
let nextId = 1;

const host = new GameHost({
  packs,
  room: ROOM || undefined,
  log,
  transport: {
    send(id, text) {
      const ws = sockets.get(id);
      if (!ws || ws.readyState !== ws.OPEN) return false;
      ws.send(text);
      return true;
    },
    close(id) {
      sockets.get(id)?.close(1000);
    },
  },
});

const displays = new Set<WebSocket>();
host.subscribe((view, info) => {
  const text = JSON.stringify({t: 'display', view, info});
  for (const d of displays) if (d.readyState === d.OPEN) d.send(text);
});

// ---------------------------------------------------------------- HTTP

const placeholder = `<!doctype html><meta charset="utf-8"><title>Palavras</title>
<p>A página do celular ainda não foi compilada. Rode <code>npm run build</code> em <code>phone/</code>.</p>`;

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  let path = normalize(decodeURIComponent(url.pathname)).replace(/\\/g, '/');
  if (path.includes('..')) {
    res.writeHead(400).end();
    return;
  }
  if (path === '/') path = '/index.html';
  const file = join(PHONE_DIST, path);
  if (existsSync(file) && statSync(file).isFile()) {
    res.writeHead(200, {'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store'});
    res.end(readFileSync(file));
  } else if (path === '/index.html') {
    res.writeHead(200, {'Content-Type': MIME['.html']}).end(placeholder);
  } else {
    res.writeHead(404).end('404\n');
  }
});

// ---------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({noServer: true, maxPayload: 64 * 1024});

server.on('upgrade', (req, socket, head) => {
  const path = (req.url ?? '').split('?')[0];
  if (path !== WS_PATH && path !== '/display') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => {
    if (path === '/display') {
      displays.add(ws);
      ws.on('close', () => displays.delete(ws));
      // subscribe chama na hora com o estado atual: inscreve, recebe a foto e já sai.
      const unsubscribe = host.subscribe((view, info) => ws.send(JSON.stringify({t: 'display', view, info})));
      unsubscribe();
      return;
    }
    const id = nextId++;
    sockets.set(id, ws);
    const addr = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    host.handleEvent({type: 'open', id, path: req.url, addr});
    ws.on('message', (data, isBinary) => {
      if (!isBinary) host.handleEvent({type: 'msg', id, data: data.toString()});
    });
    ws.on('close', () => {
      sockets.delete(id);
      host.handleEvent({type: 'close', id});
    });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ip = lanAddress();
  log(`servidor de desenvolvimento em http://${ip}:${PORT}/`);
  log(`sala ${host.room} · celular: http://${ip}:${PORT}/?sala=${host.room}`);
  log(`${packs.length} pacotes: ${packs.map(p => `${p.name} (${p.questions.length})`).join(', ')}`);
  if (!existsSync(PHONE_DIST)) log('phone/dist não existe: servindo página provisória');
});
