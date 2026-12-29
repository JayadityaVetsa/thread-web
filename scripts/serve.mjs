#!/usr/bin/env node
// Tiny static server for local preview. No dependencies, no network calls out.
// It serves only runtime files (the home page, apps/, packages/, models/).
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const realRoot = await realpath(root);
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const publicRoots = new Set(['apps', 'packages', 'models']);
const publicFiles = new Set(['index.html']);
const insideReal = (parent, file) => !!parent && (file === parent || file.startsWith(parent + sep));
// Only trust public roots and index files whose real path stays inside the
// repository and which are not themselves symlinks.
async function trustedReal(source) {
  try {
    if ((await lstat(source)).isSymbolicLink()) return null;
    const real = await realpath(source);
    return insideReal(realRoot, real) ? real : null;
  } catch { return null; }
}
const publicReal = new Map();
for (const name of publicRoots) {
  const real = await trustedReal(join(root, name));
  if (real) publicReal.set(name, real);
}
const realIndex = await trustedReal(join(root, 'index.html'));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.i8': 'application/octet-stream',
};

function inside(file) {
  return file === root || file.startsWith(root + sep);
}

function hostKey(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '';
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    if (end < 0) return '';
    const address = text.slice(1, end);
    const rest = text.slice(end + 1);
    if (isIP(address) !== 6) return '';
    if (rest && !/^:\d+$/.test(rest)) return '';
    return `[${address}]`;
  }
  return text.replace(/:\d+$/, '');
}

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
if (host !== '0.0.0.0' && host !== '::' && host !== '[::]') {
  loopbackHosts.add(hostKey(host));
  if (host.includes(':') && !host.startsWith('[')) loopbackHosts.add('[' + host + ']');
}
const configuredHosts = (process.env.ALLOWED_HOSTS || '').split(',').map(hostKey).filter(Boolean);
const allowAnyHost = (host === '0.0.0.0' || host === '::' || host === '[::]') && configuredHosts.length === 0;
const allowedHosts = new Set([...loopbackHosts, ...configuredHosts]);
function hostAllowed(req) {
  return allowAnyHost || allowedHosts.has(hostKey(req.headers.host));
}

const server = createServer(async (req, res) => {
  try {
    if (!hostAllowed(req)) { res.writeHead(403, { 'content-type': 'text/plain' }).end('Host not allowed'); return; }
    if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname); }
    catch { res.writeHead(400).end('Bad request'); return; }
    if (pathname.includes('\0')) { res.writeHead(400).end('Bad request'); return; }
    // URL path separators stay forward slashes on every host OS.
    const parts = posix.normalize(pathname.replace(/\\/g, '/')).split('/').filter(Boolean);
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
    // Refuse symlinks that escape the requested public folder or public file.
    let real;
    try { real = await realpath(file); } catch { res.writeHead(404).end('Not found'); return; }
    const top = parts[0];
    const realAllowed = top && publicRoots.has(top)
      ? insideReal(publicReal.get(top), real)
      : !!realIndex && real === realIndex;
    if (!realAllowed) { res.writeHead(403).end(); return; }
    const body = await readFile(real);
    const contentType = types[extname(real).toLowerCase()] || 'application/octet-stream';
    const headers = {
      'content-type': contentType,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    };
    if (contentType.startsWith('text/html')) {
      headers['content-security-policy'] = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});
server.listen(port, host, () => {
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  const shown = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  console.log(`Thread preview: http://${shown}:${actualPort} (bound to ${host})`);
});
