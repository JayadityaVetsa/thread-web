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
  const entries = [];
  const add = (value, asset = false) => entries.push({ value, asset });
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
      if (next?.type === 'string') { add(next.value); continue; }
      if (next?.type === 'punct' && next.value === '(') {
        const argument = parenthesizedSpecifier(i + 2);
        if (argument) add(argument.value);
        else computed++;
        continue;
      }
      if (next?.type === 'punct' && next.value === '.') continue; // import.meta
      for (let j = i + 1; j < tokens.length; j++) {
        const part = tokens[j];
        if (part.type === 'punct' && part.value === ';') break;
        if (part.type === 'id' && part.value === 'from' && tokens[j + 1]?.type === 'string') {
          add(tokens[j + 1].value);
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
          add(tokens[j + 1].value);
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
      if (tail.includes('import.meta.url')) add(argument.value, true);
    }
  }
  return { found: [...new Set(entries.map(entry => entry.value))], entries, computed };
}

// Return every static module specifier found in imports/exports, literal dynamic
// imports, and new URL('...', import.meta.url). Comments, strings, template
// text, and regex literals do not produce specifiers.
export function moduleImports(source) {
  return scanModuleImports(source).found;
}

// Browser ES modules cannot load a directory or parent-directory specifier.
export function isInvalidRelativeImport(specifier) {
  const clean = String(specifier ?? '').split(/[?#]/)[0];
  return clean === '.' || clean === '..' || clean.endsWith('/');
}

const relativeClean = specifier => {
  const clean = String(specifier ?? '').split(/[?#]/)[0];
  return clean === '.' || clean === '..' || clean.startsWith('./') || clean.startsWith('../') ? clean : null;
};

// Module import specifiers, including invalid relative forms such as '.', '..',
// and trailing-slash paths. URL asset calls are kept separate because a
// directory URL like new URL('..', import.meta.url) is valid for Node helpers.
export function relativeModuleImports(source) {
  const found = [];
  for (const entry of scanModuleImports(source).entries) {
    if (entry.asset) continue;
    const clean = relativeClean(entry.value);
    if (clean !== null) found.push(clean);
  }
  return [...new Set(found)];
}

// Concrete relative URL asset references from new URL(..., import.meta.url).
export function relativeAssetUrls(source) {
  const found = [];
  for (const entry of scanModuleImports(source).entries) {
    if (!entry.asset) continue;
    const clean = relativeClean(entry.value);
    if (clean !== null && !isInvalidRelativeImport(clean)) found.push(clean);
  }
  return [...new Set(found)];
}

// Return unique relative specifiers referenced by module imports, re-exports,
// dynamic imports, and concrete URL assets.
export function relativeImports(source) {
  return [...new Set([...relativeModuleImports(source), ...relativeAssetUrls(source)])];
}

// Runtime browser modules must use only relative static imports. Node builtins,
// bare packages, data: URLs, remote URLs, invalid relative forms, and computed
// dynamic imports are not browser-loadable under this policy.
export function disallowedRuntimeImports(source) {
  const { found, computed } = scanModuleImports(source);
  const problems = [];
  for (const specifier of found) {
    const clean = specifier.split(/[?#]/)[0];
    const relative = clean === '.' || clean === '..' || clean.startsWith('./') || clean.startsWith('../');
    if (!relative) problems.push(specifier);
    else if (isInvalidRelativeImport(clean)) problems.push(`<invalid relative import: ${clean}>`);
  }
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
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return ['manifest must be an object'];
  const allowedManifestKeys = new Set([
    'manifest_version', 'name', 'short_name', 'description', 'version', 'minimum_chrome_version',
    'permissions', 'optional_permissions', 'host_permissions', 'optional_host_permissions',
    'content_scripts', 'web_accessible_resources', 'externally_connectable',
    'content_security_policy', 'background', 'action', 'options_ui', 'icons',
  ]);
  for (const key of Object.keys(manifest)) {
    if (!allowedManifestKeys.has(key)) problems.push(`manifest key is not allowed: ${key}`);
  }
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
  const rejectExtraKeys = (value, allowed, label) => {
    if (value === undefined) return;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      problems.push(`${label} must be an object`);
      return;
    }
    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) problems.push(`${label}.${key} is not allowed`);
    }
  };
  const checkString = (value, label) => {
    if (value !== undefined && (typeof value !== 'string' || !value.trim())) problems.push(`${label} must be a non-empty string`);
  };
  rejectExtraKeys(manifest.background, new Set(['service_worker', 'type']), 'background');
  if (manifest.background && typeof manifest.background === 'object' && !Array.isArray(manifest.background)) {
    checkString(manifest.background.service_worker, 'background.service_worker');
    if (manifest.background.type !== undefined && manifest.background.type !== 'module') {
      problems.push('background.type must be module');
    }
  }
  rejectExtraKeys(manifest.action, new Set(['default_title', 'default_popup', 'default_icon']), 'action');
  if (manifest.action && typeof manifest.action === 'object' && !Array.isArray(manifest.action)) {
    checkString(manifest.action.default_title, 'action.default_title');
    checkString(manifest.action.default_popup, 'action.default_popup');
    if (manifest.action.default_icon !== undefined) {
      if (!manifest.action.default_icon || typeof manifest.action.default_icon !== 'object' || Array.isArray(manifest.action.default_icon)) {
        problems.push('action.default_icon must be an object');
      } else {
        for (const [size, icon] of Object.entries(manifest.action.default_icon)) {
          if (!/^\d+$/.test(size)) problems.push(`action.default_icon.${size} is not a valid size`);
          checkString(icon, `action.default_icon.${size}`);
        }
      }
    }
  }
  rejectExtraKeys(manifest.options_ui, new Set(['page', 'open_in_tab']), 'options_ui');
  if (manifest.options_ui && typeof manifest.options_ui === 'object' && !Array.isArray(manifest.options_ui)) {
    checkString(manifest.options_ui.page, 'options_ui.page');
    if (manifest.options_ui.open_in_tab !== undefined && typeof manifest.options_ui.open_in_tab !== 'boolean') {
      problems.push('options_ui.open_in_tab must be a boolean');
    }
  }
  if (manifest.icons !== undefined) {
    if (!manifest.icons || typeof manifest.icons !== 'object' || Array.isArray(manifest.icons)) {
      problems.push('icons must be an object');
    } else {
      for (const [size, icon] of Object.entries(manifest.icons)) {
        if (!/^\d+$/.test(size)) problems.push(`icons.${size} is not a valid size`);
        checkString(icon, `icons.${size}`);
      }
    }
  }
  // CSP is mandatory: a missing policy must never pass the privacy gate.
  problems.push(...cspProblems(manifest.content_security_policy));
  return problems;
}

const ignoredAsset = /^(?:data:|blob:|about:|javascript:|mailto:|tel:)/i;
function cleanAsset(value) {
  const text = String(value ?? '').trim();
  if (!text || text.startsWith('#') || text.startsWith('?') || ignoredAsset.test(text)) return null;
  return text.split(/[?#]/)[0];
}

// Remote, protocol-relative, and non-data external asset references are not
// allowed in the offline runtime. Data/blob/about URLs are handled separately.
export function isRemoteAsset(value) {
  const text = String(value ?? '').trim();
  if (!text || /^(?:data:|blob:|about:)/i.test(text)) return false;
  return text.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(text);
}

// Return unique asset URLs from CSS url(...) and quoted @import rules.
export function cssAssets(source) {
  const found = [];
  const add = value => { const clean = cleanAsset(value); if (clean) found.push(clean); };
  const scan = String(source ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  let match;
  const urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi;
  while ((match = urlPattern.exec(scan))) add(match[1] ?? match[2] ?? match[3]);
  const importPattern = /@import\s+(?:"([^"]+)"|'([^']+)')/gi;
  while ((match = importPattern.exec(scan))) add(match[1] ?? match[2]);
  return [...new Set(found)];
}

// Split srcset candidates without breaking commas inside data URLs.
function srcsetAssets(value) {
  const found = [];
  const text = String(value ?? '');
  let index = 0;
  while (index < text.length) {
    while (index < text.length && /[\s,]/.test(text[index])) index++;
    if (index >= text.length) break;
    const start = index;
    while (index < text.length && !/\s/.test(text[index])) index++;
    const token = text.slice(start, index);
    const endsCandidate = token.endsWith(',');
    const url = token.replace(/,+$/, '');
    if (url) found.push(url);
    if (endsCandidate) continue;
    while (index < text.length && text[index] !== ',') index++;
  }
  return found;
}

// Return unique asset URLs from HTML src/href, srcset, inline style, and style
// blocks. Data URLs, fragments, and query-only values are ignored; remote and
// protocol-relative URLs are returned so gates can reject them explicitly.
export function htmlAssets(source) {
  const found = [];
  const add = value => { const clean = cleanAsset(value); if (clean) found.push(clean); };
  // Anchor href values are navigation links, not loaded page assets.
  const markup = String(source ?? '').replace(/<a\b[^>]*>/gi, '');
  let match;
  const attrPattern = /\b(?:src|href)\s*=\s*(["'])(.*?)\1/gi;
  while ((match = attrPattern.exec(markup))) add(match[2]);
  const srcsetPattern = /\bsrcset\s*=\s*(["'])(.*?)\1/gi;
  while ((match = srcsetPattern.exec(markup))) {
    for (const url of srcsetAssets(match[2])) add(url);
  }
  const styleAttrPattern = /\bstyle\s*=\s*(["'])([\s\S]*?)\1/gi;
  while ((match = styleAttrPattern.exec(markup))) {
    for (const asset of cssAssets(match[2])) add(asset);
  }
  const styleBlockPattern = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((match = styleBlockPattern.exec(markup))) {
    for (const asset of cssAssets(match[1])) add(asset);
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
