// Recebe as capturas de tela da TV (POST /shot?n=nome) e salva em /tmp/palavras-shots.
// Roda no contêiner; a TV alcança pela porta 8099 com `vega device start-port-forwarding`.
import {createServer} from 'node:http';
import {mkdirSync, writeFileSync} from 'node:fs';

const DIR = '/tmp/palavras-shots';
mkdirSync(DIR, {recursive: true});

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/ping') return res.end('ok\n');
  if (req.method !== 'POST' || url.pathname !== '/shot') return res.writeHead(404).end();
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    const name = (url.searchParams.get('n') ?? 'tela').replace(/[^a-z0-9_-]/gi, '');
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
    const file = `${DIR}/${stamp}-${name}.png`;
    writeFileSync(file, Buffer.concat(chunks));
    res.end(file + '\n');
  });
}).listen(8099, '127.0.0.1');
