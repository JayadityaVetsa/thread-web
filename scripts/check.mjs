#!/usr/bin/env node
// Syntax check for every module and JSON file, plus manifest assets and the
// bundled local model. No network access and no dependency install needed.
import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname, resolve, sep, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relativeImports, relativeModuleImports, isInvalidRelativeImport, disallowedRuntimeImports, manifestPolicyProblems, htmlAssets, cssAssets, isRemoteAsset, isFile, resolveImport, resolveHtmlAsset, isPathInside, isContainedPath } from './checks-lib.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const skip = new Set(['node_modules', '.git', 'models', 'dist', 'audit']);
const files = [];
let failed = 0;

function fail(label, file, message) {
  failed++;
  console.error(label, file, String(message).slice(0, 400));
}

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name;
    const path = join(dir, name);
    if (entry.isSymbolicLink()) { fail('SYMLINK', path, 'symbolic links are not allowed in the source tree'); continue; }
    if (skip.has(name)) continue;
    if (entry.isDirectory()) walk(path);
    else if (entry.isFile()) files.push(path);
  }
}

function rejectSymlinks(dir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) fail('SYMLINK', path, 'symbolic links are not allowed in the source tree');
    else if (entry.isDirectory() && entry.name !== '.git' && entry.name !== 'node_modules') rejectSymlinks(path);
  }
}

function readPngSize(file) {
  const head = readFileSync(file).subarray(0, 24);
  const signature = '89504e470d0a1a0a';
  if (head.length < 24 || head.toString('hex', 0, 8) !== signature || head.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

function checkManifest() {
  const manifestPath = join(root, 'manifest.json');
  let manifest;
  try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); }
  catch (error) { fail('MANIFEST', manifestPath, error.message); return 0; }
  if (manifest.manifest_version !== 3) fail('MANIFEST', manifestPath, 'manifest_version must be 3');
  if (!manifest.name || !manifest.version) fail('MANIFEST', manifestPath, 'name and version are required');
  for (const problem of manifestPolicyProblems(manifest)) fail('MANIFEST', manifestPath, problem);
  const refs = new Map();
  const add = (value, label, size) => {
    if (typeof value !== 'string' || !value) { fail('MANIFEST', manifestPath, `missing ${label}`); return; }
    if (!refs.has(value)) refs.set(value, new Set());
    if (size != null) refs.get(value).add(size);
  };
  add(manifest.background?.service_worker, 'background.service_worker');
  add(manifest.action?.default_popup, 'action.default_popup');
  add(manifest.options_ui?.page, 'options_ui.page');
  for (const [size, icon] of Object.entries(manifest.action?.default_icon ?? {})) add(icon, 'action.default_icon', size);
  for (const [size, icon] of Object.entries(manifest.icons ?? {})) add(icon, 'icons', size);
  for (const [relative, sizes] of refs) {
    const target = resolve(root, relative);
    if (target !== root && !target.startsWith(root + sep)) { fail('MANIFEST', relative, 'must stay inside the extension'); continue; }
    let info;
    try { info = lstatSync(target); } catch { fail('MANIFEST', relative, 'referenced file is missing'); continue; }
    if (info.isSymbolicLink()) { fail('MANIFEST', relative, 'referenced file must not be a symbolic link'); continue; }
    if (!info.isFile() || info.size === 0) { fail('MANIFEST', relative, 'referenced file is empty'); continue; }
    if (extname(target).toLowerCase() === '.png' && sizes.size) {
      let png;
      try { png = readPngSize(target); } catch (error) { fail('MANIFEST', relative, error.message); continue; }
      if (!png) { fail('MANIFEST', relative, 'not a valid PNG file'); continue; }
      for (const size of sizes) {
        const expected = Number(size);
        if (png.width !== expected || png.height !== expected) {
          fail('MANIFEST', relative, `declared ${size}px icon is ${png.width}x${png.height}`);
        }
      }
    }
  }
  return refs.size;
}

function checkModel() {
  rejectSymlinks(join(root, 'models'));
  const dir = join(root, 'models', 'potion');
  const path = name => join(dir, name);
  for (const name of ['vocab.json', 'weights.i8', 'LICENSE']) {
    try {
      const info = lstatSync(path(name));
      if (info.isSymbolicLink() || !info.isFile() || info.size === 0) fail('MODEL', path(name), 'missing, empty, or a symbolic link');
    } catch { fail('MODEL', path(name), 'missing or empty'); }
  }
  try {
    const vocab = JSON.parse(readFileSync(path('vocab.json'), 'utf8'));
    const count = Object.keys(vocab).length;
    const bytes = statSync(path('weights.i8')).size;
    if (!count) fail('MODEL', path('vocab.json'), 'empty vocabulary');
    if (bytes !== 260 * count) fail('MODEL', path('weights.i8'), `expected ${260 * count} bytes for ${count} tokens, found ${bytes}`);
  } catch (error) { fail('MODEL', path('vocab.json'), error.message); }
}

walk(root);
const modules = files.filter(f => ['.js', '.mjs'].includes(extname(f)));
const html = files.filter(f => extname(f) === '.html');
const json = files.filter(f => extname(f) === '.json');
const styles = files.filter(f => extname(f) === '.css');
for (const file of modules) {
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); }
  catch (error) { fail('SYNTAX', file, error.stderr || error); }
}
let importsChecked = 0;
for (const file of modules) {
  let source;
  try { source = readFileSync(file, 'utf8'); } catch (error) { fail('IMPORT', file, error.message); continue; }
  for (const specifier of relativeImports(source)) {
    importsChecked++;
    if (isInvalidRelativeImport(specifier)) { fail('IMPORT', file, `invalid relative import: ${specifier}`); continue; }
    const target = resolveImport(file, specifier);
    if (!isPathInside(root, target)) fail('IMPORT', file, `resolved path escapes repository: ${specifier}`);
    else if (!isFile(target)) fail('IMPORT', file, `cannot resolve ${specifier}`);
    else if (!isContainedPath(root, target)) fail('IMPORT', file, `real path escapes repository: ${specifier}`);
  }
  for (const specifier of relativeModuleImports(source)) {
    if (isInvalidRelativeImport(specifier)) continue;
    const targetExt = extname(resolveImport(file, specifier)).toLowerCase();
    if (!['.js', '.mjs', '.json'].includes(targetExt)) {
      fail('IMPORT', file, `module import is not browser-loadable: ${specifier}`);
    }
  }
  const rel = relative(root, file).split(sep).join('/');
  if (rel.startsWith('apps/') || rel.startsWith('packages/')) {
    for (const specifier of disallowedRuntimeImports(source)) {
      fail('IMPORT', file, `runtime module must use a relative import: ${specifier}`);
    }
  }
}
let htmlChecked = 0;
for (const file of html) {
  let source;
  try { source = readFileSync(file, 'utf8'); } catch (error) { fail('HTML', file, error.message); continue; }
  for (const asset of htmlAssets(source)) {
    htmlChecked++;
    if (isRemoteAsset(asset)) { fail('HTML', file, `remote asset is not allowed: ${asset}`); continue; }
    const target = resolveHtmlAsset(file, asset, root);
    if (!isPathInside(root, target)) fail('HTML', file, `asset path escapes repository: ${asset}`);
    else if (!isFile(target)) fail('HTML', file, `missing local asset ${asset}`);
    else if (!isContainedPath(root, target)) fail('HTML', file, `asset real path escapes repository: ${asset}`);
  }
}
for (const file of styles) {
  let source;
  try { source = readFileSync(file, 'utf8'); } catch (error) { fail('CSS', file, error.message); continue; }
  for (const asset of cssAssets(source)) {
    htmlChecked++;
    if (isRemoteAsset(asset)) { fail('CSS', file, `remote asset is not allowed: ${asset}`); continue; }
    const target = resolveHtmlAsset(file, asset, root);
    if (!isPathInside(root, target)) fail('CSS', file, `asset path escapes repository: ${asset}`);
    else if (!isFile(target)) fail('CSS', file, `missing local asset ${asset}`);
    else if (!isContainedPath(root, target)) fail('CSS', file, `asset real path escapes repository: ${asset}`);
  }
}
for (const file of json) {
  try { JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) { fail('JSON', file, error.message); }
}
const assets = checkManifest();
checkModel();
console.log(failed
  ? `check failed: ${failed}`
  : `check passed: ${modules.length} modules, ${importsChecked} local imports, ${htmlChecked} HTML assets, ${json.length} JSON files, ${assets} manifest assets, model assets OK`);
if (failed) process.exit(1);
