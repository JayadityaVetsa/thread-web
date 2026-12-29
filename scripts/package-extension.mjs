#!/usr/bin/env node
// Build a runtime-only unpacked extension in dist/thread-extension.
// No dependencies and no network access. Development notes, audits, tests,
// scripts, and git metadata are never copied.
import { cp, lstat, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relativeImports, relativeModuleImports, isInvalidRelativeImport, disallowedRuntimeImports, manifestPolicyProblems, htmlAssets, cssAssets, isRemoteAsset, resolveImport, resolveHtmlAsset, isPathInside, outputPathProblems } from './checks-lib.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const distRoot = resolve(root, 'dist');
const requestedOut = process.env.THREAD_PACKAGE_OUT;
const out = requestedOut ? resolve(root, requestedOut) : join(distRoot, 'thread-extension');
const forbiddenRoots = new Set(['eval', 'audit', 'scripts', '.git', 'node_modules']);
const allowedTop = new Set(['manifest.json', 'index.html', 'LICENSE', 'apps', 'packages', 'models']);

function fail(message) {
  throw new Error(message);
}

async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

function inside(parent, child) {
  return resolve(parent) !== resolve(child) && isPathInside(parent, child);
}

async function collectFiles(dir, base = dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) fail(`Symbolic link is not allowed in package: ${relative(base, path).split(sep).join('/')}`);
    if (entry.isDirectory()) result.push(...await collectFiles(path, base));
    else if (entry.isFile()) result.push(relative(base, path).split(sep).join('/'));
  }
  return result;
}

async function assertNoSymlinks(dir, label) {
  let info;
  try { info = await lstat(dir); } catch { fail(`Missing runtime folder: ${label}`); }
  if (info.isSymbolicLink()) fail(`Symbolic link is not allowed in runtime tree: ${label}`);
  if (!info.isDirectory()) fail(`Runtime path is not a directory: ${label}`);
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const rel = relative(root, path).split(sep).join('/');
    if (entry.isSymbolicLink()) fail(`Symbolic link is not allowed in runtime tree: ${rel}`);
    if (entry.isDirectory()) await assertNoSymlinks(path, rel);
  }
}

async function copyRuntimeDir(name) {
  const source = join(root, name);
  if (!await exists(source)) fail(`Missing runtime folder: ${name}`);
  await assertNoSymlinks(source, name);
  await cp(source, join(out, name), {
    recursive: true,
    filter: sourcePath => {
      const rel = relative(root, sourcePath);
      const parts = rel.split(sep);
      if (parts.some(part => part === '.git' || part === 'node_modules')) return false;
      if (parts.some(part => part.startsWith('.') && part !== '..')) return false;
      return true;
    },
  });
}

function readPngSize(buffer) {
  if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      buffer.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function main() {
  if (!inside(root, distRoot) || !inside(distRoot, out)) fail('Unsafe output path.');
  const unsafeOutput = outputPathProblems(root, out);
  if (unsafeOutput.length) fail(`Unsafe output path: ${unsafeOutput[0]}`);
  await mkdir(distRoot, { recursive: true });
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const createdProblems = outputPathProblems(root, out);
  if (createdProblems.length) fail(`Unsafe output path: ${createdProblems[0]}`);

  for (const file of ['manifest.json', 'index.html', 'LICENSE']) {
    const source = join(root, file);
    if (!await exists(source)) fail(`Missing runtime file: ${file}`);
    if ((await lstat(source)).isSymbolicLink()) fail(`Symbolic link is not allowed in runtime tree: ${file}`);
    await cp(source, join(out, file));
  }
  for (const dir of ['apps', 'packages']) await copyRuntimeDir(dir);
  const modelsPath = join(root, 'models');
  let modelsInfo;
  try { modelsInfo = await lstat(modelsPath); } catch { fail('Missing runtime folder: models'); }
  if (modelsInfo.isSymbolicLink()) fail('Symbolic link is not allowed in runtime tree: models');
  if (!modelsInfo.isDirectory()) fail('Runtime path is not a directory: models');
  await copyRuntimeDir('models/potion');

  const top = (await readdir(out, { withFileTypes: true })).map(entry => entry.name);
  for (const name of top) {
    if (forbiddenRoots.has(name) || !allowedTop.has(name)) fail(`Unexpected packaged item: ${name}`);
  }
  if (await exists(join(out, 'models')) && !await exists(join(out, 'models', 'potion', 'vocab.json'))) {
    fail('Packaged model files are missing.');
  }

  const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
  if (manifest.manifest_version !== 3) fail('manifest.json must use Manifest V3.');
  for (const problem of manifestPolicyProblems(manifest)) fail(`Manifest privacy policy: ${problem}`);
  const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  if (manifest.version !== packageJson.version) {
    fail(`Manifest version ${manifest.version} does not match package.json version ${packageJson.version}.`);
  }
  const refs = new Map();
  const add = (value, label, size) => {
    if (typeof value !== 'string' || !value) fail(`Manifest is missing ${label}.`);
    if (!refs.has(value)) refs.set(value, new Set());
    if (size != null) refs.get(value).add(size);
  };
  add(manifest.background?.service_worker, 'background.service_worker');
  add(manifest.action?.default_popup, 'action.default_popup');
  add(manifest.options_ui?.page, 'options_ui.page');
  for (const [size, icon] of Object.entries(manifest.action?.default_icon ?? {})) add(icon, 'action.default_icon', size);
  for (const [size, icon] of Object.entries(manifest.icons ?? {})) add(icon, 'icons', size);
  for (const [rel, sizes] of refs) {
    const target = resolve(out, rel);
    if (!inside(out, target)) fail(`Manifest reference escapes package: ${rel}`);
    let info;
    try { info = await stat(target); } catch { fail(`Manifest reference is missing: ${rel}`); }
    if (!info.isFile() || info.size === 0) fail(`Manifest reference is empty: ${rel}`);
    if (extname(target).toLowerCase() === '.png' && sizes.size) {
      const png = readPngSize(await readFile(target));
      if (!png) fail(`Manifest icon is not a valid PNG: ${rel}`);
      for (const size of sizes) {
        if (png.width !== Number(size) || png.height !== Number(size)) {
          fail(`Manifest icon ${rel} is ${png.width}x${png.height}, expected ${size}x${size}.`);
        }
      }
    }
  }

  for (const modelFile of ['vocab.json', 'weights.i8', 'LICENSE']) {
    const path = join(out, 'models', 'potion', modelFile);
    try {
      if (!(await stat(path)).isFile() || (await stat(path)).size === 0) fail(`Missing model file: ${modelFile}`);
    } catch {
      fail(`Missing model file: models/potion/${modelFile}`);
    }
  }
  const vocab = JSON.parse(await readFile(join(out, 'models', 'potion', 'vocab.json'), 'utf8'));
  const vocabCount = Object.keys(vocab).length;
  const weightBytes = (await stat(join(out, 'models', 'potion', 'weights.i8'))).size;
  if (!vocabCount || weightBytes !== 260 * vocabCount) {
    fail(`Model size mismatch: ${weightBytes} weight bytes for ${vocabCount} tokens.`);
  }

  const files = await collectFiles(out);
  const allowedExtensions = new Set(['.js', '.mjs', '.html', '.css', '.json', '.svg', '.png', '.i8']);
  for (const file of files) {
    if (file.split('/').some(part => part.startsWith('.'))) fail(`Hidden file in package: ${file}`);
    if (/^(eval|audit|scripts)\//.test(file)) fail(`Development file in package: ${file}`);
    if (file.endsWith('/LICENSE') || file === 'LICENSE') continue;
    if (!allowedExtensions.has(extname(file).toLowerCase())) fail(`Development file in package: ${file}`);
  }

  let importsChecked = 0, htmlChecked = 0;
  const packaged = new Set(files);
  // Standalone packaging must reject syntax-broken runtime modules even when
  // the full check gate was not run first.
  for (const file of files) {
    const ext = extname(file).toLowerCase();
    if (ext !== '.js' && ext !== '.mjs') continue;
    try {
      // The package has no package.json, so check .js files explicitly as ES
      // modules instead of relying on Node's ambiguous-syntax detection.
      const source = await readFile(join(out, file), 'utf8');
      execFileSync(process.execPath, ['--input-type=module', '--check'], { input: source, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      const detail = String(error.stderr || error).trim().split('\n').slice(0, 3).join(' ');
      fail(`Syntax error in runtime module: ${file}${detail ? ' (' + detail + ')' : ''}`);
    }
  }
  for (const file of files) {
    const path = join(out, file);
    const ext = extname(file).toLowerCase();
    if (ext === '.js' || ext === '.mjs') {
      const source = await readFile(path, 'utf8');
      for (const specifier of disallowedRuntimeImports(source)) fail(`Non-relative runtime import in package: ${file} -> ${specifier}`);
      for (const specifier of relativeImports(source)) {
        importsChecked++;
        if (isInvalidRelativeImport(specifier)) fail(`Invalid relative import in package: ${file} -> ${specifier}`);
        const target = resolveImport(path, specifier);
        const rel = relative(out, target).split(sep).join('/');
        if (!inside(out, target) || !packaged.has(rel)) {
          fail(`Unresolved relative import in package: ${file} -> ${specifier}`);
        }
      }
      for (const specifier of relativeModuleImports(source)) {
        if (isInvalidRelativeImport(specifier)) continue;
        const targetExt = extname(resolveImport(path, specifier)).toLowerCase();
        if (!['.js', '.mjs', '.json'].includes(targetExt)) {
          fail(`Module import is not browser-loadable in package: ${file} -> ${specifier}`);
        }
      }
    } else if (ext === '.html') {
      const source = await readFile(path, 'utf8');
      for (const asset of htmlAssets(source)) {
        htmlChecked++;
        if (isRemoteAsset(asset)) fail(`Remote asset is not allowed in package: ${file} -> ${asset}`);
        const target = resolveHtmlAsset(path, asset, out);
        const rel = relative(out, target).split(sep).join('/');
        if (!inside(out, target) || !packaged.has(rel)) {
          fail(`Missing local asset in package: ${file} -> ${asset}`);
        }
      }
    } else if (ext === '.css') {
      const source = await readFile(path, 'utf8');
      for (const asset of cssAssets(source)) {
        htmlChecked++;
        if (isRemoteAsset(asset)) fail(`Remote asset is not allowed in package: ${file} -> ${asset}`);
        const target = resolveHtmlAsset(path, asset, out);
        const rel = relative(out, target).split(sep).join('/');
        if (!inside(out, target) || !packaged.has(rel)) {
          fail(`Missing local asset in package: ${file} -> ${asset}`);
        }
      }
    }
  }

  let bytes = 0;
  for (const file of files) bytes += (await stat(join(out, file))).size;
  const mb = (bytes / 1024 / 1024).toFixed(2);
  console.log(`Packaged extension: ${relative(root, out).split(sep).join('/')}`);
  console.log(`Files: ${files.length} (${mb} MB). Manifest assets: ${refs.size}. Model tokens: ${vocabCount}.`);
  console.log(`Local imports: ${importsChecked}; HTML assets: ${htmlChecked}; LICENSE included.`);
  console.log('Included top-level items: ' + top.sort().join(', '));
}

main().catch(error => {
  console.error('Package failed:', error?.message || error);
  process.exitCode = 1;
});
