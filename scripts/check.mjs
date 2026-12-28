#!/usr/bin/env node
// Syntax check for every shipped module and JSON file.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const skip = new Set(['node_modules', '.git', 'models', 'dist']);
const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path);
  }
}
walk(root);
let failed = 0;
for (const file of files.filter(f => ['.js', '.mjs'].includes(extname(f)))) {
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); }
  catch (error) { failed++; console.error('SYNTAX', file, String(error.stderr || error).slice(0, 400)); }
}
for (const file of files.filter(f => extname(f) === '.json' && !f.includes('/eval/'))) {
  try { JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) { failed++; console.error('JSON', file, error.message); }
}
console.log(failed ? `check failed: ${failed}` : `check passed: ${files.length} files`);
if (failed) process.exit(1);
