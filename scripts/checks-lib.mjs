// Shared static checks for runtime modules and HTML assets.
// Kept dependency-free so check, package, and release scripts can reuse it.
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const REGEX_PREFIX_KEYWORDS = new Set([
  'return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'of', 'instanceof', 'yield', 'await', 'else', 'do', 'new', 'default',
]);
const CONTROL_PAREN_KEYWORDS = new Set(['if', 'for', 'while', 'with', 'switch', 'catch']);
const BLOCK_PREFIX_KEYWORDS = new Set(['else', 'do', 'try', 'finally', 'catch']);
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
  const braceStack = [];
  let i = 0;
  const afterProperty = index => {
    const before = tokens[index - 1];
    return before?.type === 'punct' && (before.value === '.' || before.value === '?.');
  };
  const canStartRegex = () => {
    const prev = tokens[tokens.length - 1];
    if (!prev) return true;
    if (prev.type === 'id') {
      if (afterProperty(tokens.length - 1)) return false;
      return REGEX_PREFIX_KEYWORDS.has(prev.value);
    }
    if (prev.type === 'punct') {
      if (prev.value === ')') return prev.controlParen === true;
      if (prev.value === '}') return prev.closesBlock === true;
      if (['.', '?.', ']', '++', '--'].includes(prev.value)) return false;
      return true;
    }
    return false;
  };
  const statementStart = index => {
    const before = tokens[index - 1];
    if (!before) return true;
    if (before.type === 'punct') return before.value === ';' || before.value === '{' ||
      (before.value === '}' && before.closesBlock === true) || (before.value === ')' && before.controlParen === true);
    return before.type === 'id' && ['else', 'do', 'try', 'finally', 'export', 'default'].includes(before.value);
  };
  const functionKeyword = openIndex => {
    let index = openIndex - 1;
    if (tokens[index]?.type === 'id' && tokens[index].value !== 'function') index--;
    if (tokens[index]?.type === 'punct' && tokens[index].value === '*') index--;
    return tokens[index]?.type === 'id' && tokens[index].value === 'function' ? index : -1;
  };
  const classKeyword = () => {
    for (let index = tokens.length - 1; index >= 0 && tokens.length - index <= 8; index--) {
      const token = tokens[index];
      if (token.type === 'id' && token.value === 'class') return index;
      if (token.type === 'punct' && [';', '=', '{', '}', '(', ')', ',', ':'].includes(token.value)) return -1;
    }
    return -1;
  };
  const pushPunct = value => {
    const prev = tokens[tokens.length - 1];
    if (value === '(') {
      let control = false;
      if (prev?.type === 'id' && CONTROL_PAREN_KEYWORDS.has(prev.value)) {
        control = !afterProperty(tokens.length - 1);
      } else if (prev?.type === 'id' && prev.value === 'await' && tokens[tokens.length - 2]?.type === 'id' && tokens[tokens.length - 2].value === 'for') {
        control = !afterProperty(tokens.length - 2);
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
    if (value === '{') {
      let block = !prev || (prev.type === 'punct' && ((prev.value === ')' && prev.controlParen === true) || prev.value === ';' || prev.value === '{')) ||
        (prev.type === 'id' && BLOCK_PREFIX_KEYWORDS.has(prev.value));
      if (prev?.type === 'punct' && prev.value === ')') {
        let depth = 0, open = -1;
        for (let index = tokens.length - 1; index >= 0; index--) {
          const token = tokens[index];
          if (token.type !== 'punct') continue;
          if (token.value === ')') depth++;
          else if (token.value === '(' && --depth === 0) { open = index; break; }
        }
        if (open >= 0) {
          const fn = functionKeyword(open);
          if (fn >= 0) {
            let start = fn;
            if (tokens[start - 1]?.type === 'id' && tokens[start - 1].value === 'async') start--;
            block = statementStart(start);
          }
        }
      }
      const classIndex = classKeyword();
      if (classIndex >= 0) block = statementStart(classIndex);
      braceStack.push(block);
      tokens.push({ type: 'punct', value });
      return;
    }
    if (value === '}') {
      const closesBlock = braceStack.pop() === true;
      tokens.push({ type: 'punct', value, closesBlock });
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

// Return static specifiers plus a count of computed dynamic imports. Runtime
// policy uses the count to fail closed when a specifier is not literal.
function scanModuleImports(source) {
  const tokens = tokenize(source);
  const found = [];
  let computed = 0;
  const staticSpecifier = token => token?.type === 'string' || token?.type === 'template' ? token.value : null;
  const parenthesizedSpecifier = start => {
    let index = start, opens = 0;
    while (tokens[index]?.type === 'punct' && tokens[index].value === '(') { opens++; index++; }
    const token = tokens[index];
    const value = staticSpecifier(token);
    if (value === null) return null;
    index++;
    for (let close = 0; close < opens; close++, index++) {
      if (tokens[index]?.type !== 'punct' || tokens[index].value !== ')') return null;
    }
    const after = tokens[index];
    if (after?.type !== 'punct' || (after.value !== ')' && after.value !== ',')) return null;
    return { value, next: index };
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== 'id') continue;
    if (token.value === 'import') {
      const prev = tokens[i - 1];
      if (prev?.type === 'punct' && (prev.value === '.' || prev.value === '?.')) continue; // property access
      const next = tokens[i + 1];
      if (next?.type === 'string') { found.push(next.value); continue; }
      if (next?.type === 'punct' && next.value === '(') {
        const argument = parenthesizedSpecifier(i + 2);
        if (argument) found.push(argument.value);
        else computed++;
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
      const argument = parenthesizedSpecifier(i + 2);
      if (!argument || tokens[argument.next]?.value !== ',') continue;
      const tail = tokens.slice(argument.next + 1, argument.next + 7).map(part => part.value).join('');
      if (tail.includes('import.meta.url')) found.push(argument.value);
    }
  }
  return { found: [...new Set(found)], computed };
}

// Return every static module specifier found in imports/exports, literal dynamic
// imports, and new URL('...', import.meta.url). Comments, strings, template
// text, and regex literals do not produce specifiers.
export function moduleImports(source) {
  return scanModuleImports(source).found;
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

// Runtime browser modules must use only relative static imports. Node builtins,
// bare packages, data: URLs, remote URLs, and computed dynamic imports are not
// browser-loadable under this policy.
export function disallowedRuntimeImports(source) {
  const { found, computed } = scanModuleImports(source);
  const problems = found.filter(specifier => !specifier.startsWith('.'));
  if (computed) problems.push('<computed dynamic import>');
  return problems;
}

function cspProblems(csp) {
  const problems = [];
  if (!csp || typeof csp !== 'object' || Array.isArray(csp)) return ['content_security_policy must be an object'];
  for (const key of Object.keys(csp)) {
    if (key !== 'extension_pages') problems.push(`content_security_policy.${key} is not allowed`);
  }
  const policy = csp.extension_pages;
  if (typeof policy !== 'string' || !policy.trim()) {
    problems.push('content_security_policy.extension_pages must be a policy string');
    return problems;
  }
  const directives = new Map();
  for (const part of policy.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const name = tokens.shift().toLowerCase();
    directives.set(name, tokens.map(token => token.toLowerCase()));
  }
  for (const required of ['default-src', 'script-src', 'object-src']) {
    const values = directives.get(required);
    if (!values || values.length !== 1 || values[0] !== "'self'") {
      problems.push(`${required} must be exactly 'self'`);
    }
  }
  for (const [name, values] of directives) {
    for (const token of values) {
      if (token === "'self'") continue;
      if (name === 'img-src' && token === 'data:') continue;
      if (name === 'style-src' && token === "'unsafe-inline'") continue;
      problems.push(`content_security_policy ${name} contains disallowed source: ${token}`);
    }
  }
  return problems;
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
  if (manifest.web_accessible_resources !== undefined) {
    if (!Array.isArray(manifest.web_accessible_resources) || manifest.web_accessible_resources.length) {
      problems.push('web_accessible_resources must be empty or absent');
    }
  }
  if (manifest.externally_connectable !== undefined) {
    const external = manifest.externally_connectable;
    const empty = external && typeof external === 'object' && !Array.isArray(external) &&
      Object.values(external).every(value => Array.isArray(value) ? value.length === 0 : value == null);
    if (!empty) problems.push('externally_connectable is not allowed');
  }
  if (manifest.devtools_page !== undefined) problems.push('devtools_page is not allowed');
  if (manifest.chrome_url_overrides !== undefined) {
    const overrides = manifest.chrome_url_overrides;
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) || Object.keys(overrides).length) {
      problems.push('chrome_url_overrides is not allowed');
    }
  }
  if (manifest.side_panel !== undefined) problems.push('side_panel is not allowed');
  if (manifest.content_security_policy !== undefined) {
    problems.push(...cspProblems(manifest.content_security_policy));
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
