# Thread Round 7 Reliability, Tooling, Architecture and Test Audit

Scope: HEAD `320d381` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `scripts/*`, `eval/*`, `package.json`, `.github/workflows/ci.yml`, packaging and manifest policy, the preview server, documentation, root notes/result files, and cross-module test coverage. I inspected the current files directly and used isolated probes in `/tmp`; I did not rely on earlier audit reports as proof. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, release packaging, `package-extension` on the repository tree, `perf`, or anything that writes `dist/`.

Only `audit/round7-reliability.md` was written.

## Commands and probes run

| Check or probe | Observed result |
| --- | --- |
| `node scripts/check.mjs` | Exit 0. `check passed: 55 modules, 134 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| `node eval/tooling-regressions.mjs` | Exit 0; `tooling regressions passed`. |
| Duplicate CSP directive probe | `manifestPolicyProblems()` returned `[]` for `default-src *; default-src 'self'; script-src 'self'; object-src 'self'`. |
| Unquoted HTML asset probe | `htmlAssets('<img src=missing.png><script src=remote.js></script>')` returned `[]`. |
| HTML comment probe | `htmlAssets('<!-- <img src="commented.png"> --> <img src="./ok.png">')` returned `['commented.png', './ok.png']`. |
| Object-method named `import` probe | `moduleImports('const o = { import() { return 1; } };')` returned `[]`, but `disallowedRuntimeImports(...)` returned `['<computed dynamic import>']`. |
| Failed-row scorer probe | Events with one usable row and one valid `failed: true` row produced a map accepted by `validSavedMap` and grouped by `analyzeDay` without the failed row; `scoreScenario()` returned `invariantOk: false` with `event f0 is not owned by any group`, so `pass` and `strictPass` were false. |
| Temp check fixture: relative import escaping the repository | A copied fixture with `apps/r7-escape.mjs` importing an existing file outside the fixture passed `check.mjs` with exit 0 (`33 modules, 50 local imports ...`); `package-extension.mjs` rejected it with `Unresolved relative import in package`. |
| Temp fixture: symlinked `models` root | `check.mjs` failed with `SYMLINK .../models` and `package-extension.mjs` rejected it (`Symbolic link is not allowed in runtime tree: models`); neither gate accepted the symlink. |
| Temp preview-server fixture: symlinked `models` root | `serve.mjs` served `/models/data.json` from the symlink target outside the fixture root with HTTP 200 and body `{"secret":"outside"}`. |
| Current fixture scan | No unquoted assets, duplicate CSP directives, import methods, or failed rows in current runtime/scenarios. |

## Findings

### 1. [Medium] Duplicate CSP directives can bypass the manifest privacy policy

`cspProblems()` parses policy directives into a `Map` and calls `directives.set(name, ...)` at `scripts/checks-lib.mjs:373`. A later directive with the same name silently replaces the earlier one. The required directives are checked only in the resulting map.

**Evidence**

`manifestPolicyProblems()` returned `[]` for:

```text
default-src *; default-src 'self'; script-src 'self'; object-src 'self'
```

The CSP parser in browsers uses the first occurrence of a directive and ignores later duplicates. The gate therefore accepts a policy whose effective `default-src` is `*`, while reporting the final `'self'` value.

**Impact:** A future `content_security_policy.extension_pages` edit can weaken the extension CSP and still pass `check.mjs`, `package-extension.mjs`, and `eval/release.mjs`, because all three share `manifestPolicyProblems()`. The current manifest is safe; this is a gate contract gap.

**Recommendation:** Reject duplicate directive names and empty/duplicate directive tokens before building the map. Add a helper regression and a temp-manifest fixture with a weak first directive and a safe duplicate.

### 2. [Medium-Low] HTML asset scanning misses unquoted attributes and scans comments

`htmlAssets()` uses quoted-value regexes for `src`/`href` and `srcset` (`scripts/checks-lib.mjs:567-569`) and does not strip HTML comments. It also removes opening `<a ...>` tags with a simple regex and then scans the remaining markup.

**Evidence**

- `htmlAssets('<img src=missing.png><script src=remote.js></script>')` returned `[]`. Unquoted HTML attributes are valid HTML but are not checked for missing or remote assets.
- `htmlAssets('<!-- <img src="commented.png"> --> <img src="./ok.png">')` returned `['commented.png', './ok.png']`. A commented-out example is treated as a real asset and makes the gate fail if the file is missing.

**Impact:** Check, package, and release can ship a runtime page with an unchecked unquoted asset, or reject a harmless commented asset. Current runtime HTML uses quoted attributes and has no commented assets, so there is no current failure.

**Recommendation:** Parse HTML tags and attributes with quote-aware logic, skip comments and script/style bodies where appropriate, accept unquoted attribute values, and keep anchor navigation links separate from loaded assets. Add helper and temp-fixture regressions for all three forms.

### 3. [Low-Medium] The check gate accepts relative imports that escape the repository

`scripts/check.mjs:121-126` resolves relative imports and only checks `isFile(target)`; it does not require the target to stay inside the repository root. Package and release checks do enforce an inside-package target.

**Evidence**

In a copied temp fixture, `apps/r7-escape.mjs` contained a relative import to an existing `.mjs` file outside the fixture root. `node scripts/check.mjs` exited 0 with `check passed`, while `node scripts/package-extension.mjs` failed with `Unresolved relative import in package: apps/r7-escape.mjs -> ...`.

**Impact:** The standalone check can accept a repository that depends on external files, contrary to the self-contained runtime and package policy. `npm test` still catches it later through the package gate, but `npm run check` alone is incomplete.

**Recommendation:** Use one shared relative-import resolver that enforces containment in the repository for check, package, and release. Apply the same containment rule to HTML/CSS assets. Add a temp-fixture regression expecting `check.mjs` to fail for an escaping import.

### 4. [Low-Medium] Scorer ownership invariants treat valid failed rows as unowned

`groupingInvariantProblems()` (`eval/runner.mjs:27`) requires every event in the supplied event list to be owned by a group. `analyzeDay()` groups only usable rows; failed backup rows stay in events and are intentionally outside groups.

**Evidence**

With one usable event `v0` and one valid failed event `f0` (`url: https://example.org/b`, `failed: true`, `reopenUrl: null`):

- `analyzeDay()` returned one loose group containing only `v0`.
- The resulting map passed `validSavedMap()` with `true`.
- `scoreScenario()` on the map returned `invariantOk: false`, `invariantProblems: ['event f0 is not owned by any group']`, and `pass: false`.

**Impact:** Scoring a valid map or analysis output that contains failed rows fails the ownership invariant even though the analyzer and backup contracts accept those rows. Current benchmark and held-out fixtures do not contain failed rows, so the green baseline does not show this. The core audit reported the same contract class independently.

**Recommendation:** Define ownership invariance over usable events (or allow failed rows outside groups), while still rejecting duplicate ownership, dangling IDs, and duplicate group IDs. Add an adversarial/regression case using an `analyzeDay()` map with a failed row.

### 5. [Low] The import scanner rejects a valid method named `import()`

`scanModuleImports()` treats any identifier token `import` followed by `(` as a dynamic import (`scripts/checks-lib.mjs:223-296`). It does not distinguish object-literal or class methods named `import`.

**Evidence**

- `moduleImports('const o = { import() { return 1; } };')` returned `[]`.
- `disallowedRuntimeImports('const o = { import() { return 1; } };')` returned `['<computed dynamic import>']`.

The source is valid JavaScript. A runtime module using an object or class method named `import` would fail check, package, and release with a computed-import error.

**Impact:** Low gate false positive; current runtime has no such pattern. It reinforces that the scanner is a heuristic tokenizer, not a full parser.

**Recommendation:** Distinguish method declarations (`import(...) { ... }` and class-body forms) from dynamic import calls, or document and test this limitation explicitly. Add scanner regressions for valid method names.

### 6. [Low] Preview server follows a symlinked public root

`scripts/serve.mjs:17,20` computes `publicReal` and `realIndex` with `realpath()` but never checks that those real targets stay inside the repository's real root. The request check at `:90` allows any real file under `publicReal.get(top)`.

**Evidence**

A temp fixture had `models -> models-real` and `models-real/data.json`. The preview server returned HTTP 200 for `/models/data.json` with body `{"secret":"outside"}`. The existing release symlink fixture tests a symlink file inside a normal public root, not a symlinked root directory.

**Impact:** If a local repository or preview tree has a symlinked public root or `index.html` symlink, the server can serve files outside the repository even though check and package gates reject symlinks. The current repository has no symlinked roots.

**Recommendation:** Resolve the repository root and reject public roots or `index.html` whose real paths are outside it; add a root-symlink fixture to `eval/release.mjs` or a server regression.

## Verified clean areas

- Current `manifest.json` passes the manifest policy: strict CSP with required directives, only allowed permissions, optional `history` only, no host permissions or content scripts, no sandbox/unknown keys, and all referenced assets are valid.
- Current `check.mjs` rejects a symlinked `models` root and symlinks in the source tree, and current `package-extension.mjs` rejects symlinked runtime trees, syntax errors, invalid relative imports, and missing/remote HTML/CSS assets. The temp fixture confirmed both models-root checks fail closed.
- Current HTML/CSS scanner handles quoted `src`/`href`, `srcset`, inline styles, style blocks, CSS `url()`, `@import`, CSS comments, data URLs in `srcset`, anchor navigation links, and remote asset rejection as tested by the tooling regressions.
- Current runtime modules pass import policy; computed dynamic imports, invalid `.`/`..`/trailing-slash imports, Node builtins, bare packages, and remote imports fail closed.
- Development scorer ownership checks reject duplicate ownership, dangling IDs, duplicate group IDs, and unowned usable events in the adversarial regression; the current scenarios report 0 invariant failures. Held-out matching uses a per-scenario used-event set and has a main guard.
- Preview server host parsing rejects malformed bracketed IPv6 and foreign hosts, path checks block traversal and symlink file escapes, methods and `HEAD` behave correctly, and HTML responses carry CSP, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `nosniff`.
- Release checks use a unique temporary package folder and remove it in `finally`; packaging validates manifest versions, icons, model sizes, hidden/development files, and syntax.
- Current docs and `eval/README.md` claims match the audited code for the default gate, package contents, development baseline, held-out baseline, strict manifest/import/asset checks, and security headers.

## Architectural and test weaknesses

- **The workspace remains one DOM-coupled module.** `apps/day/day.mjs` owns state, storage, dialogs, focus, gestures, and layout, and many tests in `eval/ui-regressions.mjs` are source-string assertions rather than DOM behavior tests.
- **`eval/keyboard.mjs` does not test keyboard input.** It runs a core grouping scenario and does not dispatch keyboard, focus, dialog, or pan/zoom events.
- **Scorer/harness tests are mostly scenario-shaped.** Ownership checks assume every event is grouped, which misses the failed-row contract gap above; no current fixture covers failed backup rows.
- **Static scanners remain heuristics.** The tokenizer and HTML/CSS regex scanners need targeted edge-case tests as syntax evolves.
- **CI uses moving action tags.** `.github/workflows/ci.yml` uses `actions/checkout@v4` and `actions/setup-node@v4` without pinned commit SHAs, job timeout, or concurrency policy. The development benchmark is non-blocking as documented.
- **Root historical notes and result JSON files are stale.** Root files such as `EVAL-AUDIT.md`, older result JSON files, and historical reports describe smaller scenario counts and old line references; current reports live under `audit/`.
- **No browser/DOM test harness exists.** Real Chrome service worker, popup/welcome/Projects DOM, IndexedDB, focus, touch, and visual behavior remain untested locally.

## Missed opportunities

- Add a lightweight DOM smoke harness or optional browser test path for workspace dialogs, focus, hash navigation, and extension pages.
- Include strict benchmark metrics and performance trends as non-blocking CI reports so quality and speed changes stay visible.
- Move historical root notes and old result JSON files into an archive folder linked from the README.
- Share one path-containment helper across check, package, release, and preview server.
- Add fixture cases for failed-row scoring, root symlinks, duplicate CSP directives, unquoted HTML attributes, and commented HTML assets to the default gate.

## Unverified limits

- No Chromium or Chrome binary is available. Real service-worker lifecycle, alarms, `chrome.storage` quota/session behavior, popup/welcome/Projects rendering, permission prompts, DOM focus/touch, and visual layout were not executed.
- I did not run `npm test`, `eval/release.mjs`, repository-tree `package-extension.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, or `eval/perf.mjs`; the parent agent and delivery verifier own those gates.
- GitHub Actions and Node 20 were not run locally. Local probes used Node 24.22.1 and npm 11.19.1.
- Temp fixtures were created outside the repository and removed after probing.
