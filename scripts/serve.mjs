#!/usr/bin/env node
// Tiny static server for local preview. No dependencies, no network calls out.
// It serves only runtime files (the home page, apps/, packages/, models/).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const publicRoots = new Set(['apps', 'packages', 'models']);
const publicFiles = new Set(['index.html']);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.i8': 'application/octet-stream',
};

function inside(file) {
  return file === root || file.startsWith(root + sep);
}

const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname); }
    catch { res.writeHead(400).end('Bad request'); return; }
    if (pathname.includes('\0')) { res.writeHead(400).end('Bad request'); return; }
    const parts = normalize(pathname.replace(/\\/g, '/')).split('/').filter(Boolean);
    if (parts.some(part => part.startsWith('.'))) { res.writeHead(404).end('Not found'); return; }
    const allowed = parts.length === 0
      ? true
      : parts.length === 1 ? publicFiles.has(parts[0]) : publicRoots.has(parts[0]);
    if (!allowed) { res.writeHead(404).end('Not found'); return; }
    let file = resolve(root, ...(parts.length ? parts : ['index.html']));
    if (!inside(file)) { res.writeHead(403).end(); return; }
    try {
      if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
    } catch {}
    if (!inside(file)) { res.writeHead(403).end(); return; }
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': types[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});
server.listen(port, host, () => {
  const shown = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  console.log(`Thread preview: http://${shown}:${port} (bound to ${host})`);
});
