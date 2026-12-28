# Thread Round 4 Reliability, Architecture, Tooling and Test Audit

Scope: current `main` at `e120542` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit. No product, test, or git files were changed; the only repository file written is this report. `dist/` was rebuilt by the required package and release checks and remains ignored. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed, and GitHub Actions was not run.

## Commands and observed results

| Command / check | Observed result |
| --- | --- |
| `git rev-parse --short HEAD` | `e120542`; worktree clean except ignored `dist/`. |
| `npm test` | Exit 0. `check passed: 52 modules, 117 local imports, 11 HTML assets, 2 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0`; all 15 regression scripts passed (`core regressions passed: 16`, `ui regressions passed`); `release checks passed: package 44 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100; `strictPass` 97, `groupCountOk` 109. |
| `node eval/perf.mjs` | Exit 0, no threshold. N=50 readDay 4.8 ms / analyzeDay 28.0 ms; N=100 3.7 / 14.9 ms; N=500 7.7 / 150.1 ms; N=1000 8.5 / 552.8 ms; N=2000 11.6 / 2543.7 ms; N=2000 shared-vocabulary 14.3 / 4227.2 ms; N=2000 search-heavy 29.9 / 6511.3 ms. |
| `node scripts/package-extension.mjs` | Exit 0. 44 files, 8.12 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included. Top level: `LICENSE, apps, index.html, manifest.json, models, packages`. |
| `node eval/release.mjs` | Exit 0; package contents and preview server path, method, null-byte, traversal, and `Host` policy checks pass. |
| Local markdown links | 0 broken local links in `README.md`, `eval/README.md`, `audit/round3-fixes.md`, and `audit/round3-verification.md`. |
| Scenario backup round-trips | 0 failures for 121 development scenarios and 25 held-out scenarios through `readDay` -> `analyzeDay` -> `mapFile` -> `restoreMap`. |

## Findings

### 1. [Medium] Saved-map validation and normalization still accept data that backup restore rejects

**Evidence**

- `packages/core/map-file.mjs:58` enforces text limits in `restoreMap`: 600 chars by default, 40 for `g.kind` (`:108`), 1,000 for `g.reason` (`:112`), 2,000 for `g.goal` (`:117`), 1,500 for fact text (`:119-122`), 300 for section title (`:123-130`), 1,200 for recap text (`:139-145`), 300 for option title and 80 for option id (`:161-166`), and 200 for link reason (`:181`).
- `apps/day/map-model.mjs:140-258` checks types, cleans references, slices outer lists, and truncates theme `title`/`titleOverride` to 600, but does not apply those nested text limits. `apps/extension/store.mjs:258-262` checks only that nested collection fields are arrays within count limits; it does not validate their elements or text lengths.
- Probe with one event and one theme: each of these passed `validSavedMap` and `normalizeStoredMap` + `validSavedMap`, then failed `restoreMap` with `Invalid or incomplete Thread map. Open a complete Thread map backup.`:
  - group `kind` 41 chars;
  - group `goal` 2,001 chars;
  - group `reason` 1,001 chars;
  - fact text 1,501 chars;
  - section title 301 chars;
  - option id 81 chars;
  - recap connection text 1,001 chars;
  - link `reason` 201 chars.
- A group with `facts: [null]` also passes `validSavedMap` and fails a direct `mapFile` + `restoreMap`; only `normalizeStoredMap` drops the null entry before restore.

**Impact**

A map can be accepted by `day:save` (or a normalized legacy map can be re-saved), then fail its own complete-map backup restore. The three validators describe different map rules.

**Suggested direction**

Move nested text limits into shared map limits and use one validation/sanitizing path for `restoreMap`, `normalizeStoredMap`, and `validSavedMap`. Add a table-driven regression that every map accepted by the save validator restores.

### 2. [Medium] Held-out runner counts missing pages as covered and cannot detect false merges

**Evidence**

- `eval/runner-heldout.mjs:20-23` defines `nonDetour = sc.rows.length - detours.size`, counts only present loose non-detours in `looseNonDet`, then computes `cov = (nonDetour - looseNonDet) / nonDetour`. A relevant row missing from `data.events` is neither present nor loose, so it counts as covered.
- Probe: 12 of 81 held-out rows are absent from `readDay` events (for example `paris itinerary search`, `transformer papers`, `budget template`). The current runner still reports `heldout total 25 failed 0`.
- Recomputing coverage with missing non-detour rows counted as uncovered makes 5 of 25 held-out scenarios fail: `travel-planning` (1 missing, 1 loose, 0.50), `academic-transformers` (1 missing, 1 loose, 0.50), `finance-budget` (1 missing, 1 loose, 0.33), `photography-exposure` (1 missing, 1 loose, 0.33), and `linguistics-syntax` (1 missing, 0 loose, 0.50).
- `eval/heldout.mjs:3-6` gives every non-detour row the literal label `'heldout'` and every scenario `expectedGroupCount: 1`. The runner therefore cannot tell one correct theme from several unrelated themes merged into one group; it has no fragmentation or false-merge check.

**Impact**

The held-out gate can miss dropped pages and over-merges. Its `25/0` result is weaker evidence than the development scorer, which does count missing pages and false merges.

**Suggested direction**

Make held-out coverage count missing relevant rows explicitly and report `missing` separately. Add a multi-theme held-out suite with distinct labels and expected counts (or a separate strict metric with a documented baseline) so false merges are testable without weakening the existing gate.

### 3. [Medium] Static import and package checks miss non-relative and compact imports, and scan comments

**Evidence**

- `scripts/check.mjs:101-110` and `scripts/package-extension.mjs:141-153` call `relativeImports()` only.
- Direct probes of `scripts/checks-lib.mjs`:
  - `import fs from 'node:fs';` -> `[]`
  - `import 'browser-pkg';` -> `[]`
  - `import{x}from'./y.mjs';` (valid import without spaces) -> `[]`
  - `// import x from './missing-file.mjs'` inside a comment/string -> `['./missing-file.mjs']`
- The current runtime source has no non-relative imports, so the present build is not broken. The gate cannot catch a future Node builtin or bare dependency entering `apps/` or `packages/`, and a formatting change to a valid relative import can evade the check. A commented-out example import to a missing path can also fail `npm run check`.

**Impact**

The static gate does not fully enforce that runtime modules are browser-loadable, and it is sensitive to source formatting or comments.

**Suggested direction**

Use a small JS-aware tokenizer or strip comments/strings before scanning, support all static import/export forms, and add a runtime import policy check for `apps/` and `packages/`: reject `node:` and bare package specifiers outside `scripts/` and `eval/`. Add self-tests for `checks-lib`.

### 4. [Low–Medium] Browser glue is not executed by tests; UI and worker checks are mostly source-text assertions

**Evidence**

- `eval/extension.mjs` has 124 `check()` calls. The worker checks read `background.js` as text and use `includes()`/regexes (`eval/extension.mjs:21-43`), for example checking an exact alarm call string and storage-error substring. Pure helpers in `store.mjs` and `projects-capture.mjs` are tested well, but the `chrome.*` wiring, alarm callbacks, message routing edge cases, popup DOM, Projects DOM, and history permission UI are not executed.
- `eval/ui-regressions.mjs:294-306` checks save-warning, link-mode, rollback, and modal focus behavior by regex-matching `apps/day/day.mjs` source text.
- `apps/day/day.mjs` is 1,278 lines with DOM rendering, a 60+ operation action switch, modal handling, pointer events, and storage logic in one browser module. The UI regression file is explicitly Node-only and no DOM is used.

**Impact**

Formatting changes can break source-text tests without behavior changes, while real wiring regressions (for example a missing listener or a broken `chrome` callback path) can pass all tests.

**Suggested direction**

Keep the pure tests, and add a checked-in fake-`chrome` harness for the background worker message/alarm/storage flows. Extract a few more pure controller helpers from `day.mjs` so modal focus, save rollback, and link-mode cancellation can be tested without regexes.

### 5. [Low–Medium] Core modules depend on an app-layer extension module

**Evidence**

- `packages/core/day.mjs:1` imports `researchAddress`, `sanitizeProjectUrl`, `cleanText`, and `isInterstitial` from `../../apps/extension/projects-capture.mjs`.
- `packages/core/map-file.mjs:1` imports `researchAddress` and `cleanText` from the same app-layer file.
- The reverse direction also exists: `apps/extension/store.mjs:8` and `apps/day/map-model.mjs:4` import `packages/core/limits.mjs`.

**Impact**

The `packages/core` library and benchmark cannot run without the extension app folder. Privacy and URL policy changes in an app module silently change core analysis and benchmark behavior, and ownership of the shared contract is split across layers.

**Suggested direction**

Move the shared URL sanitizer/research-address policy into a core or shared package module, then import it from `apps/extension`, `apps/day`, and core. Keep map limits and policy constants in that shared layer.

### 6. [Low] CI builds the extension package twice and keeps no artifact; release uses a shared mutable folder

**Evidence**

- `npm test` runs `test:release`; `eval/release.mjs:84` executes `scripts/package-extension.mjs`. `.github/workflows/ci.yml:21-24` then runs `npm run package:extension` again without uploading the result. The job ends with `dist/thread-extension` discarded.
- `scripts/package-extension.mjs:83-86` removes and recreates `dist/thread-extension` in place. Two package or release runs at the same time in one workspace can race; this was also observed during earlier round-3 verification when parallel runs shared the folder.
- `eval/perf.mjs` is not run by CI, and the workflow does not pin actions to full commit SHAs.

**Impact**

CI does duplicate work and does not deliver a reusable verified package artifact. Local parallel verification can produce false failures.

**Suggested direction**

Remove the duplicate CI step or upload `dist/thread-extension` as an artifact with a documented retention period. Build into a unique temporary folder and rename atomically, or serialize package/release runs. Optionally add a non-blocking or informational performance job.

### 7. [Low] Stale tracked sprint notes and result snapshots conflict with the current product state

**Evidence**

- Seven root markdown files are tracked but unlinked from `README.md`: `EVAL-AUDIT.md`, `FCC-BENCHMARK-REPORT.md`, `FCC-EXPERIMENTS.md`, `FCC-IMPROVEMENTS.md`, `FCC-MERGE-NOTES.md`, `OVERNIGHT-STATUS.md`, and `V2-QUALITY-AUDIT.md` (about 51 KB total).
- `eval/current-result.json` and `eval/pre-sprint-result.json` report `total: 104` with 5 and 6 failures, while the current runner and `eval/README.md` baseline is 121 scenarios with 21 failures. The snapshots are tracked and never regenerated or read by tests.
- `FCC-EXPERIMENTS.md:37-38` contains malformed model-output text and Windows paths (`C:\Jayaditya\...`); `OVERNIGHT-STATUS.md:5-17` and `FCC-*` files refer to old branches/commits and `104` scenarios. `eval/README.md:1` still uses the title `# Thread-FCC Evaluation`.
- None of these files are served by `scripts/serve.mjs` or included in the extension package, so this is repository hygiene and onboarding risk rather than a runtime leak.

**Impact**

Contributors and automated agents can read contradictory evaluation numbers or stale branch claims. The root looks like a scratch workspace instead of a clean product repository.

**Suggested direction**

Remove the stale scratch notes and old result snapshots, or move them under `audit/` with a clear historical note. Keep `README.md` and `eval/README.md` as the current source of truth.

### Additional check gaps

- `scripts/check.mjs:46-76` validates manifest JSON references but does not enforce the documented privacy boundary: a future `host_permissions` or `content_scripts` entry would pass `check`, package, and release checks. Assert the allowed permission list and absence of host permissions/content scripts in the check or release gate.
- `scripts/check.mjs:96` skips all JSON under `eval/`, so corrupted eval fixtures/result files are not parsed by `npm run check` even though other JSON is.
- `eval/runner.mjs:18-19` exports one scorer, but it matches scenario rows to events only by exact `pageTitle` and ignores overlapping group membership (the placement map overwrites earlier owners). Adversarial tests do not cover duplicate titles or overlapping groups.
- `scripts/serve.mjs` serves directory symlinks by path string without resolving real paths, and a `PORT` value of `0` logs `:0` instead of the assigned ephemeral port. Low risk for a local preview server.

## Verified working

- All serialized gates pass at `e120542`: green `npm test`, release package/server checks, package build, and performance run.
- Development benchmark stays at the documented 121 total / 21 failed / 100 passed baseline with scenarios and thresholds unchanged.
- Every development and held-out scenario map round-trips through backup restore without error.
- Preview server checks enforce loopback Host by default, `ALLOWED_HOSTS` when set, wildcard behavior for `HOST=0.0.0.0`, GET/HEAD methods, null-byte rejection, traversal blocking, and runtime-only path allowlists.
- Package validation rejects hidden files, development roots, unknown extensions, version mismatches, missing `LICENSE`, unresolved relative imports/assets, and model-size mismatches.
- README and eval README link checks pass; package and server docs match the observed 44-file package and Host policy.
- No runtime `fetch` exists outside the local model load in `packages/core/embeddings.mjs`; no host permissions or content scripts exist in the manifest.

## Not verified and limits

- Real Chrome service-worker lifecycle, Chrome 109 alarm callback behavior, `chrome.storage.session` behavior, popup and Projects DOM rendering, permission prompts, IndexedDB UI, touch gestures, modal focus, and visual layout were not executed. No browser-runtime behavior is claimed as verified.
- GitHub Actions was not run, and Node 20 was not available locally; all commands used Node v24.22.1.
- The held-out scorer finding is a static/probe analysis of the current fixture and runner; fixing the scorer would change the current `25/0` result unless the review policy or fixtures are addressed explicitly.
