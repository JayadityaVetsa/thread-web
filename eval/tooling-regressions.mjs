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
