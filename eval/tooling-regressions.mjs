#!/usr/bin/env node
// Focused regression checks for shared static tooling.
import assert from 'node:assert/strict';
import { moduleImports, relativeImports, disallowedRuntimeImports, manifestPolicyProblems } from '../scripts/checks-lib.mjs';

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
  moduleImports("import fs from 'node:fs'; import pkg from 'browser-pkg'; import './local.mjs';"),
  ['node:fs', 'browser-pkg', './local.mjs'],
);
assert.deepEqual(
  disallowedRuntimeImports("import './ok.mjs'; import fs from 'node:fs'; import pkg from 'browser-pkg';"),
  ['node:fs', 'browser-pkg'],
  'runtime modules reject node builtins and bare packages',
);
assert.deepEqual(disallowedRuntimeImports("export { x } from './ok.mjs'; import('./also-ok.mjs');"), []);

const validManifest = {
  permissions: ['storage', 'tabs', 'alarms'],
  optional_permissions: ['history'],
};
assert.deepEqual(manifestPolicyProblems(validManifest), []);
assert.ok(manifestPolicyProblems({ ...validManifest, host_permissions: ['<all_urls>'] }).some(p => /host_permissions/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, content_scripts: [{ matches: ['<all_urls>'] }] }).some(p => /content_scripts/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, optional_permissions: ['history', 'bookmarks'] }).some(p => /optional permission/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, permissions: ['storage', 'tabs', 'alarms', 'cookies'] }).some(p => /permission is not allowed/.test(p)));
assert.ok(manifestPolicyProblems({ ...validManifest, permissions: ['storage', 'tabs', 'alarms', 'storage'] }).some(p => /repeated/.test(p)));

console.log('tooling regressions passed');
