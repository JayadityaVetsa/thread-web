// Shared static checks for runtime modules and HTML assets.
// Kept dependency-free so check, package, and release scripts can reuse it.
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const importPatterns = [
  /\b(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bnew\s+URL\s*\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g,
];

// Return unique relative specifiers referenced by static imports, re-exports,
// dynamic imports, and new URL(..., import.meta.url) calls.
export function relativeImports(source) {
  const found = [];
  for (const pattern of importPatterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(source))) {
      const specifier = match[1].split(/[?#]/)[0];
      if (specifier === '.' || specifier === '..' || specifier.endsWith('/')) continue;
      if (specifier.startsWith('.')) found.push(specifier);
    }
  }
  return [...new Set(found)];
}

// Return unique local HTML src/href values. Remote URLs, data URLs, fragments,
// and query-only values are ignored.
export function htmlAssets(source) {
  const found = [];
  const pattern = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  let match;
  while ((match = pattern.exec(source))) {
    const value = match[1].trim();
    if (!value || value.startsWith('#') || value.startsWith('?') || value.startsWith('//')) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) continue;
    found.push(value.split(/[?#]/)[0]);
  }
  return [...new Set(found)];
}

export function isFile(path) {
  try { return statSync(path).isFile(); } catch { return false; }
}

// Resolve a relative import from a module path.
export function resolveImport(file, specifier) {
  const clean = specifier.split(/[?#]/)[0];
  return resolve(dirname(file), clean);
}

// Resolve an HTML asset from the HTML file location. Root-relative paths are
// resolved from the package or repository root.
export function resolveHtmlAsset(htmlFile, value, root) {
  const clean = value.split(/[?#]/)[0];
  return clean.startsWith('/') ? resolve(root, clean.slice(1)) : resolve(dirname(htmlFile), clean);
}
