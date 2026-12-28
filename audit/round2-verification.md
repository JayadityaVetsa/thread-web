# Thread Round 2 Independent Verification

Scope: final round-2 state from `08ac18b` to HEAD `8679cb1` on branch `freebuff/53da34a7453332e17f8f4e82`. This was an independent, read-only verification with Node v24.22.1 and npm 11.19.1. The only file written in the repository is this report. No Chromium, Chrome, or Google Chrome binary was found (`command -v` checks returned nothing), so real browser and extension runtime behavior was not executed.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `git rev-parse --short HEAD` | `8679cb1` |
| `npm test` | Exit 0. `check passed: 49 modules, 2 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0`; all 15 regression scripts passed, including `core regressions passed: 10` and `ui regressions passed`. |
| `node scripts/check.mjs` | Exit 0; same check result as above. |
| `node eval/runner.mjs` | Exit 1. JSON reports `total: 121`, `failed: 21`, `passed: 100` across 121 results. This matches the documented development baseline. |
| `node eval/runner-heldout.mjs` | Exit 0; `heldout total 25 failed 0`. |
| `node eval/perf.mjs` | Exit 0. N=50 32.2 ms; N=100 13.8 ms; N=500 147.1 ms; N=1000 487.3 ms; N=2000 varied 2510.3 ms; N=2000 shared-vocabulary 4394.2 ms. |
| `node scripts/package-extension.mjs` | Exit 0. `dist/thread-extension`: 43 files, 8.09 MB, 7 manifest assets, 29,528 model tokens. Top level: `LICENSE, apps, index.html, manifest.json, models, packages`. |
| Package contents and imports | 0 forbidden files (`eval/`, `audit/`, `scripts/`, hidden files, logs, temp files); only `models/potion/{LICENSE,vocab.json,weights.i8}` under `models`; static relative-import scan of packaged JS/MJS found 0 unresolved imports; static scan of all source modules under `apps/` and `packages/` found 0 unresolved imports. |
| `git ls-files dist` / temp files | No tracked `dist/`, `tmp-*`, or `.log` files. `dist/` is ignored. |
| `git log --oneline 08ac18b..HEAD` | 9 commits: audit report commit `3214e2b`, 4 initial product/tooling fix commits (`9725191`, `ff2952a`, `ec3f87d`, `8c46937`), 3 follow-up fix commits (`4c9a0ee`, `c535d51`, `fa4e87d`), and the final docs copy commit `8679cb1`. |

## Server checks

Started `scripts/serve.mjs` on ports 3511 (default HOST) and 3512 (`HOST=0.0.0.0`).

- Default log: `Thread preview: http://127.0.0.1:3511 (bound to 127.0.0.1)`.
- `HOST=0.0.0.0` log: `Thread preview: http://localhost:3512 (bound to 0.0.0.0)`; loopback request returned 200.
- 200 for `/`, `/index.html`, `/apps/day/map-model.mjs`, `/packages/core/day.mjs`, `/models/potion/vocab.json`.
- 404 for `/README.md`, `/audit/round2-core.md`, `/eval/runner.mjs`, `/.gitignore`, `/apps/../README.md`, `/%2e%2e/README.md`.
- 400 for `/%00`; 405 for POST; 200 for HEAD.
- `Host: rebind.example` returned 200. The server still has no Host allowlist; it serves only static runtime files and no data API, so this is a hardening gap rather than a data leak. The new loopback default reduces LAN exposure.

## Test and scenario integrity

- `git diff --name-only 08ac18b..HEAD -- eval/` lists only `eval/README.md`, `eval/core-regressions.mjs`, `eval/extension.mjs`, `eval/perf.mjs`, and `eval/ui-regressions.mjs`.
- `eval/runner.mjs`, `eval/runner-heldout.mjs`, `eval/scenarios.mjs`, `eval/heldout.mjs`, `eval/adversarial.mjs`, and the stored benchmark result files are unchanged from `08ac18b`.
- Extension test edits are additive or replace old fixtures to match the tightened variant policy (`/products/...?variant=`); stale-save, revision, privacy, retention, and snapshot assertions remain. `eval/ui-regressions.mjs` adds 7 checks; `eval/core-regressions.mjs` has 10 checks. No scenario or threshold was weakened.

## Verified round-2 fixes

- **Core map partition and restore:** `analyzeDay` enforces one owner per usable event, drops empty groups, keeps loose duplicates, and the regression with seeded fuzz cases plus backup restore passes.
- **Fragment merges:** recap fields and options from both sides are merged; regression passes.
- **Import privacy:** `readDay` accepts a rich flag; extension history, file, and paste previews pass `richCapture`; rich-off imports strip queries/rich fields and skip rows needing extra URL details; failed rows keep only safe base data; backup restore keeps saved rich data with explicit review copy. Core regression passes.
- **Extension sanitizer:** AI assistant hosts are matched by exact domains/suffixes, public hosts such as `meta.stackexchange.com` and `pi.math.cornell.edu` remain capturable, public thread paths remain allowed, chat paths are rejected, and rich sections/variants are restricted to documentation and `/products/...` rules. Extension checks pass.
- **Extension store/worker:** `day:save` rejects malformed maps and broken references; maintenance compares event content; startup settings work and alarm reconciliation are serialized; capture write failures produce a safe error status; history permission cleanup is checked with warning UI; onboarding controls stay disabled until settings load. Pure tests and static assertions pass.
- **UI state and metadata:** worker/dialog tokens cancel or ignore stale work; save and Undo success toasts wait for `day:save` acknowledgement; manual theme merge keeps sections/recap/questions/options/sources; stored maps are normalized before rendering, legacy normalized maps pass `validSavedMap`, and boot recovery offers download/start-fresh actions. `normalizeStoredMap`, merge, history, and save-validator regressions pass.
- **Tooling/docs:** `npm test` is green and excludes the known-red benchmark; CI runs the green gate plus non-blocking `eval:dev`; `package:extension` produces a runtime-only package; `serve.mjs` defaults to loopback with documented `HOST=0.0.0.0`; README and eval README match observed test counts, baseline 121/21, commands, and package contents. All README audit links resolve.

## Static integration checks

- HTML asset references for `index.html`, `apps/extension/welcome.html`, `apps/extension/popup.html`, and `apps/web/projects.html`: 0 missing local assets.
- JS element-ID references: welcome 7 refs, popup 18 refs, projects 28 refs; 0 missing IDs.
- Manifest has no `content_scripts` or `host_permissions`; optional permission is `history`; runtime `fetch` exists only for local model files in `packages/core/embeddings.mjs`.
- `git status --short --ignored` showed only ignored `dist/` before this report was added.

## Remaining gaps and minor issues

- **Not executed:** real Chrome service worker lifecycle, alarms, popup/welcome/options page rendering, `chrome.permissions` prompts/removal, `chrome.storage` quota behavior, IndexedDB UI, and visual layout/responsive rendering. No UI behavior is claimed as visually verified.
- **CI not run:** `.github/workflows/ci.yml` was inspected only; local tests ran on Node v24.22.1, not the CI Node 20 target.
- **Preview Host header:** foreign Host headers still receive 200; see server section above.
- **Minor copy consistency:** the rich-capture toggle on `apps/web/projects.html` mentions search terms and safe sections but not product variants, while the same page's summary paragraph and README mention product variants. Welcome copy also lists searches and sections without mentioning variants. This is incomplete wording, not a behavioral contradiction.
- **Docs index:** README's audit section links the four round-2 audit reports but not yet a round-2 fix log or this verification report.
- **Line-ending hygiene:** `git diff --check 08ac18b..HEAD` reports trailing whitespace on newly added lines in the existing CRLF file `apps/extension/projects-capture.mjs`. This is a diff-hygiene warning, not a runtime failure.

## Post-verification addendum

After this independent pass at `8679cb1`, the maintainer applied a small follow-up patch: nested public thread paths such as `/community/threads/topic.123` are now allowed, product variants were added to welcome and Projects toggle copy, and README links this report and the round-2 fix log. A regression URL for the nested thread path was added to `eval/extension.mjs`. The maintainer reran the green gate and baseline after this patch; this verifier did not re-run the full pass on the follow-up commit. See [round2-fixes.md](round2-fixes.md).
