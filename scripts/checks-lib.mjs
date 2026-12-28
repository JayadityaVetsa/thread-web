// Shared static checks for runtime modules and HTML assets.
// Kept dependency-free so check, package, and release scripts can reuse it.
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const REGEX_PREFIX_KEYWORDS = new Set([
  'return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'of', 'instanceof', 'yield', 'await', 'else', 'do', 'new',
]);
const CONTROL_PAREN_KEYWORDS = new Set(['if', 'for', 'while', 'with']);
const OPERATORS = [
  '>>>=', '===', '!==', '>>>', '**=', '<<=', '>>=', '&&=', '||=', '??=', '...',
  '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>',
];
const ID_START = /[A-Za-z_$]/;
const ID_PART = /[A-Za-z0-9_$]/;

function readString(source, start, quote) {
  let i = start + 1;
  let value = '';
  while (i < source.length) {
    const char = source[i];
    if (char === '\\') {
      value += source[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (char === quote) return { value, end: i + 1 };
    value += char;
    i++;
  }
  return { value, end: i };
}

function tokenize(source) {
  const tokens = [];
  const parenStack = [];
  let i = 0;
  const canStartRegex = () => {
    const prev = tokens[tokens.length - 1];
    if (!prev) return true;
    if (prev.type === 'id') return REGEX_PREFIX_KEYWORDS.has(prev.value);
    if (prev.type === 'punct') {
      if (prev.value === ')') return prev.controlParen === true;
      if (['.', '?.', ']', '}', '++', '--'].includes(prev.value)) return false;
      return true;
    }
    return false;
  };
  const pushPunct = value => {
    const prev = tokens[tokens.length - 1];
    if (value === '(') {
      let control = false;
      if (prev?.type === 'id' && CONTROL_PAREN_KEYWORDS.has(prev.value)) {
        const before = tokens[tokens.length - 2];
        control = !(before?.type === 'punct' && (before.value === '.' || before.value === '?.'));
      }
      parenStack.push(control);
      tokens.push({ type: 'punct', value });
      return;
    }
    if (value === ')') {
      const controlParen = parenStack.pop() === true;
      tokens.push({ type: 'punct', value, controlParen });
      return;
    }
    tokens.push({ type: 'punct', value });
  };
  const scanTemplate = () => {
    i++;
    let value = '', hasSub = false;
    while (i < source.length) {
      const char = source[i];
      if (char === '\\') { value += source[i + 1] ?? ''; i += 2; continue; }
      if (char === '`') {
        i++;
        if (!hasSub) tokens.push({ type: 'template', value });
        return;
      }
      if (char === '$' && source[i + 1] === '{') {
        hasSub = true;
        i += 2;
        tokens.push({ type: 'punct', value: '${' });
        scan(true);
        continue;
      }
      value += char;
      i++;
    }
    if (!hasSub) tokens.push({ type: 'template', value });
  };
  function scan(stopAtBrace) {
    let braceDepth = 0;
    while (i < source.length) {
      const char = source[i];
      if (/\s/.test(char)) { i++; continue; }
      if (char === '/' && source[i + 1] === '/') {
        i += 2;
        while (i < source.length && source[i] !== '\n' && source[i] !== '\r') i++;
        continue;
      }
      if (char === '/' && source[i + 1] === '*') {
        i += 2;
        while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
        i += 2;
        continue;
      }
      if (char === '}' && stopAtBrace && braceDepth === 0) { i++; return; }
      if (char === '{') { braceDepth++; pushPunct(char); i++; continue; }
      if (char === '}') { if (braceDepth > 0) braceDepth--; pushPunct(char); i++; continue; }
      if (char === '\'' || char === '"') {
        const read = readString(source, i, char);
        tokens.push({ type: 'string', value: read.value });
        i = read.end;
        continue;
      }
      if (char === '`') { scanTemplate(); continue; }
      if (char === '/' && canStartRegex()) {
        let j = i + 1;
        let inClass = false;
        while (j < source.length) {
          const next = source[j];
          if (next === '\\') { j += 2; continue; }
          if (next === '\n' || next === '\r') break;
          if (next === '[') inClass = true;
          else if (next === ']') inClass = false;
          else if (next === '/' && !inClass) { j++; break; }
          j++;
        }
        while (j < source.length && /[a-z]/i.test(source[j])) j++;
        tokens.push({ type: 'regex', value: source.slice(i, j) });
        i = j;
        continue;
      }
      if (ID_START.test(char)) {
        let j = i + 1;
        while (j < source.length && ID_PART.test(source[j])) j++;
        tokens.push({ type: 'id', value: source.slice(i, j) });
        i = j;
        continue;
      }
      if (/[0-9]/.test(char)) {
        let j = i + 1;
        while (j < source.length && /[0-9A-Za-z._]/.test(source[j])) j++;
        tokens.push({ type: 'number', value: source.slice(i, j) });
        i = j;
        continue;
      }
      const operator = OPERATORS.find(op => source.startsWith(op, i));
      if (operator) { pushPunct(operator); i += operator.length; continue; }
      pushPunct(char);
      i++;
    }
  }
  scan(false);
  return tokens;
}

// Return every module specifier found in static imports/exports, literal
// dynamic imports, and new URL('...', import.meta.url). Comments, strings,
// template text, and regex literals do not produce specifiers.
export function moduleImports(source) {
  const tokens = tokenize(source);
  const found = [];
  const staticSpecifier = token => token?.type === 'string' || token?.type === 'template' ? token.value : null;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== 'id') continue;
    if (token.value === 'import') {
      const prev = tokens[i - 1];
      if (prev?.type === 'punct' && (prev.value === '.' || prev.value === '?.')) continue; // property access
      const next = tokens[i + 1];
      if (next?.type === 'string') { found.push(next.value); continue; }
      if (next?.type === 'punct' && next.value === '(') {
        const specifier = staticSpecifier(tokens[i + 2]);
        if (specifier !== null) found.push(specifier);
        continue;
      }
      if (next?.type === 'punct' && next.value === '.') continue; // import.meta
      for (let j = i + 1; j < tokens.length; j++) {
        const part = tokens[j];
        if (part.type === 'punct' && part.value === ';') break;
        if (part.type === 'id' && part.value === 'from' && tokens[j + 1]?.type === 'string') {
          found.push(tokens[j + 1].value);
          break;
        }
        if (part.type === 'id' && (part.value === 'import' || part.value === 'export')) break;
      }
      continue;
    }
    if (token.value === 'export') {
      const next = tokens[i + 1];
      if (!next || next.type !== 'punct' || !['{', '*'].includes(next.value)) continue;
      for (let j = i + 2; j < tokens.length; j++) {
        const part = tokens[j];
        if (part.type === 'punct' && part.value === ';') break;
        if (part.type === 'id' && part.value === 'from' && tokens[j + 1]?.type === 'string') {
          found.push(tokens[j + 1].value);
          break;
        }
        if (part.type === 'id' && (part.value === 'import' || part.value === 'export')) break;
      }
      continue;
    }
    if (token.value === 'URL' && tokens[i - 1]?.value === 'new' && tokens[i + 1]?.value === '(') {
      const argument = staticSpecifier(tokens[i + 2]);
      if (argument === null || tokens[i + 3]?.value !== ',') continue;
      const tail = tokens.slice(i + 4, i + 10).map(part => part.value).join('');
      if (tail.includes('import.meta.url')) found.push(argument);
    }
  }
  return [...new Set(found)];
}

// Return unique relative specifiers referenced by static imports, re-exports,
// dynamic imports, and new URL(..., import.meta.url) calls.
export function relativeImports(source) {
  const found = [];
  for (const specifier of moduleImports(source)) {
    const clean = specifier.split(/[?#]/)[0];
    if (clean.startsWith('.') && clean !== '.' && clean !== '..' && !clean.endsWith('/')) found.push(clean);
  }
  return [...new Set(found)];
}

// Runtime browser modules must use only relative imports. Node builtins,
// bare packages, data: URLs, and remote URLs are not browser-loadable here.
export function disallowedRuntimeImports(source) {
  return moduleImports(source).filter(specifier => !specifier.startsWith('.'));
}

// Enforce the documented privacy boundary in the extension manifest.
export function manifestPolicyProblems(manifest) {
  const problems = [];
  const allowedPermissions = new Set(['storage', 'tabs', 'alarms']);
  if (!Array.isArray(manifest.permissions)) problems.push('permissions must be a list');
  else {
    const seen = new Set();
    for (const permission of manifest.permissions) {
      if (!allowedPermissions.has(permission)) problems.push(`permission is not allowed: ${permission}`);
      if (seen.has(permission)) problems.push(`permission is repeated: ${permission}`);
      seen.add(permission);
    }
  }
  if (manifest.optional_permissions !== undefined) {
    if (!Array.isArray(manifest.optional_permissions)) problems.push('optional_permissions must be a list');
    else {
      const seen = new Set();
      for (const permission of manifest.optional_permissions) {
        if (permission !== 'history') problems.push(`optional permission is not allowed: ${permission}`);
        if (seen.has(permission)) problems.push(`optional permission is repeated: ${permission}`);
        seen.add(permission);
      }
    }
  }
  for (const key of ['host_permissions', 'optional_host_permissions']) {
    if (manifest[key] !== undefined && (!Array.isArray(manifest[key]) || manifest[key].length)) {
      problems.push(`${key} must be empty`);
    }
  }
  if (manifest.content_scripts !== undefined && (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length)) {
    problems.push('content_scripts must be empty');
  }
  return problems;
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
