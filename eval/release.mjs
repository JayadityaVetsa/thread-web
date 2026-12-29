#!/usr/bin/env node
// Release gate: package the extension, inspect the package, and exercise the
// preview server allowlist, methods, and Host policy from a fresh process.
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relativeImports, relativeModuleImports, isInvalidRelativeImport, disallowedRuntimeImports, manifestPolicyProblems, htmlAssets, cssAssets, isRemoteAsset, isFile, resolveImport, resolveHtmlAsset, isPathInside, outputPathProblems } from '../scripts/checks-lib.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const directoryLink = process.platform === 'win32' ? 'junction' : 'dir';

async function linkFile(target, link) {
  try {
    await symlink(target, link, 'file');
    return true;
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    console.log(`Skipping file symlink check for ${relative(tmpdir(), link)}: Windows denied file symlink creation.`);
    return false;
  }
}

function freePort() {
  return new Promise((resolvePromise, reject) => {
    const socket = createServer();
    socket.on('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const port = socket.address().port;
      socket.close(() => resolvePromise(port));
    });
  });
}

function request(port, path, { method = 'GET', host } = {}) {
  return new Promise((resolvePromise, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: host ? { host } : {} }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolvePromise({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function withServer(env, callback, options = {}) {
  const port = env.PORT !== undefined ? Number(env.PORT) : await freePort();
  const script = options.script || join(root, 'scripts', 'serve.mjs');
  const child = spawn(process.execPath, [script], {
    cwd: options.cwd || root,
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let error = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { error += chunk; });
  try {
    await new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error(`Server did not start. ${output}${error}`)), 5000);
      const check = () => {
        if (/Thread preview: .*\(bound to/.test(output)) { clearTimeout(timer); resolvePromise(); }
      };
      child.stdout.on('data', check);
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited with ${code}. ${output}${error}`)); });
      check();
    });
    const address = output.match(/Thread preview: http:\/\/\S+:(\d+) \(bound/);
    await callback(address ? Number(address[1]) : port, () => output);
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise(resolvePromise => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); resolvePromise(); }, 1000);
        child.once('exit', () => { clearTimeout(timer); resolvePromise(); });
      });
    }
  }
}

async function collectFiles(dir, base = dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) failPackage(`symbolic link in package: ${relative(base, path).split(sep).join('/')}`);
    if (entry.isDirectory()) result.push(...await collectFiles(path, base));
    else if (entry.isFile()) result.push(relative(base, path).split(sep).join('/'));
  }
  return result;
}

async function checkPackage() {
  const out = join(root, 'dist', `.release-${process.pid}-${Date.now()}`);
  const unsafeOutput = outputPathProblems(root, out);
  if (unsafeOutput.length) throw new Error(`Unsafe release output path: ${unsafeOutput[0]}`);
  try {
    const output = execFileSync(process.execPath, ['scripts/package-extension.mjs'], {
      cwd: root, encoding: 'utf8', env: { ...process.env, THREAD_PACKAGE_OUT: relative(root, out) },
    });
    assert.match(output, /Packaged extension: dist\//);
    assert.match(output, /LICENSE included/);
    assert.equal(isFile(join(out, 'LICENSE')), true, 'LICENSE must be packaged');
    assert.equal(isFile(join(out, 'manifest.json')), true, 'manifest must be packaged');
    assert.equal(isFile(join(out, 'index.html')), true, 'index must be packaged');
    const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    assert.equal(manifest.version, pkg.version, 'manifest and package versions must match');
    assert.deepEqual(manifestPolicyProblems(manifest), [], 'manifest privacy policy');
    const topEntries = await readdir(out, { withFileTypes: true });
    const top = topEntries.map(entry => entry.name);
    for (const entry of topEntries) {
      assert.equal(entry.isSymbolicLink(), false, `symbolic link in package: ${entry.name}`);
      assert.ok(['manifest.json', 'index.html', 'LICENSE', 'apps', 'packages', 'models'].includes(entry.name), `unexpected top-level package item: ${entry.name}`);
    }
    const files = await collectFiles(out);
    const packaged = new Set(files);
    for (const file of files) {
      assert.equal(file.split('/').some(part => part.startsWith('.')), false, `hidden file in package: ${file}`);
      assert.equal(/^(eval|audit|scripts)\//.test(file), false, `development file in package: ${file}`);
    }
    for (const file of files) {
      const path = join(out, file);
      const ext = extname(file).toLowerCase();
      if (ext === '.js' || ext === '.mjs') {
        const source = await readFile(path, 'utf8');
        for (const specifier of disallowedRuntimeImports(source)) failPackage(`non-relative runtime import in package: ${file} -> ${specifier}`);
        for (const specifier of relativeImports(source)) {
          assert.equal(isInvalidRelativeImport(specifier), false, `invalid relative import in package: ${file} -> ${specifier}`);
          const target = resolveImport(path, specifier);
          assert.ok(isPathInside(out, target) && isFile(target), `unresolved import in package: ${file} -> ${specifier}`);
        }
        for (const specifier of relativeModuleImports(source)) {
          if (isInvalidRelativeImport(specifier)) continue;
          const targetExt = extname(resolveImport(path, specifier)).toLowerCase();
          assert.ok(['.js', '.mjs', '.json'].includes(targetExt), `non-browser module import in package: ${file} -> ${specifier}`);
        }
      } else if (ext === '.html') {
        const source = await readFile(path, 'utf8');
        for (const asset of htmlAssets(source)) {
          assert.equal(isRemoteAsset(asset), false, `remote asset in package: ${file} -> ${asset}`);
          const target = resolveHtmlAsset(path, asset, out);
          assert.ok(isPathInside(out, target) && isFile(target), `missing HTML asset in package: ${file} -> ${asset}`);
        }
      } else if (ext === '.css') {
        const source = await readFile(path, 'utf8');
        for (const asset of cssAssets(source)) {
          assert.equal(isRemoteAsset(asset), false, `remote asset in package: ${file} -> ${asset}`);
          const target = resolveHtmlAsset(path, asset, out);
          assert.ok(isPathInside(out, target) && isFile(target), `missing CSS asset in package: ${file} -> ${asset}`);
        }
      }
    }
    return { files: files.length, bytes: (await stat(join(out, 'manifest.json'))).size };
  } finally {
    if (!outputPathProblems(root, out).length) await rm(out, { recursive: true, force: true });
  }
}

function failPackage(message) { throw new Error(message); }

async function checkServer() {
  const runtimePaths = ['/', '/index.html', '/apps/day/map-model.mjs', '/packages/core/day.mjs', '/models/potion/vocab.json'];
  const blockedPaths = ['/README.md', '/audit/round2-core.md', '/eval/runner.mjs', '/.gitignore', '/apps/../README.md', '/%2e%2e/README.md'];

  await withServer({ HOST: '127.0.0.1', ALLOWED_HOSTS: '' }, async (port, log) => {
    assert.match(log(), /bound to 127\.0\.0\.1/);
    for (const path of runtimePaths) assert.equal((await request(port, path)).status, 200, `runtime path ${path}`);
    for (const path of blockedPaths) assert.equal((await request(port, path)).status, 404, `blocked path ${path}`);
    for (const path of ['/', '/apps/extension/popup.html', '/apps/web/projects.html']) {
      const page = await request(port, path);
      assert.equal(page.status, 200, `HTML page ${path}`);
      assert.match(page.headers['content-security-policy'] || '', /default-src 'none'/, `CSP default-src for ${path}`);
      assert.match(page.headers['content-security-policy'] || '', /frame-ancestors 'none'/, `CSP frame-ancestors for ${path}`);
      assert.equal(page.headers['x-frame-options'], 'DENY', `X-Frame-Options for ${path}`);
      assert.equal(page.headers['referrer-policy'], 'no-referrer', `Referrer-Policy for ${path}`);
      assert.equal(page.headers['x-content-type-options'], 'nosniff', `nosniff for ${path}`);
    }
    const nonHtml = await request(port, '/apps/day/map-model.mjs');
    assert.equal(nonHtml.headers['x-frame-options'], 'DENY', 'X-Frame-Options on runtime assets');
    assert.equal(nonHtml.headers['referrer-policy'], 'no-referrer', 'Referrer-Policy on runtime assets');
    assert.equal(nonHtml.headers['content-security-policy'], undefined, 'CSP header applies to HTML responses only');
    assert.equal((await request(port, '/%00')).status, 400, 'null byte');
    assert.equal((await request(port, '/', { method: 'POST' })).status, 405, 'POST rejected');
    const head = await request(port, '/', { method: 'HEAD' });
    assert.equal(head.status, 200, 'HEAD allowed');
    assert.equal(head.body, '', 'HEAD has no body');
    assert.equal((await request(port, '/', { host: 'rebind.example' })).status, 403, 'foreign Host rejected on loopback');
    assert.equal((await request(port, '/', { host: `localhost:${port}` })).status, 200, 'localhost Host allowed');
    assert.equal((await request(port, '/', { host: `127.0.0.1:${port}` })).status, 200, 'loopback IP Host allowed');
    assert.equal((await request(port, '/', { host: '[::1]evil.com' })).status, 403, 'malformed bracketed Host rejected');
    assert.equal((await request(port, '/', { host: '[::1]evil.com:80' })).status, 403, 'malformed bracketed Host with port rejected');
    assert.equal((await request(port, '/', { host: `[::1]:${port}` })).status, 200, 'bracketed IPv6 loopback Host allowed');
  });

  // Exercise symlink escape from a temporary fixture, not the repository tree.
  const fixture = await mkdtemp(join(tmpdir(), 'thread-serve-'));
  try {
    await mkdir(join(fixture, 'scripts'));
    await mkdir(join(fixture, 'models'));
    await mkdir(join(fixture, 'private'));
    await copyFile(join(root, 'scripts', 'serve.mjs'), join(fixture, 'scripts', 'serve.mjs'));
    await writeFile(join(fixture, 'index.html'), '<!doctype html><title>fixture</title>');
    await writeFile(join(fixture, 'README.md'), 'outside public roots');
    await writeFile(join(fixture, 'models', 'vocab.json'), '{}');
    await writeFile(join(fixture, 'private', 'data.json'), '{}');
    await symlink(join(fixture, 'private'), join(fixture, 'models', 'external'), directoryLink);
    const hasFileLink = await linkFile(join(fixture, 'README.md'), join(fixture, 'models', 'escape.json'));
    await withServer({ HOST: '127.0.0.1', ALLOWED_HOSTS: '' }, async port => {
      assert.equal((await request(port, '/models/vocab.json')).status, 200, 'fixture public file served');
      assert.equal((await request(port, '/models/external/data.json')).status, 403, 'directory link escaping public roots rejected');
      if (hasFileLink) assert.equal((await request(port, '/models/escape.json')).status, 403, 'file symlink escaping public roots rejected');
    }, { script: join(fixture, 'scripts', 'serve.mjs'), cwd: fixture });
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }

  // A symlinked public root or index file that escapes the repository must not
  // be trusted even if the symlink itself is served through a public name.
  const rootFixture = await mkdtemp(join(tmpdir(), 'thread-serve-root-'));
  const outsideRoot = await mkdtemp(join(tmpdir(), 'thread-serve-outside-'));
  try {
    await mkdir(join(rootFixture, 'scripts'));
    await copyFile(join(root, 'scripts', 'serve.mjs'), join(rootFixture, 'scripts', 'serve.mjs'));
    await writeFile(join(outsideRoot, 'data.json'), '{"secret":"outside"}');
    await writeFile(join(outsideRoot, 'index.html'), '<!doctype html><title>outside</title>');
    await symlink(outsideRoot, join(rootFixture, 'models'), directoryLink);
    const hasFileLink = await linkFile(join(outsideRoot, 'index.html'), join(rootFixture, 'index.html'));
    await withServer({ HOST: '127.0.0.1', ALLOWED_HOSTS: '' }, async port => {
      assert.equal((await request(port, '/models/data.json')).status, 403, 'symlinked public root escaping repository rejected');
      if (hasFileLink) {
        assert.equal((await request(port, '/')).status, 403, 'symlinked index escaping repository rejected');
        assert.equal((await request(port, '/index.html')).status, 403, 'symlinked index file escaping repository rejected');
      }
    }, { script: join(rootFixture, 'scripts', 'serve.mjs'), cwd: rootFixture });
  } finally {
    await rm(rootFixture, { recursive: true, force: true });
    await rm(outsideRoot, { recursive: true, force: true });
  }

  await withServer({ HOST: '127.0.0.1', ALLOWED_HOSTS: '', PORT: '0' }, async port => {
    assert.equal((await request(port, '/')).status, 200, 'PORT=0 logs and serves the assigned port');
  });

  await withServer({ HOST: '0.0.0.0', ALLOWED_HOSTS: '' }, async port => {
    assert.equal((await request(port, '/', { host: 'preview.example' })).status, 200, 'wildcard bind allows preview host');
  });

  await withServer({ HOST: '0.0.0.0', ALLOWED_HOSTS: 'preview.example' }, async port => {
    assert.equal((await request(port, '/', { host: 'preview.example' })).status, 200, 'explicit allowed host');
    assert.equal((await request(port, '/', { host: 'rebind.example' })).status, 403, 'explicit host list rejects others');
    assert.equal((await request(port, '/', { host: `localhost:${port}` })).status, 200, 'loopback stays allowed');
  });

  await withServer({ HOST: '127.0.0.1', ALLOWED_HOSTS: 'preview.example' }, async port => {
    assert.equal((await request(port, '/', { host: 'preview.example' })).status, 200, 'configured preview host on loopback');
    assert.equal((await request(port, '/', { host: 'rebind.example' })).status, 403, 'unknown host on loopback');
  });
}

try {
  const pkg = await checkPackage();
  await checkServer();
  console.log(`release checks passed: package ${pkg.files} files, server allowlist, methods, and Host policy OK`);
} catch (error) {
  console.error('release check failed:', error?.message || error);
  process.exit(1);
}
