#!/usr/bin/env node
// Focused regression checks for shared static tooling.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleImports, relativeImports, isInvalidRelativeImport, disallowedRuntimeImports, manifestPolicyProblems, htmlAssets, cssAssets, isRemoteAsset, outputPathProblems } from '../scripts/checks-lib.mjs';
import { heldoutEvent } from '../eval/runner-heldout.mjs';
import { scenarioEventTime } from '../eval/runner.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

assert.deepEqual(
  moduleImports(`
    // import x from './comment.mjs'
    const text = "import y from './string.mjs'";
    const template = \`import z from './template.mjs'\`;
    const regex = /['"]/;
    import './side.mjs';
  `),
  ['./side.mjs'],
  'comments, strings, template text, and regex literals do not create imports',
);

assert.deepEqual(
  relativeImports(`
    import{x}from'./compact.mjs';
    import y, * as z from "./multi.mjs?raw";
    export*from'./star.mjs';
    export { a as b } from './named.mjs';
    const lazy = import('./lazy.mjs');
    new URL('./asset.json', import.meta.url);
    import.meta.url;
  `),
  ['./compact.mjs', './multi.mjs', './star.mjs', './named.mjs', './lazy.mjs', './asset.json'],
  'compact imports, re-exports, dynamic imports, and asset URLs are found',
);

assert.deepEqual(
  moduleImports('const m = `${await import("./hidden.mjs")}`;'),
  ['./hidden.mjs'],
  'dynamic imports inside template expressions are found',
);
assert.deepEqual(
  moduleImports('const lazy = import(`./t.mjs`);'),
  ['./t.mjs'],
  'a static no-substitution template is a dynamic import specifier',
);
assert.deepEqual(
  moduleImports('const lazy = import(`./${name}.mjs`);'),
  [],
  'a computed template specifier is not reported as static',
);
assert.deepEqual(
  moduleImports('const t = `import "./text.mjs" ${`nested ${import("./nested.mjs")}`} tail`;'),
  ['./nested.mjs'],
  'template text is ignored while nested expression imports are found',
);
assert.deepEqual(
  moduleImports('const t = `outer ${ value ? `${import("./deep.mjs")}` : "" } end`;'),
  ['./deep.mjs'],
  'nested templates in expressions are tokenized',
);
assert.deepEqual(
  moduleImports('const t = `escaped \\` import("./ignored.mjs")`; const m = await import("./after.mjs");'),
  ['./after.mjs'],
  'escaped backticks stay inside template text',
);
assert.deepEqual(
  moduleImports('const t = `braces ${ { a: 1, b: () => import("./obj.mjs") } } done`;'),
  ['./obj.mjs'],
  'braces inside template expressions are tracked',
);
assert.deepEqual(
  moduleImports('const t = `x ${ /* } */ import("./comment.mjs") }`;'),
  ['./comment.mjs'],
  'comments with braces inside template expressions are skipped',
);
assert.deepEqual(
  moduleImports('const asset = new URL(`./asset.json`, import.meta.url);'),
  ['./asset.json'],
  'a static template is recognized in a URL asset call',
);
assert.deepEqual(
  moduleImports('if (x) /import ".\\/evil.mjs"/.test(s);'),
  [],
  'regex after a control-statement parenthesis is not an import',
);
assert.deepEqual(
  moduleImports('function f(){ return /import ".\\/a.mjs"/; } const r = /import ".\\/b.mjs"/;'),
  [],
  'regex literals after return or assignment never produce imports',
);
assert.deepEqual(
  moduleImports('obj.import("./x.mjs"); new A().import("./y.mjs"); obj?.import("./z.mjs"); import("./real.mjs");'),
  ['./real.mjs'],
  'method and property names called import are not imports',
);
assert.deepEqual(
  moduleImports("let a = 0; a++ / 2; const m = await import('./missed.mjs');"),
  ['./missed.mjs'],
  'postfix increment followed by division does not hide later imports',
);
assert.deepEqual(
  moduleImports("let a = 0; a-- / 2; const m = await import('./after-decrement.mjs');"),
  ['./after-decrement.mjs'],
  'postfix decrement followed by division does not hide later imports',
);
assert.deepEqual(
  moduleImports("const ratio = foo() / 2; import './after-division.mjs';"),
  ['./after-division.mjs'],
  'division after a call does not hide later import declarations',
);
assert.deepEqual(
  moduleImports("import(('node:fs')); import(('./hidden.mjs')); import((`./t.mjs`)); import((('./deep.mjs')));"),
  ['node:fs', './hidden.mjs', './t.mjs', './deep.mjs'],
  'parenthesized static specifiers are found in dynamic imports',
);
assert.deepEqual(
  moduleImports("import((a ? './a' : './b')); import(('./a' + x));"),
  [],
  'computed parenthesized dynamic imports do not produce static specifiers',
);
assert.deepEqual(
  moduleImports("import('./a' && location.hash); import('./b' + x); import('./c'.replace('c', remote));"),
  [],
  'expressions starting with a string literal are computed dynamic imports',
);
assert.deepEqual(moduleImports('const o = { import() { return 1; } }; class A { import(x) { return x; } }'), [], 'object and class methods named import are not dynamic imports');
assert.deepEqual(disallowedRuntimeImports('const o = { import() { return 1; } }; class A { import(x) { return x; } }'), [], 'methods named import are allowed by runtime import policy');
assert.deepEqual(disallowedRuntimeImports("const o = { import(x = import('./ok.mjs')) { return x; } };"), [], 'dynamic imports inside a method default parameter are still checked');
assert.deepEqual(disallowedRuntimeImports('const p = x; const o = { import() { return import(p); } };'), ['<computed dynamic import>'], 'dynamic imports inside a method body still fail closed');
assert.deepEqual(disallowedRuntimeImports("import('https://evil.example/x.js')\n{ const a = 1; }"), ['https://evil.example/x.js'], 'remote dynamic import followed by an ASI block fails closed');
assert.deepEqual(disallowedRuntimeImports("import(remote)\n{ const a = 1; }"), ['<computed dynamic import>'], 'computed dynamic import followed by an ASI block fails closed');
assert.deepEqual(disallowedRuntimeImports('const o = { import() { return 1; } }; class A { import(x) { return x; } }'), [], 'object and class methods named import remain allowed');
assert.deepEqual(disallowedRuntimeImports('const o = { import(x)\n{ return x; } }; class A {\n import(x)\n { return x; }\n}'), [], 'multiline object and class methods named import remain allowed');
assert.deepEqual(disallowedRuntimeImports("class A { static { import(remote)\n{ const a = 1; } } }"), ['<computed dynamic import>'], 'dynamic import in a class static block followed by an ASI block fails closed');
assert.deepEqual(disallowedRuntimeImports("const o = { m() { return import(remote)\n{ const a = 1; } } };"), ['<computed dynamic import>'], 'dynamic import in a method body followed by an ASI block fails closed');
assert.deepEqual(
  disallowedRuntimeImports("import(('node:fs')); import(('./ok.mjs'));"),
  ['node:fs'],
  'parenthesized dynamic imports are checked by the runtime import policy',
);
assert.deepEqual(
  disallowedRuntimeImports("import('./a' + x); import('./b' && remote); import('./c'.replace('c', remote));"),
  ['<computed dynamic import>'],
  'computed dynamic imports with leading strings fail closed at runtime',
);
assert.deepEqual(
  moduleImports('async function f(y){ for await (const x of y) /import ".\\/evil.mjs"/.test(x); }'),
  [],
  'regex after a for-await control parenthesis is not an import',
);
assert.deepEqual(
  moduleImports('export default /import ".\\/evil.mjs"/;'),
  [],
  'regex after export default is not an import',
);
assert.deepEqual(
  moduleImports('if (x) {} /import ".\\/evil.mjs"/.test(s);'),
  [],
  'regex after a control block is not an import',
);
assert.deepEqual(
  moduleImports("const a = {} / 2; const m = await import('./ok.mjs'); if (x) { y(); } /re/.test(s); const n = await import('./ok2.mjs');"),
  ['./ok.mjs', './ok2.mjs'],
  'object-literal division and regex after a block do not hide later imports',
);
assert.deepEqual(
  moduleImports("const asset = new URL(('./asset.json'), import.meta.url); const computed = new URL(('./a' + x), import.meta.url);"),
  ['./asset.json'],
  'parenthesized static URL asset arguments are found without accepting computed ones',
);
assert.deepEqual(
  moduleImports("new URL('./a.png', import.meta?.url); new URL('./b.png', (import.meta).url); new URL('./c.png', import.meta['url']); new URL('./d.png', import.meta[\"url\"]); new URL('./e.png', (import.meta)?.url); new URL('./f.png', (import.meta.url)); new URL('./g.png', ((import.meta)['url']));"),
  ['./a.png', './b.png', './c.png', './d.png', './e.png', './f.png', './g.png'],
  'equivalent import.meta.url forms resolve as URL assets',
);
assert.deepEqual(
  moduleImports("new URL('./h.png', import.meta?.['url']); new URL('./i.png', (import.meta)?.['url']); new URL('./j.png', ((import.meta))?.['url']); new URL('./k.png', import.meta.url.href); new URL('./l.png', import.meta?.url?.href); new URL('./m.png', import.meta['url']['href']); new URL('./n.png', import.meta.url?.['href']); new URL('./o.png', import.meta?.['url']?.href);"),
  ['./h.png', './i.png', './j.png', './k.png', './l.png', './m.png', './n.png', './o.png'],
  'optional computed import.meta.url forms and href chains resolve as URL assets',
);
assert.deepEqual(
  moduleImports("new URL('./not-asset.png', 'import.meta.url'); new URL('./also-not.png', import.meta.url + ''); const key = 'url'; new URL('./computed.png', import.meta?.[key]); new URL('./computed-href.png', import.meta.url[hrefName]);"),
  [],
  'string text, computed optional access, or compound expressions containing import.meta.url are not module URL bases',
);
assert.deepEqual(
  moduleImports('function f() {} /import ".\\/evil.mjs"/.test(s); async function g() {} /import ".\\/evil2.mjs"/.test(s); class A {} /import ".\\/evil3.mjs"/.test(s);'),
  [],
  'regex after function or class declarations is not an import',
);
assert.deepEqual(
  moduleImports('const a = function() {} / 2; const b = async function() {} / 2; const c = class {} / 2; const m = await import("./ok.mjs");'),
  ['./ok.mjs'],
  'division after function or class expressions does not hide later imports',
);

assert.deepEqual(
  moduleImports("import fs from 'node:fs'; import pkg from 'browser-pkg'; import './local.mjs';"),
  ['node:fs', 'browser-pkg', './local.mjs'],
);
assert.deepEqual(
  disallowedRuntimeImports("import './ok.mjs'; import fs from 'node:fs'; import pkg from 'browser-pkg';"),
  ['node:fs', 'browser-pkg'],
  'runtime modules reject node builtins and bare packages',
);
assert.deepEqual(disallowedRuntimeImports("export { x } from './ok.mjs'; import('./also-ok.mjs');"), []);
assert.deepEqual(moduleImports("const p = './x.mjs'; import(p);"), [], 'computed imports are not static specifiers');
assert.deepEqual(
  disallowedRuntimeImports("const p = './x.mjs'; import(p);"),
  ['<computed dynamic import>'],
  'computed dynamic imports fail closed in runtime policy',
);
assert.deepEqual(
  disallowedRuntimeImports('const name = "x"; await import(`./${name}.mjs`);'),
  ['<computed dynamic import>'],
  'computed template dynamic imports fail closed in runtime policy',
);
assert.deepEqual(
  disallowedRuntimeImports("const p = './x.mjs'; import('./ok.mjs');"), []);

assert.deepEqual(
  relativeImports("import '.'; import './dir/'; import '../'; import './ok.mjs'; new URL('..', import.meta.url); new URL('./asset.json', import.meta.url);"),
  ['.', './dir/', '../', './ok.mjs', './asset.json'],
  'relative imports include invalid module forms while valid asset URLs stay in the list',
);
assert.equal(isInvalidRelativeImport('.'), true);
assert.equal(isInvalidRelativeImport('..'), true);
assert.equal(isInvalidRelativeImport('./dir/'), true);
assert.equal(isInvalidRelativeImport('./ok.mjs'), false);
assert.deepEqual(
  disallowedRuntimeImports("import '.'; import './dir/'; import '../'; import './ok.mjs';"),
  ['<invalid relative import: .>', '<invalid relative import: ./dir/>', '<invalid relative import: ../>'],
  'runtime module policy rejects directory and parent-directory implications',
);

assert.deepEqual(
  htmlAssets('<link rel="stylesheet" href="app.css?v=1"><img srcset="./a.png 1x, //cdn.example/b.png 2x"><div style="background:url(\'bg.png\')"></div><style>.x{background:url(css-bg.png)}</style><link rel="icon" href="data:image/svg+xml,x">'),
  ['app.css', './a.png', '//cdn.example/b.png', 'bg.png', 'css-bg.png'],
  'HTML assets include srcset, inline style, and style blocks while ignoring data URLs',
);
assert.deepEqual(
  htmlAssets('<img src=missing.png><script src=remote.js></script><link rel=stylesheet href=app.css>'),
  ['missing.png', 'remote.js', 'app.css'],
  'unquoted HTML asset attributes are scanned',
);
assert.deepEqual(
  htmlAssets('<!-- <img src="commented.png"> --> <img src="./ok.png"><script>const x = \'<img src="script-text.png">\';</script>'),
  ['./ok.png'],
  'HTML comments and script body text do not create assets',
);
assert.deepEqual(
  htmlAssets('<!--><img src="a.png"><!---><img src="b.png"><!-- hide --!><img src="c.png">'),
  ['a.png', 'b.png', 'c.png'],
  'abrupt and bang-closed HTML comments do not hide later assets',
);
assert.deepEqual(
  htmlAssets('<object data="https://cdn.example/x"></object><video poster="https://cdn.example/p.jpg"></video><source src="clip.mp4"><embed src="movie.bin">'),
  ['https://cdn.example/x', 'https://cdn.example/p.jpg', 'clip.mp4', 'movie.bin'],
  'object data, video poster, source src, and embed src are scanned',
);
assert.deepEqual(
  htmlAssets('<svg><image xlink:href="https://cdn.example/svg.png"></image><use xlink:href="missing-use.svg#icon"></use><use href="#local"></use><a xlink:href="https://example.org/nav"><text>go</text></a></svg>'),
  ['https://cdn.example/svg.png', 'missing-use.svg'],
  'SVG image and use references are scanned while fragments and anchor navigation are ignored',
);
assert.deepEqual(
  htmlAssets('<a href="https://example.org/a">a</a><area href="https://example.org/b"><link rel="canonical" href="https://example.org/c"><link rel="alternate" href="feed.xml"><link rel="alternate stylesheet" href="theme.css">'),
  ['theme.css'],
  'navigation and metadata links are not loaded assets, while alternate stylesheets still count',
);
assert.deepEqual(
  htmlAssets('<a href="https://example.org/page"><img src="./inside.png"></a><img src="./outside.png">'),
  ['./inside.png', './outside.png'],
  'anchor navigation href is ignored while nested loaded assets are kept',
);
assert.deepEqual(
  cssAssets('body{background:url(../img/x.png)} @import "foo.css"; @import url("bar.css?v=2");').sort(),
  ['../img/x.png', 'bar.css', 'foo.css'],
  'CSS assets include url() and quoted @import references',
);
assert.deepEqual(
  htmlAssets('<img srcset="data:image/svg+xml,%3Csvg%3E 1x, ./ok.png 2x" src="./ok.png"><a href="https://example.org/page">link</a>'),
  ['./ok.png'],
  'srcset data URLs and anchor navigation links are not treated as local assets',
);
assert.deepEqual(
  cssAssets('/* url(https://evil.example/x.png) */ body{background:url(./ok.png)}'),
  ['./ok.png'],
  'CSS comments are ignored while scanning assets',
);
assert.equal(isRemoteAsset('https://cdn.example/x.js'), true);
assert.equal(isRemoteAsset('//cdn.example/x.js'), true);
assert.equal(isRemoteAsset('./local.js'), false);
assert.equal(isRemoteAsset('data:image/svg+xml,x'), false);

const heldoutClock = Date.parse('2026-12-19T10:00:00Z');
const heldoutEvents = [{ id: 'v0', time: heldoutClock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a', pageTitle: 'Same' }];
const titleUsed = new Set();
assert.equal(heldoutEvent({ title: 'Same', url: 'https://example.org/a' }, 0, heldoutEvents, heldoutClock, titleUsed)?.id, 'v0');
assert.equal(heldoutEvent({ title: 'Same', url: 'https://example.org/b' }, 1, heldoutEvents, heldoutClock, titleUsed), null, 'duplicate-title held-out row cannot reuse an event');
const urlUsed = new Set();
assert.equal(heldoutEvent({ title: 'Other', url: 'https://example.org/a' }, 0, heldoutEvents, heldoutClock, urlUsed)?.id, 'v0');
assert.equal(heldoutEvent({ title: 'Other', url: 'https://example.org/a' }, 1, heldoutEvents, heldoutClock, urlUsed), null, 'duplicate-URL held-out row cannot reuse an event');
assert.equal(scenarioEventTime({ timeOffset: 0 }, 5, heldoutClock), heldoutClock, 'explicit zero timeOffset is honored at non-first indexes');
assert.equal(scenarioEventTime({}, 5, heldoutClock), heldoutClock + 5 * 60000, 'missing timeOffset falls back to index spacing');
assert.equal(scenarioEventTime({ timeOffset: 120000 }, 5, heldoutClock), heldoutClock + 120000, 'explicit nonzero timeOffset is honored');
const offsetEvents = [
  { id: 'early', time: heldoutClock, url: 'https://example.org/same', reopenUrl: 'https://example.org/same', pageTitle: 'Same' },
  { id: 'late', time: heldoutClock + 5 * 60000, url: 'https://example.org/same', reopenUrl: 'https://example.org/same', pageTitle: 'Same' },
];
assert.equal(heldoutEvent({ title: 'Same', url: 'https://example.org/same', timeOffset: 0 }, 5, offsetEvents, heldoutClock, new Set())?.id, 'early', 'held-out explicit zero timeOffset picks the clock-base event');

const validManifest = {
  name: 'Thread — test manifest',
  version: '2.0.0',
  minimum_chrome_version: '109',
  background: { service_worker: 'apps/extension/background.js', type: 'module' },
  permissions: ['storage', 'tabs', 'alarms'],
  optional_permissions: ['history'],
  content_security_policy: {
    extension_pages: "default-src 'self'; script-src 'self'; object-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
  },
};
assert.deepEqual(manifestPolicyProblems(validManifest), []);
assert.ok(manifestPolicyProblems({ ...validManifest, content_security_policy: { extension_pages: "default-src *; default-src 'self'; script-src 'self'; object-src 'self'" } }).some(p => /repeats directive/.test(p)), 'duplicate CSP directives are rejected even when the last directive is safe');
assert.ok(manifestPolicyProblems({ ...validManifest, content_security_policy: { extension_pages: "default-src 'self'; script-src 'self' 'self'; object-src 'self'" } }).some(p => /repeats a source token/.test(p)), 'duplicate CSP source tokens are rejected');
assert.ok(manifestPolicyProblems({ ...validManifest, content_security_policy: { extension_pages: "default-src 'self';; script-src 'self'; object-src 'self'" } }).some(p => /empty directive/.test(p)), 'empty CSP directives are rejected');
assert.ok(manifestPolicyProblems({ ...validManifest, host_permissions: ['<all_urls>'] }).some(p => /host_permissions/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, content_scripts: [{ matches: ['<all_urls>'] }] }).some(p => /content_scripts/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, optional_permissions: ['history', 'bookmarks'] }).some(p => /optional permission/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, permissions: ['storage', 'tabs', 'alarms', 'cookies'] }).some(p => /permission is not allowed/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, permissions: ['storage', 'tabs', 'alarms', 'storage'] }).some(p => /repeated/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, web_accessible_resources: [{ resources: ['*'], matches: ['<all_urls>'] }] }).some(p => /web_accessible_resources/.test(p)), 'web accessible resources rejected');
assert.ok(manifestPolicyProblems({ ...validManifest, externally_connectable: { matches: ['*://*/*'] } }).some(p => /externally_connectable/.test(p)), 'external connections rejected');
assert.ok(manifestPolicyProblems({ ...validManifest, devtools_page: 'apps/extension/popup.html' }).some(p => /devtools_page/.test(p)), 'devtools page rejected');
assert.ok(manifestPolicyProblems({ ...validManifest, chrome_url_overrides: { newtab: 'index.html' } }).some(p => /chrome_url_overrides/.test(p)), 'URL overrides rejected');
assert.ok(manifestPolicyProblems({ ...validManifest, side_panel: { default_path: 'apps/extension/popup.html' } }).some(p => /side_panel/.test(p)), 'side panel rejected');
for (const csp of [
  { extension_pages: "default-src *; script-src * 'unsafe-eval'" },
  { extension_pages: "default-src 'self'; script-src 'self' https://evil.example; object-src 'self'" },
  { extension_pages: "default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'self'" },
  { extension_pages: "default-src 'self'; script-src 'self'" },
  { extension_pages: "default-src 'self'; script-src 'self'; object-src 'self'", sandbox: "allow-scripts" },
]) {
  assert.ok(manifestPolicyProblems({ ...validManifest, content_security_policy: csp }).length > 0, 'unsafe CSP rejected: ' + JSON.stringify(csp));
}
assert.ok(manifestPolicyProblems({ ...validManifest, content_security_policy: undefined }).some(problem => /content_security_policy/.test(problem)), 'missing CSP is rejected');
for (const [key, value, pattern] of [
  ['sandbox', { pages: ['apps/extension/popup.html'] }, /sandbox|manifest key/],
  ['omnibox', { keyword: 'thread' }, /omnibox|manifest key/],
  ['commands', { open: { suggested_key: { default: 'Ctrl+Shift+Y' } } }, /commands|manifest key/],
  ['update_url', 'https://updates.example/manifest.json', /manifest key/],
  ['background', { scripts: ['apps/extension/background.js'] }, /background\.scripts/],
  ['background', { service_worker: 'apps/extension/background.js', type: 'classic' }, /background\.type/],
  ['action', { default_popup: 'apps/extension/popup.html', default_icon: { 16: 'apps/extension/icons/icon16.png' }, extra: true }, /action\.extra/],
  ['options_ui', { page: 'apps/web/projects.html', extra: true }, /options_ui\.extra/],
  ['icons', { 16: 'apps/extension/icons/icon16.png', wide: 'apps/extension/icons/icon16.png' }, /icons\.wide/],
]) {
  assert.ok(manifestPolicyProblems({ ...validManifest, [key]: value }).some(problem => pattern.test(problem)), `${key} policy gap is rejected`);
}
assert.deepEqual(manifestPolicyProblems({ ...validManifest, web_accessible_resources: [], externally_connectable: {} }), []);
assert.ok(manifestPolicyProblems({ ...validManifest, chrome_url_overrides: {} }).some(problem => /chrome_url_overrides/.test(problem)), 'URL overrides rejected even when empty');
assert.ok(manifestPolicyProblems({ ...validManifest, name: '' }).some(problem => /name/.test(problem)), 'manifest name is required');
assert.ok(manifestPolicyProblems({ ...validManifest, version: '' }).some(problem => /version/.test(problem)), 'manifest version is required');
assert.ok(manifestPolicyProblems({ ...validManifest, background: undefined }).some(problem => /background/.test(problem)), 'manifest background worker is required');
assert.ok(manifestPolicyProblems({ ...validManifest, background: { type: 'module' } }).some(problem => /background\.service_worker/.test(problem)), 'background.service_worker is required');
assert.ok(manifestPolicyProblems({ ...validManifest, minimum_chrome_version: undefined }).some(problem => /minimum_chrome_version/.test(problem)), 'minimum_chrome_version is required');
assert.ok(manifestPolicyProblems({ ...validManifest, minimum_chrome_version: '1' }).some(problem => /109 or newer/.test(problem)), 'minimum_chrome_version enforces the documented Chrome 109 floor');
assert.ok(manifestPolicyProblems({ ...validManifest, minimum_chrome_version: 'abc' }).some(problem => /numeric version/.test(problem)), 'minimum_chrome_version must be numeric');

// Symlinks in runtime folders must fail both check and package validation.
const fixture = await mkdtemp(join(tmpdir(), 'thread-tooling-'));
try {
  for (const name of ['apps', 'packages', 'models', 'scripts']) {
    await cp(join(root, name), join(fixture, name), { recursive: true });
  }
  for (const name of ['index.html', 'manifest.json', 'LICENSE', 'package.json', 'README.md']) {
    await cp(join(root, name), join(fixture, name));
  }
  if (process.platform === 'win32') {
    await symlink(join(fixture, 'packages'), join(fixture, 'apps', 'r5-symlink-test'), 'junction');
  } else {
    await symlink(join(fixture, 'README.md'), join(fixture, 'apps', 'r5-symlink-test.txt'));
  }
  assert.throws(() => execFileSync(process.execPath, ['scripts/check.mjs'], { cwd: fixture, stdio: 'pipe' }), error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /SYMLINK/.test(output);
  }, 'check must reject symlinks in runtime folders');
  assert.throws(() => execFileSync(process.execPath, ['scripts/package-extension.mjs'], {
    cwd: fixture, stdio: 'pipe', env: { ...process.env, THREAD_PACKAGE_OUT: 'dist/thread-extension' },
  }), error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /Symbolic link/.test(output);
  }, 'package must reject symlinks in runtime folders');
} finally {
  await rm(fixture, { recursive: true, force: true });
}

// Browser-invalid imports, missing/remote assets, standalone syntax errors,
// and symlinked parent folders must all fail the gates.
const gateFixture = await mkdtemp(join(tmpdir(), 'thread-gates-'));
try {
  for (const name of ['apps', 'packages', 'models', 'scripts']) {
    await cp(join(root, name), join(gateFixture, name), { recursive: true });
  }
  for (const name of ['index.html', 'manifest.json', 'LICENSE', 'package.json', 'README.md']) {
    await cp(join(root, name), join(gateFixture, name));
  }
  const packageGate = () => execFileSync(process.execPath, ['scripts/package-extension.mjs'], {
    cwd: gateFixture, encoding: 'utf8', env: { ...process.env, THREAD_PACKAGE_OUT: 'dist/thread-extension' },
  });
  const checkGate = () => execFileSync(process.execPath, ['scripts/check.mjs'], { cwd: gateFixture, encoding: 'utf8' });
  const outputOf = error => String(error.stderr || '') + String(error.stdout || '');
  assert.match(checkGate(), /check passed:/, 'check accepts the clean runtime tree');
  assert.match(packageGate(), /Packaged extension:/, 'standalone package accepts the clean runtime tree');
  const originalManifest = await readFile(join(gateFixture, 'manifest.json'), 'utf8');
  const duplicateCspManifest = JSON.parse(originalManifest);
  duplicateCspManifest.content_security_policy.extension_pages = "default-src *; default-src 'self'; script-src 'self'; object-src 'self'";
  await writeFile(join(gateFixture, 'manifest.json'), JSON.stringify(duplicateCspManifest, null, 2));
  assert.throws(checkGate, error => error.status !== 0 && /repeats directive/.test(outputOf(error)), 'check rejects a duplicate weak CSP directive');
  assert.throws(packageGate, error => error.status !== 0 && /repeats directive/.test(outputOf(error)), 'package rejects a duplicate weak CSP directive');
  await writeFile(join(gateFixture, 'manifest.json'), originalManifest);
  await writeFile(join(gateFixture, 'apps', 'r7-unquoted.html'), '<!doctype html><img src=missing-unquoted.png><script src=https://cdn.example/remote.js></script><!-- <img src="commented-missing.png"> -->\n');
  assert.throws(checkGate, error => {
    const output = outputOf(error);
    return error.status !== 0 && /missing local asset missing-unquoted\.png/.test(output) && /remote asset is not allowed: https:\/\/cdn\.example\/remote\.js/.test(output);
  }, 'check scans unquoted assets and skips commented ones');
  await writeFile(join(gateFixture, 'apps', 'r7-unquoted.html'), '<!doctype html><img src=./day/day.css><!-- <img src="commented-missing.png"> --><script>const x = \'<img src="script-missing.png">\';</script>\n');
  assert.match(checkGate(), /check passed:/, 'comments and script text do not trigger asset failures');
  await unlink(join(gateFixture, 'apps', 'r7-unquoted.html'));
  await writeFile(join(gateFixture, 'apps', 'r8-assets.html'), '<!doctype html><!--><object data="missing-object.png"></object><video poster="https://cdn.example/poster.jpg"></video><link rel="canonical" href="https://example.org/page"><area href="https://example.org/area"><svg><image xlink:href="https://cdn.example/svg.png"></image><use xlink:href="missing-use.svg#icon"></use></svg>\n');
  assert.throws(checkGate, error => {
    const output = outputOf(error);
    return error.status !== 0 && /missing local asset missing-object\.png/.test(output) && /remote asset is not allowed: https:\/\/cdn\.example\/poster\.jpg/.test(output) && /remote asset is not allowed: https:\/\/cdn\.example\/svg\.png/.test(output) && /missing local asset missing-use\.svg/.test(output) && !/example\.org/.test(output);
  }, 'check scans abrupt-comment assets, object data, video poster, and SVG xlink references while ignoring canonical and area links');
  await unlink(join(gateFixture, 'apps', 'r8-assets.html'));
  await writeFile(join(gateFixture, 'apps', 'r8-url.mjs'), "export const asset = new URL('./missing-meta.png', (import.meta)['url']);\n");
  assert.throws(checkGate, error => error.status !== 0 && /cannot resolve \.\/missing-meta\.png/.test(outputOf(error)), 'check resolves bracket-form import.meta URL assets');
  assert.throws(packageGate, error => error.status !== 0 && /Unresolved relative import in package: apps\/r8-url\.mjs -> \.\/missing-meta\.png/.test(outputOf(error)), 'package resolves bracket-form import.meta URL assets');
  await unlink(join(gateFixture, 'apps', 'r8-url.mjs'));
  await writeFile(join(gateFixture, 'apps', 'r8-optional-url.mjs'), "export const asset = new URL('./missing-optional.png', (import.meta)?.['url']);\n");
  assert.throws(checkGate, error => error.status !== 0 && /cannot resolve \.\/missing-optional\.png/.test(outputOf(error)), 'check resolves optional computed import.meta URL assets');
  assert.throws(packageGate, error => error.status !== 0 && /Unresolved relative import in package: apps\/r8-optional-url\.mjs -> \.\/missing-optional\.png/.test(outputOf(error)), 'package resolves optional computed import.meta URL assets');
  await unlink(join(gateFixture, 'apps', 'r8-optional-url.mjs'));
  await writeFile(join(gateFixture, 'apps', 'r8-href-url.mjs'), "export const asset = new URL('./missing-href.png', import.meta.url.href);\n");
  assert.throws(checkGate, error => error.status !== 0 && /cannot resolve \.\/missing-href\.png/.test(outputOf(error)), 'check resolves href-chain import.meta URL assets');
  assert.throws(packageGate, error => error.status !== 0 && /Unresolved relative import in package: apps\/r8-href-url\.mjs -> \.\/missing-href\.png/.test(outputOf(error)), 'package resolves href-chain import.meta URL assets');
  await unlink(join(gateFixture, 'apps', 'r8-href-url.mjs'));
  await writeFile(join(gateFixture, 'apps', 'r8-string-url.mjs'), "export const note = new URL('https://example.org/page', 'import.meta.url');\n");
  assert.match(checkGate(), /check passed:/, 'a string containing import.meta.url is not treated as a module asset base');
  await unlink(join(gateFixture, 'apps', 'r8-string-url.mjs'));
  const outside = await mkdtemp(join(tmpdir(), 'thread-outside-'));
  try {
    await writeFile(join(outside, 'target.mjs'), 'export const value = 1;\n');
    await writeFile(join(outside, 'outside.png'), 'not-a-real-png');
    const toFile = (name) => {
      let rel = relative(join(gateFixture, 'apps'), join(outside, name)).split(sep).join('/');
      if (!rel.startsWith('.')) rel = './' + rel;
      return rel;
    };
    await writeFile(join(gateFixture, 'apps', 'r7-escape.mjs'), `import '${toFile('target.mjs')}';\n`);
    assert.throws(checkGate, error => error.status !== 0 && /escapes repository/.test(outputOf(error)), 'check rejects a relative import escaping the repository');
    await unlink(join(gateFixture, 'apps', 'r7-escape.mjs'));
    await writeFile(join(gateFixture, 'apps', 'r7-escape.html'), `<!doctype html><img src="${toFile('outside.png')}">\n`);
    assert.throws(checkGate, error => error.status !== 0 && /escapes repository/.test(outputOf(error)), 'check rejects an asset escaping the repository');
    await unlink(join(gateFixture, 'apps', 'r7-escape.html'));
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
  await writeFile(join(gateFixture, 'apps', 'r6-bad-import.mjs'), "import './missing-dir/';\n");
  await writeFile(join(gateFixture, 'apps', 'r6-bad-assets.html'), '<!doctype html><img srcset="missing-one.png 1x"><div style="background:url(missing-bg.png)"></div>\n');
  assert.throws(() => execFileSync(process.execPath, ['scripts/check.mjs'], { cwd: gateFixture, stdio: 'pipe' }), error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /invalid relative import/.test(output) && /missing local asset/.test(output);
  }, 'check must reject directory imports and srcset/style assets that are missing');
  assert.throws(packageGate, error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /Invalid relative import|Missing local asset|Unresolved relative import/.test(output);
  }, 'package must reject bad runtime imports and assets');
  await unlink(join(gateFixture, 'apps', 'r6-bad-import.mjs'));
  await unlink(join(gateFixture, 'apps', 'r6-bad-assets.html'));
  await writeFile(join(gateFixture, 'apps', 'r6-bad.css'), 'body{background:url(//cdn.example/x.png)}\n');
  assert.throws(() => execFileSync(process.execPath, ['scripts/check.mjs'], { cwd: gateFixture, stdio: 'pipe' }), error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /remote asset is not allowed/.test(output);
  }, 'check must reject remote CSS assets');
  assert.throws(packageGate, error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /Remote asset is not allowed/.test(output);
  }, 'package must reject remote CSS assets');
  await unlink(join(gateFixture, 'apps', 'r6-bad.css'));
  await writeFile(join(gateFixture, 'apps', 'r6-bad-syntax.js'), 'export const = ;\n');
  assert.throws(packageGate, error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /Syntax error in runtime module/.test(output);
  }, 'standalone package must reject syntax errors');
  await unlink(join(gateFixture, 'apps', 'r6-bad-syntax.js'));
  await rename(join(gateFixture, 'models'), join(gateFixture, 'models-real'));
  await symlink(join(gateFixture, 'models-real'), join(gateFixture, 'models'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(packageGate, error => {
    const output = String(error.stderr || '') + String(error.stdout || '');
    return error.status !== 0 && /Symbolic link is not allowed in runtime tree: models/.test(output);
  }, 'package must reject a symlinked models parent');
} finally {
  await rm(gateFixture, { recursive: true, force: true });
}

// Packaging and release must never delete or write through symlinked output
// ancestors, including dist and a nested THREAD_PACKAGE_OUT path.
const outputFixture = await mkdtemp(join(tmpdir(), 'thread-output-'));
const outsideOutput = await mkdtemp(join(tmpdir(), 'thread-output-outside-'));
try {
  for (const name of ['apps', 'packages', 'models', 'scripts']) {
    await cp(join(root, name), join(outputFixture, name), { recursive: true });
  }
  for (const name of ['index.html', 'manifest.json', 'LICENSE', 'package.json', 'README.md']) {
    await cp(join(root, name), join(outputFixture, name));
  }
  await mkdir(join(outsideOutput, 'thread-extension'));
  await writeFile(join(outsideOutput, 'thread-extension', 'keep.txt'), 'outside sentinel');
  const directoryLink = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(outsideOutput, join(outputFixture, 'dist'), directoryLink);
  assert.ok(outputPathProblems(outputFixture, join(outputFixture, 'dist', 'thread-extension')).some(problem => /symbolic links/.test(problem)), 'output path helper detects a symlinked dist ancestor');
  assert.throws(() => execFileSync(process.execPath, ['scripts/package-extension.mjs'], {
    cwd: outputFixture, stdio: 'pipe', env: { ...process.env, THREAD_PACKAGE_OUT: 'dist/thread-extension' },
  }), error => error.status !== 0 && /Unsafe output path: output path must not contain symbolic links: dist/.test(String(error.stderr || '') + String(error.stdout || '')),
  'package must reject a symlinked dist ancestor');
  assert.equal(await readFile(join(outsideOutput, 'thread-extension', 'keep.txt'), 'utf8'), 'outside sentinel', 'outside sentinel survives rejected packaging');
  await assert.rejects(readFile(join(outsideOutput, 'thread-extension', 'manifest.json')), /ENOENT/, 'package did not write into the symlinked output');

  await unlink(join(outputFixture, 'dist'));
  await mkdir(join(outputFixture, 'dist'));
  await mkdir(join(outsideOutput, 'nested-target'));
  await writeFile(join(outsideOutput, 'nested-target', 'keep.txt'), 'nested sentinel');
  await symlink(join(outsideOutput, 'nested-target'), join(outputFixture, 'dist', 'nested'), directoryLink);
  assert.ok(outputPathProblems(outputFixture, join(outputFixture, 'dist', 'nested', 'out')).some(problem => /symbolic links: dist\/nested|symbolic links: dist\\nested/.test(problem)), 'output path helper detects a nested symlinked output ancestor');
  assert.throws(() => execFileSync(process.execPath, ['scripts/package-extension.mjs'], {
    cwd: outputFixture, stdio: 'pipe', env: { ...process.env, THREAD_PACKAGE_OUT: 'dist/nested/out' },
  }), error => error.status !== 0 && /Unsafe output path/.test(String(error.stderr || '') + String(error.stdout || '')),
  'package must reject a nested symlinked output ancestor');
  assert.equal(await readFile(join(outsideOutput, 'nested-target', 'keep.txt'), 'utf8'), 'nested sentinel', 'nested outside sentinel survives rejected packaging');
  await assert.rejects(readFile(join(outsideOutput, 'nested-target', 'out', 'manifest.json')), /ENOENT/, 'nested package output was not written outside the repository');
} finally {
  await rm(outputFixture, { recursive: true, force: true });
  await rm(outsideOutput, { recursive: true, force: true });
}

console.log('tooling regressions passed');
