// Serves out/ on this machine only: npm run build && npm start
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const root = path.resolve('out');
const [port, host] = [Number(process.env.PORT || 3050), process.env.HOST || '127.0.0.1'];
createServer(async (request, response) => {
  let file = '';
  try { file = path.join(root, decodeURIComponent(new URL(request.url, 'http://localhost').pathname)); } catch { /* 404 below */ }
  if (file.endsWith(path.sep) || file === root) file = path.join(root, 'index.html');
  const known = file.startsWith(root + path.sep) && (await stat(file).catch(() => null))?.isFile();
  if (!known) { response.writeHead(404).end('not found'); return; }
  response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(response);
}).listen(port, host, () => console.log(`http://${host}:${port}/`));
