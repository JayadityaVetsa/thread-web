# Thread Round 8 Reliability, Tooling, Architecture and Test Audit

Date: 2026-12-29

Scope: HEAD `494df61` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `scripts/*`, `eval/*`, `package.json`, `.github/workflows/ci.yml`, `manifest.json`, `README.md`, `eval/README.md`, root notes and result files, packaging and manifest policy, the preview server, scoring and harness correctness, and cross-module test coverage. I inspected the current files directly and ran isolated probes in temporary directories under `/tmp`; I did not rely on earlier audit reports as proof. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, `eval/release.mjs`, repository-tree `package-extension.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs` as a script, or `eval/perf.mjs`.

Only `audit/round8-reliability.md` was written. The repository worktree was clean before and after the audit.

## Commands and probes run

| Check or probe | Observed result |
| --- | --- |
| `git rev-parse --short HEAD`, `git status --short` | `494df61`; worktree clean. |
| `node scripts/check.mjs` | Exit 0. `check passed: 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| `node eval/tooling-regressions.mjs` | Exit 0; `tooling regressions passed`. The stderr fixture messages are expected negative-test output. |
| Temp runtime fixture package build | Exit 0. `Packaged extension: dist/thread-extension`; 46 files (8.18 MB), 7 manifest assets, 29,528 model tokens, 47 local imports, 11 HTML assets, LICENSE included. |
| Packaged `.js` syntax checks, no `package.json` in output | `node --check` exited 0 for `background.js`, `popup.js`, `welcome.js`, `store.mjs`, and `projects.mjs` on Node v24.22.1. A bad ESM `.js` fixture with `export const = ;` was rejected by both direct `node --check` and `package-extension.mjs`. |
| Temp fixture with `dist` symlinked outside the repository | `package-extension.mjs` exited 0, deleted `outside/thread-extension/keep.txt`, and wrote `outside/thread-extension/manifest.json`. `scripts/check.mjs` exited 1 on the same fixture (symlinked `dist`). See finding 1. |
| HTML scanner comment probes | `htmlAssets('<!--><img src="missing.png">')` returned `[]`; `htmlAssets('<!-- hide --!><img src="missing.png">')` returned `[]`; `htmlAssets('<!-- hide --><img src="./ok.png">')` returned `['./ok.png']`. See finding 2. |
| HTML scanner attribute probes | `<object data="https://evil.example/x">` and `<video poster="https://evil.example/p.jpg">` returned `[]`; `<link rel="canonical" href="https://example.org/page">` and `<area href="https://example.org/page">` returned the remote URL as an asset. See finding 6. |
| URL asset scanner probes | `moduleImports("new URL('./missing.png', import.meta.url);")` returned `['./missing.png']`; `import.meta?.url`, `(import.meta).url`, and `import.meta['url']` returns `[]`; `new URL('./missing.png', 'import.meta.url')` returned `['./missing.png']`. See finding 5. |
| Held-out time probe | `heldoutEvent({ title:'X', url:'https://example.org/x', timeOffset: 0 }, 5, events, clock, new Set())` picked the event 5 minutes later instead of the event at offset 0. See finding 4. |
| Fixture consistency scan | 121 development and 25 held-out scenarios; unique names; no duplicate URLs or URL/time pairs; every held-out detour title exists in its rows. Only `sqlite-debugging` has a row-label count (1) different from `expectedGroupCount` (3), already documented. `timeOffset: 0` appears only at index 0 in every fixture. |
| Scorer wrong-count-only probe | Two clean groups against `expectedGroupCount: 3` returned `pass: true`, `groupCountOk: false`, `strictPass: false`; scorer behavior is correct, but no adversarial assertion isolates this case. |
| Manifest policy probes | `manifestPolicyProblems()` returned `[]` for empty `name`/`version`, missing `background.service_worker`, missing `minimum_chrome_version`, and `minimum_chrome_version: "1"`. See finding 7. |
| Documentation link and claim scan | 46 local Markdown links in `README.md` and 5 in `audit/round7-fixes.md`, 0 missing. README's 16 regression commands matches `package.json`. `package.json` engines is `>=20`; README says Node.js 20 or newer; CI uses `node-version: '20'`. |
| Root result JSON files | `eval/current-result.json` and `eval/pre-sprint-result.json` still contain 104-scenario results (`failed` 5 and 6), stale compared with the 121-scenario runner. |

## Findings

### 1. [Medium] Symlinked output ancestors let packaging and release delete and write outside the repository

`scripts/package-extension.mjs:12-14` builds `distRoot` and `out` with lexical `resolve()` calls. `:77-80` checks only lexical containment and then runs `mkdir(distRoot)`, `rm(out, { recursive: true, force: true })`, and `mkdir(out)` without resolving real paths or rejecting symlinks in the output path. `eval/release.mjs:87-89` passes a path under the same `dist/` directory to the packager and `:146-148` removes that path in `finally`.

**Evidence**

A copied temp fixture had `dist` symlinked to an outside temp directory containing `thread-extension/keep.txt`:

```text
(cd "$FIX2" && node scripts/package-extension.mjs)
Packaged extension: dist/thread-extension
Files: 46 (8.18 MB). ...
symlink_pkg_exit=0
outside keep exists? no
outside thread-extension manifest exists? yes
```

The pre-existing `keep.txt` outside the repository was deleted and the package was written outside the repository. On the same fixture, `scripts/check.mjs` exited 1 because `walk()` checks top-level symlinks before skipping `dist`. Standalone `npm run package:extension` and `npm run test:release` do not run that check first.

**Impact:** A local `dist` symlink, or a symlinked subdirectory under `dist` used with `THREAD_PACKAGE_OUT`, can make packaging or release checks delete and overwrite files outside the repository. The default workflow usually runs `npm run check` first, but the standalone commands are documented as independent entry points.

**Recommendation:** Before creating or removing the output directory, reject symbolic links in every existing ancestor from the repository root to `out` and verify real paths stay under the repository. Apply the same guard to the release output path and add a temp-fixture regression for a symlinked `dist` and a symlinked output subdirectory.

### 2. [Medium-Low] HTML asset scanning misparses short and bang-closed comments and can hide following assets

`scripts/checks-lib.mjs:607-611` treats a comment as closed only at the first `-->`, and consumes the rest of the document when no `-->` exists. HTML parsers close comments at `<!-->` and `<!--->` (abrupt closing of an empty comment) and at `--!>` (the comment end bang state). The WHATWG parsing specification documents both behaviors.

**Evidence**

```text
abrupt empty comment: htmlAssets('<!--><img src="missing.png">') => []
bang close comment:   htmlAssets('<!-- hide --!><img src="missing.png">') => []
normal comment:       htmlAssets('<!-- hide --><img src="./ok.png">') => ["./ok.png"]
missing close:        htmlAssets('<!-- hide <img src="missing.png">') => []
```

Browsers treat `<!-->` as an empty comment and then load the following `<img>`. The scanner instead treats the rest of the file as comment and returns no assets. `check.mjs`, `package-extension.mjs`, and `eval/release.mjs` all share this helper.

**Impact:** A runtime HTML page using a short- or bang-closed comment can hide a missing or remote asset from all three gates while a browser still loads it. Current repository HTML has no such comments, so there is no current gate failure.

**Recommendation:** Handle `<!-->`, `<!--->`, and `--!>` as comment terminators (or replace the hand-written tag scanner with a small quote-aware HTML tokenizer), and add helper and temp-fixture regressions for all three forms.

### 3. [Low-Medium] Packaged `.js` syntax checks depend on Node syntax detection absent in part of the documented Node range

The package has no `package.json` (`allowedTop` in `scripts/package-extension.mjs` excludes it), but `:168-177` syntax-checks every packaged `.js` file with `node --check`. `apps/extension/background.js`, `popup.js`, and `welcome.js` are `.js` files that contain ESM `import` statements. Node syntax detection for ambiguous `.js` files is enabled by default only from Node 20.19.0 and 22.7.0 (it was a flag before that and was not backported to Node 21). `package.json` declares `engines.node >=20`, and `README.md:14` says "Requires Node.js 20 or newer", which includes Node 20.0-20.18 and 22.0-22.6.

**Evidence**

- Temp package build output top-level items: `LICENSE, apps, index.html, manifest.json, models, packages` — no `package.json`.
- `apps/extension/background.js:3`, `apps/extension/popup.js:2`, and `apps/extension/welcome.js:2` contain `import` syntax.
- `scripts/package-extension.mjs:171` runs `node --check` on copied `out/apps/extension/*.js`.
- On Node v24.22.1 the check passes because syntax detection is on. Node 20 is not installed locally, so this was not run on Node 20. Node documentation and release notes say Node 20.18.x and earlier treat a `.js` file with no `type: module` package as CommonJS and stop with `SyntaxError: Cannot use import statement outside a module`; GitHub Actions `node-version: '20'` currently installs the latest 20.x (20.20.x), which has detection.

**Impact:** On Node 20.0-20.18, Node 21.x, or Node 22.0-22.6, valid runtime `.js` modules can make `npm run package:extension` and `npm run test:release` fail with a syntax error even though the repository itself uses `"type": "module"`. Current CI and Node 24 are not affected.

**Recommendation:** Check ESM `.js` files in an explicit module context (for example pass them to `node --input-type=module --check` via stdin, or copy each to a temporary `.mjs` before checking). Alternatively, raise the documented minimum Node version to `>=20.19` and align `engines` and CI. Add a regression that checks a packaged ESM `.js` fixture without relying on a nearby `package.json`.

### 4. [Low] Benchmark runners treat an explicit `timeOffset: 0` as missing when row index is not zero

`eval/runner.mjs:188`, `eval/runner-heldout.mjs:22`, and `eval/runner-heldout.mjs:46` compute times with `r.timeOffset || i * 60000`. Zero is falsy, so a row that explicitly sets `timeOffset: 0` at index 5 is timed at +5 minutes instead of the clock base.

**Evidence**

```text
heldoutEvent explicit timeOffset 0 at index 5 picked: b
expected a (time offset 0), got time diff 5min
```

The scenario helpers in `eval/scenarios.mjs:2` and `eval/heldout.mjs:3` default every row to `timeOffset: 0`, so the fixtures only avoid this bug because every offset-0 row is the first row (index 0), where both formulas give 0. The fixture scan found 121 development rows and 25 held-out rows with offset 0, all at index 0.

**Impact:** Latent harness bug only. A future scenario with an explicit `timeOffset: 0` on a non-first row gets silently shifted, which can change URL/time matching and quality metrics. Current baselines are unaffected.

**Recommendation:** Use nullish coalescing (`row.timeOffset ?? index * 60000`) in both runners and export/share a helper so a regression can assert explicit zero. Add a tooling-regression case.

### 5. [Low] URL asset scanner has false negatives for common `import.meta` forms and a false positive for a string base

`scripts/checks-lib.mjs:310-313` recognizes `new URL('...', import.meta.url)` by slicing six tokens and joining token values, then checking `tail.includes('import.meta.url')`.

**Evidence**

```text
new URL('./missing.png', import.meta.url)  => ["./missing.png"]
new URL('./missing.png', import.meta?.url)  => []
new URL('./missing.png', (import.meta).url) => []
new URL('./missing.png', import.meta['url']) => []
new URL('./missing.png', 'import.meta.url') => ["./missing.png"]
```

- `import.meta?.url`, `(import.meta).url`, and `import.meta['url']` are valid equivalent ways to reference the module URL. A concrete `new URL('./missing.png', ...)` asset referenced this way is not found by `check`, package, or release.
- If the second argument is a string literal whose text contains `import.meta.url`, the scanner treats the first argument as a package asset and can fail the gates for a path the browser does not resolve against the module.

**Impact:** Low gate accuracy gap in future runtime code. Current runtime does not use these forms, and no asset is currently missed. This is a heuristic scanner limitation, not a runtime privacy issue.

**Recommendation:** Match the parsed token shape for `import.meta.url` (member/optional-chain/bracket forms and parentheses) rather than substring-matching joined values, and distinguish string values from member expressions. Add regression cases for the forms above.

### 6. [Low] HTML scanner covers only a subset of loaded and navigation attributes

`scripts/checks-lib.mjs:662-669` scans only `src`, non-anchor `href`, `srcset`, and `style` attributes. Only tag `a` is treated as navigation.

**Evidence**

```text
<object data="https://evil.example/x"></object>  => []
<video poster="https://evil.example/p.jpg">       => []
<link rel="canonical" href="https://example.org/page"> => ["https://example.org/page"]
<area href="https://example.org/page">            => ["https://example.org/page"]
<img src="https://example.org/x.png">             => ["https://example.org/x.png"]
```

- Remote `object data` and `video poster` references are not checked, so a future page could bypass the remote-asset gate with those attributes.
- `<link rel="canonical" href="https://...">` and `<area href="https://...">` are navigation or metadata, not loaded assets; treating them as assets can cause false failures on ordinary HTML.

**Impact:** Low. Current runtime HTML has no `object`, `video`, `canonical`, or `area` tags, so no current failure. The offline CSP in the preview server and manifest limits some runtime impact, but the gate claim is broader than the scanner.

**Recommendation:** Either narrow the documented scanner coverage explicitly or support `object[data]`, `video[poster]`, `source[src]`, `embed[src]`, and treat navigation/metadata tags (`a`, `area`, and canonical/alternate `link` relations) consistently. Add helper regression cases for both directions.

### 7. [Low] Manifest policy helper is partial when used by the standalone packager

`manifestPolicyProblems()` (`scripts/checks-lib.mjs:428-...)` checks keys, permissions, CSP, and known nested keys, but does not require a non-empty `name` or `version`, a `background.service_worker`, or a valid `minimum_chrome_version`. `scripts/check.mjs:53-54` adds name/version checks and reference checks; `scripts/package-extension.mjs:104-111` only checks `manifest_version`, `manifestPolicyProblems`, version equality with `package.json`, and referenced files.

**Evidence**

```text
manifestPolicyProblems({ permissions: ['storage','tabs','alarms'], optional_permissions: ['history'], content_security_policy: { extension_pages: "default-src 'self'; script-src 'self'; object-src 'self'" } }) => []
empty name/version => []
background: { type: 'module' } => []
minimum_chrome_version: '1' => []
```

A standalone package build with an empty `name` and valid version/refs would pass the manifest checks; `check.mjs` would catch the empty name, and `npm test` runs check first. No gate enforces that `minimum_chrome_version` matches the README's "Chrome 109 or newer" claim.

**Impact:** Low manifest-contract gap, mostly when `npm run package:extension` is used alone or when the manifest lower-bound claim is edited. Chrome would reject an empty `name`; a wrong `minimum_chrome_version` would not be caught.

**Recommendation:** Add required-field checks (`name`, `version`, `background.service_worker` presence) and numeric `minimum_chrome_version` validation in the shared manifest policy, and compare the minimum version against the documented minimum or keep manifest refs validation required in package.

## Verified clean areas

- `scripts/check.mjs` passes the current tree: 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model files valid.
- Current import scanner handles the tested comments, strings, templates, regex literals, `for await`, control blocks, compact imports, re-exports, parenthesized and template dynamic imports, computed imports, ASI blocks after dynamic imports, and object/class methods named `import()`. Runtime imports reject node builtins, bare packages, remote URLs, invalid relative forms, and computed dynamic imports.
- Current HTML/CSS scanners handle quoted and unquoted `src`/`href`/`srcset`, inline styles, style blocks, CSS `url()`, `@import`, CSS comments, data URLs in `srcset`, anchor navigation links, and remote asset rejection for the tested forms.
- CSP policy parsing rejects duplicate directives, duplicate tokens, empty directives, invalid names, missing required directives, unsafe sources, and missing CSP. Current `manifest.json` passes with only `storage`, `tabs`, `alarms`, optional `history`, no host permissions, no content scripts, and strict `extension_pages`.
- Runtime symlink checks work for source trees, models, packaging inputs, and symlinked `models` parents. Tooling regressions exercise these paths and pass.
- Preview server checks are solid: loopback and configured Host policy, malformed bracketed IPv6 rejection, method policy, null bytes, traversal, symlink file and root containment, `PORT=0`, and HTML security headers all have passing tests. Reading `serve.mjs` shows `trustedReal()` rejects symlinked public roots/index files outside the repository and request paths resolve real paths before serving.
- Scorer behavior is sound: `groupingInvariantProblems` allows valid failed backup rows outside groups while rejecting duplicate ownership, dangling IDs, duplicate group IDs, and failed rows claimed by groups. `scoreScenario` marks wrong group count with `groupCountOk: false` and `strictPass: false`; adversarial regression covers missing, loose, contaminated, split-theme, false-merge, and ownership cases.
- Benchmark fixtures are structurally consistent: 121 development and 25 held-out scenarios, unique names, no duplicate URLs or URL/time pairs, held-out detours all exist, held-out group counts match labels, and only the known `sqlite-debugging` label/count conflict remains.
- README and eval README match the current gates, commands, package counts, held-out/dev baselines, and environment claims for Node 20 CI and Chrome 109. Local Markdown link scan found 0 missing links.

## Architectural and test weaknesses

- **Workspace behavior still lacks browser/DOM execution tests.** `apps/day/day.mjs` remains DOM-coupled, and many UI regressions are source-string assertions. No real Chrome service-worker, popup, welcome, Projects, IndexedDB, focus, touch, permission, or visual checks are possible in this environment.
- **`eval/keyboard.mjs` does not test keyboard behavior.** It builds a three-event day, runs `analyzeDay`, and checks one keyboard grouping/loose case; it never dispatches a keyboard, focus, dialog, or pan/zoom event. Its name overstates coverage.
- **Adversarial scored-count coverage is indirect.** `eval/adversarial.mjs:104` asserts `groupCountOk === false` only on the merged-theme case; it does not assert that a wrong expected group count alone flips `strictPass` while `pass` stays true. The scorer itself behaves correctly in the probe.
- **Scanner tests are point cases, not parser conformance.** The new comment, attribute, and `import.meta` cases above show that hand-written token/regex scanning still has untested syntax edges. Each fix should add helper regressions and temp-fixture gate tests.
- **CI uses moving action tags and no explicit timeout or concurrency.** `.github/workflows/ci.yml` uses `actions/checkout@v4` and `actions/setup-node@v4` without commit SHAs, no `timeout-minutes`, and no concurrency policy. The development benchmark remains intentionally non-blocking. This was accepted/deferred in earlier rounds but remains a supply-chain/reliability weakness.
- **Root historical notes and result JSON files are stale.** Root files such as `EVAL-AUDIT.md`, `FCC-*.md`, `V2-QUALITY-AUDIT.md`, `OVERNIGHT-STATUS.md`, `eval/current-result.json`, and `eval/pre-sprint-result.json` describe older 104/119-case evaluations and old line references. Current reports live under `audit/`.
- **No release test covers symlinked output paths.** `eval/release.mjs` tests symlinked public roots for the server, but neither tooling regressions nor release covers a symlinked `dist` or `THREAD_PACKAGE_OUT` ancestor.
- **Node-version matrix is not tested.** Local verification uses Node v24.22.1; CI runs one `node-version: '20'` entry (currently latest 20.x), so early Node 20 and Node 21/22 behavior is not exercised.

## Missed opportunities

- Add a lightweight temporary-directory check that runs `package-extension.mjs` from a fixture with a symlinked `dist` and a symlinked output subdirectory, and assert the outside sentinel is untouched.
- Add HTML comment and attribute conformance cases for `<!-->`, `<!--->`, `--!>`, `object[data]`, `video[poster]`, `area[href]`, and `link rel=canonical`.
- Add a shared explicit-module syntax checker for packaged `.js` files and a small matcher for `import.meta.url` forms instead of joined-token substring checks.
- Add a direct adversarial assertion for a wrong `expectedGroupCount` with otherwise clean groups, and a `timeOffset: 0` non-first-row regression for both runners.
- Pin GitHub Actions to commit SHAs, add `timeout-minutes` and concurrency policy, and archive or clearly mark root historical notes and old result JSON.
- Run the green gate on Node 20.19+ and the documented minimum Node version, preferably in a node-version matrix that includes at least the oldest supported release.

## Unverified limits

- No Chromium or Chrome binary is available. Real service-worker lifecycle, alarms, `chrome.storage` quota/session behavior, popup/welcome/Projects rendering, permission prompts, DOM focus/touch, and visual layout were not executed.
- Node 20, Node 21, and Node 22 were not available locally. Findings about their behavior are based on the observed package layout, current Node 24 checks, and official Node documentation; they were not executed on those runtimes.
- I did not run `npm test`, `eval/release.mjs`, repository-tree `package-extension.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs` as a main script, or `eval/perf.mjs`; the parent agent and delivery verifier own those gates and baselines.
- GitHub Actions was not run. Temp probes wrote only under `/tmp` and removed their fixtures; the repository stayed clean.
