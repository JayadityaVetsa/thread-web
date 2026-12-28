#!/usr/bin/env node
// Focused regression checks for shared static tooling.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleImports, relativeImports, disallowedRuntimeImports, manifestPolicyProblems } from '../scripts/checks-lib.mjs';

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
assert.deepEqual(disallowedRuntimeImports("const p = './x.mjs'; import('./ok.mjs');"), []);

const validManifest = {
  permissions: ['storage', 'tabs', 'alarms'],
  optional_permissions: ['history'],
  content_security_policy: {
    extension_pages: "default-src 'self'; script-src 'self'; object-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
  },
};
assert.deepEqual(manifestPolicyProblems(validManifest), []);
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
assert.deepEqual(manifestPolicyProblems({ ...validManifest, web_accessible_resources: [], externally_connectable: {}, chrome_url_overrides: {} }), []);

// Symlinks in runtime folders must fail both check and package validation.
const fixture = await mkdtemp(join(tmpdir(), 'thread-tooling-'));
try {
  for (const name of ['apps', 'packages', 'models', 'scripts']) {
    await cp(join(root, name), join(fixture, name), { recursive: true });
  }
  for (const name of ['index.html', 'manifest.json', 'LICENSE', 'package.json', 'README.md']) {
    await cp(join(root, name), join(fixture, name));
  }
  await symlink(join(fixture, 'README.md'), join(fixture, 'apps', 'r5-symlink-test.txt'));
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

console.log('tooling regressions passed');
