// Serves out/, and the link with a person's own AI (LINK=true; server/link.mjs). npm run build && npm start
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createLink } from './link.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };

export function createApp({ dir = 'out', link = null }) {
  const root = path.resolve(dir);
  return createServer(async (request, response) => {
    let pathname = '';
    try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); } catch { /* 404 below */ }
    if (link && await link(request, response, pathname)) return;
    let file = path.join(root, pathname);
    if (file.endsWith(path.sep) || file === root) file = path.join(root, 'index.html');
    const known = pathname && file.startsWith(root + path.sep) && (await stat(file).catch(() => null))?.isFile();
    if (!known) { response.writeHead(404).end('not found'); return; }
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache' });
    createReadStream(file).pipe(response);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { env } = process;
  const [port, host] = [Number(env.PORT || 3050), env.HOST || '127.0.0.1'];
  let link = null;
  if (env.LINK !== 'false') {
    const { nodes, tools } = JSON.parse(await readFile('out/sharetools.json', 'utf8'));
    link = createLink({ results: nodes, tools });
  }
  const server = createApp({ link });
  server.listen(port, host, () => console.log(`http://${host}:${port}/ (link with an AI: ${link ? 'on' : 'off'})`));
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { server.close(); server.closeAllConnections(); });
}
