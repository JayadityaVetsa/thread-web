# Thread Round 6 Reliability, Tooling, Architecture and Test Audit

Scope: HEAD `941657d` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `scripts/*`, `eval/*`, `package.json`, `.github/workflows/ci.yml`, packaging and manifest policy, the preview server, documentation, and cross-module dependencies. I inspected the current files directly and did not rely on earlier audit reports as proof. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. Per the report-only assignment, I did not run `npm test`, release packaging, `package-extension` on the repository tree, `perf`, or anything that writes `dist/`; I ran only `check`, tooling regressions, isolated `/tmp` fixture probes, and a read-only preview server probe.

## Commands and probes run

| Check or probe | Observed result |
| --- | --- |
| `node scripts/check.mjs` | Exit 0. `check passed: 53 modules, 122 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| `node eval/tooling-regressions.mjs` | Exit 0. `tooling regressions passed`. |
| Helper probes on `scripts/checks-lib.mjs` | `htmlAssets` ignored `srcset`, protocol-relative and HTTPS URLs, and CSS `url(...)`; `relativeImports("import '.'; import './dir/'; import '../'; import './ok.mjs';")` returned only `['./ok.mjs']`; `disallowedRuntimeImports` returned `[]` for `.`/`..`/trailing-slash imports; `manifestPolicyProblems` returned `[]` for a manifest with no `content_security_policy`, for `sandbox` key, and for `omnibox` key. |
| Temp fixture: bad runtime import and unchecked assets | Copied runtime, manifest, and scripts to `/tmp` (outside the repo), added `apps/r6-bad-import.mjs` containing `import './missing-dir/';` and `apps/r6-bad-assets.html` with only `srcset` and inline CSS `url(...)` to a missing file. Temp `check.mjs` exited 0 (`31 modules, 43 local imports, 11 HTML assets`), temp `package-extension.mjs` exited 0 with 46 files, and both added files were present in `dist/thread-extension`. |
| Temp fixture: missing CSP and `sandbox` key | Removed `content_security_policy` and added `sandbox: {pages:['apps/extension/popup.html']}` to temp `manifest.json`. Temp `check.mjs` and `package-extension.mjs` both exited 0. |
| Temp fixture: standalone package validation | Added a syntax-invalid `apps/r6-syntax-bad.mjs` and made temp `models` a symlink to `models-real`. Temp `package-extension.mjs` exited 0 and packaged the bad file; temp `check.mjs` failed with `SYMLINK .../models` and `SYNTAX .../r6-syntax-bad.mjs`. |
| Scorer probes | `scoreScenario` with two expected themes and overlapping groups `[{ids:['v0','v1']},{ids:['v1']}]` returned `pass: true, strictPass: true, falseMerge: 0, fragmented: 0, tp: 2`. Scanning current fixtures found 0 duplicate-title rows and 0 duplicate-URL rows in 121 development and 25 held-out scenarios. |
| Scenario source probe (`eval/runner-heldout.mjs:21-52`) | `heldoutEvent` has no used-event set and is called independently for every row; both detour and non-detour loops can return the same event. The file has no main guard before its top-level benchmark loop. |
| Preview server header probe | `PORT=0 HOST=127.0.0.1 node scripts/serve.mjs` reported port `42451`. `/`, `/apps/extension/popup.html`, and `/apps/web/projects.html` returned 200 with `x-content-type-options: nosniff`; all three had `content-security-policy: null`, `x-frame-options: null`, `referrer-policy: null`; only `/` contained a meta CSP. |
| Repo status | No product, test, config, or script file was changed by this audit. Other round-6 audit report files were already untracked from parallel agents. |

## Findings

### 1. [Medium] Manifest privacy gate accepts a missing CSP and unchecked manifest keys

**Evidence**

- `manifestPolicyProblems` at `scripts/checks-lib.mjs:355-409` checks a denylist of known fields. It calls `cspProblems` only when `manifest.content_security_policy !== undefined` (`:406-408`). A manifest with only the allowed permissions and optional `history` returns `[]`; the temp fixture removing CSP and adding `sandbox` passed both `check` and `package-extension`.
- `cspProblems` validates `extension_pages` when present, but the manifest key `sandbox` (`manifestPolicyProblems` does not inspect it) and other keys such as `omnibox`, `commands`, and `chrome_settings_overrides` also return `[]` from the helper.
- Chrome documents that Manifest V3 sandboxed pages use a separate, more permissive CSP (`content_security_policy.sandbox`) and can run inline script and `eval`; see Chrome's [Content Security Policy](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy) and [sandbox](https://developer.chrome.com/docs/apps/manifest/sandbox) documentation. `manifestPolicyProblems` rejects `content_security_policy.sandbox` (`scripts/checks-lib.mjs` csp key loop), but does not reject the `sandbox` manifest key that activates such a page. `checkManifest` also does not validate sandbox page paths.
- The README calls the manifest check an enforced privacy boundary (`README.md:122`), and the current manifest has an explicit strict CSP. That protection is not encoded as a required manifest contract in the gate.

**Impact:** A future manifest edit that deletes `content_security_policy` or adds a sandboxed page, an omnibox keyword, or another unlisted capability can pass `check`, `package-extension`, and `release` while weakening the extension's CSP or expanding its surface. The current manifest is clean, so this is a regression-guard gap rather than a current leak.

**Recommendation:** Require `content_security_policy.extension_pages` rather than treating it as optional. Replace the denylist approach with an explicit allowlist of expected manifest keys and nested `background`, `action`, `options_ui`, and icon fields; reject `sandbox`, `omnibox`, and unknown keys unless intentionally approved. Validate every manifest-referenced page, including any future optional pages, and add helper and fixture regressions for absent CSP, sandboxed pages, and unknown keys.

### 2. [Medium] Static import and asset gates accept browser-invalid relative imports and unchecked asset references

**Evidence**

- `relativeImports` at `scripts/checks-lib.mjs:301-308` filters out `.`, `..`, and every specifier ending in `/`: `clean !== '.' && clean !== '..' && !clean.endsWith('/')`. `disallowedRuntimeImports` at `:313-318` only rejects non-dot specifiers and computed imports, so `import './missing-dir/';` produces no problem. `check.mjs:120-124` and `package-extension.mjs:159-172` iterate only `relativeImports`, so they never resolve or validate that specifier.
- `htmlAssets` at `scripts/checks-lib.mjs:414-425` scans only quoted `src` and `href` attributes with `/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi`. It ignores `srcset`, CSS `url(...)`, protocol-relative URLs (`//...`), and absolute `https://...` URLs. `package-extension.mjs:173-182` only checks the values returned by `htmlAssets`; `.css` files are not examined at all.
- The temp fixture with `import './missing-dir/'` and an HTML file referencing a missing asset only through `srcset` and inline CSS `url(...)` passed both checks and was packaged. Browser ES modules do not resolve directory or trailing-slash imports, and the missing asset would fail at runtime.
- The gate also cannot reject a future remote HTML reference because `htmlAssets` intentionally skips all scheme URLs and `//` values; the runtime CSP would block it, but the offline/no-remote packaging policy would not flag it.

**Impact:** `npm test` and the package gate can stay green while shipping a runtime import that fails to load in Chrome or HTML/CSS references to missing or remote resources. The current runtime files have no such broken references, so this is a build-policy gap.

**Recommendation:** Make `relativeImports` fail or report any relative form that is not a concrete file path, including `.`, `..`, and trailing-slash specifiers. In check, package, and release, resolve each relative import and require an existing packaged file with a browser-loadable extension (or explicit JSON import attributes), and make unresolved specifiers visible rather than silently filtering them. Extend asset scanning to `srcset`, CSS `url(...)`, and an explicit remote-URL rejection policy if the offline boundary is meant to be enforced at build time. Add temp-fixture regressions for these cases.

### 3. [Medium-Low] Held-out scorer can reuse one event for multiple rows and runs on import

**Evidence**

- `heldoutEvent` at `eval/runner-heldout.mjs:21-28` matches by canonical URL first and title second, but has no `used` set and does not receive one. Both the detour loop (`:39-43`) and non-detour loop (`:47-52`) call it independently for every row.
- Two rows with the same title (or URL) can therefore resolve to the same event. The held-out coverage calculation counts every row with a non-loose matching event as covered, so a missing duplicate row can be counted as present. This is the same class of bug fixed in the development scorer in round 5, but the held-out matcher was not aligned.
- The current 121 development and 25 held-out fixtures have 0 duplicate-title and 0 duplicate-URL rows, so the current 25/0 baseline is not currently inflated by this path. There is no regression test for a missing duplicate-title held-out row.
- `eval/runner-heldout.mjs:30-...` runs the benchmark loop at module top level and has no `main` guard. Even though `heldoutEvent` is exported, importing the module from a test or tool executes all scenarios and can call `process.exit(1)`. The development runner has a guard (`eval/runner.mjs:141-143`); the held-out runner does not.

**Impact:** Future held-out fixtures with repeated titles or URLs could report inflated coverage and miss a real failure. The missing main guard makes the exported helper hard to unit test and makes side-effect-free reuse impossible.

**Recommendation:** Give each held-out scenario a per-scenario used-event set, or mirror the development scorer's matching helper with no reuse and add duplicate-title/URL tests. Wrap the benchmark loop in a main guard and export a pure scoring function that takes events and groups. Cover both a missing duplicate row and an imported helper in `eval/tooling-regressions.mjs` or a new harness regression.

### 4. [Low-Medium] Development scorer does not enforce group ownership invariants

**Evidence**

- `scoreScenario` builds `placement` by iterating groups and assigning `placement.set(id, g.id)` (`eval/runner.mjs:24-26`). A later group silently overwrites an earlier group's ownership. It never checks that every event has exactly one owner, that group IDs are unique, or that every ID in a group exists in `events`.
- Synthetic probe: with two rows expected in `alpha` and `beta`, events `v0` and `v1`, and groups `[{id:'g0', ids:['v0','v1']}, {id:'g1', ids:['v1']}]`, `scoreScenario` returned `pass: true`, `strictPass: true`, `falseMerge: 0`, `fragmented: 0`, `tp: 2`. The output is not a partition: `v1` is owned twice and `g1` contains only a duplicate. The adversarial control in `eval/adversarial.mjs` does not test duplicate ownership or dangling IDs.

**Impact:** A broken analyzer or synthetic output that duplicates events across themes can still pass both legacy and strict scoring if the last group happens to place the duplicated event in the expected theme. Core regressions separately fuzz the partition invariant, but the scorer used to judge benchmark/adversarial output does not enforce it.

**Recommendation:** Validate grouping output before scoring: unique group IDs, valid event IDs, each event owned at most once (and exactly once among groups plus loose if required), and no duplicate IDs inside a group; return an error or explicit invariant failure count. Add adversarial cases for duplicate ownership, dangling IDs, and duplicate group IDs.

### 5. [Low] Preview server serves non-index extension HTML pages without CSP or frame protection headers

**Evidence**

- `scripts/serve.mjs:94-98` sends only `content-type`, `cache-control: no-store`, and `x-content-type-options: nosniff`. There is no `content-security-policy`, `x-frame-options`, or `referrer-policy` response header.
- `index.html:6` has a strong meta CSP, but `apps/extension/popup.html`, `apps/extension/welcome.html`, and `apps/web/projects.html` have no meta CSP (`head` lines 1-8). The extension manifest CSP applies only to `chrome-extension://` pages, not to files served by the local preview server.
- Read-only probe against `PORT=0`: `/`, `/apps/extension/popup.html`, and `/apps/web/projects.html` all returned 200; all three had `content-security-policy: null`, `x-frame-options: null`, and `referrer-policy: null`; only `/` had a meta CSP.

**Impact:** The preview server is documented for local use and is not an extension origin, so this is defense-in-depth rather than a current remote exploit. Still, opening the preview server's popup/Projects URLs in a browser gives those pages fewer protections than the same files under the extension, and the local server can be framed by another page.

**Recommendation:** Add matching security headers to preview responses (`Content-Security-Policy`, `X-Frame-Options: DENY` or CSP `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`) or restrict HTML serving/list exposure. Add header assertions to `eval/release.mjs` for index and non-index HTML pages.

### 6. [Low] Standalone package command skips syntax validation and can follow a symlinked `models` parent

**Evidence**

- `package-extension.mjs` checks imports, manifest references, model sizes, and file extensions (`:148-184`), but does not parse JavaScript with `node --check`. It relies on `check.mjs` for syntax validation.
- `copyRuntimeDir('models/potion')` calls `assertNoSymlinks` on that path (`scripts/package-extension.mjs:41-58`). `lstat` on `models/potion` follows a symlinked `models` parent, and no check inspects `models` itself. In the temp fixture with `models -> models-real` and a syntax-invalid `apps/r6-syntax-bad.mjs`, `package-extension.mjs` exited 0 and packaged the bad file; `check.mjs` caught both issues and exited 1.
- `README.md:117` documents `npm run package:extension` as the standalone package build. The default `npm test` gate runs `check` first, so it catches these cases; direct package builds do not.

**Impact:** A developer who follows the standalone packaging command can ship a syntax-broken or unexpectedly symlinked-source package while the packaging command reports success. The normal green gate is unaffected.

**Recommendation:** Share the syntax check and parent-path symlink validation with `package-extension.mjs` (or have it invoke the relevant check helpers), explicitly check `models` before descending to `models/potion`, and add a package-only regression for a syntax-broken runtime module.

### 7. [Low] Repository root keeps stale audit and working notes beside current reports

**Evidence**

- Tracked root files include `EVAL-AUDIT.md`, `V2-QUALITY-AUDIT.md`, `OVERNIGHT-STATUS.md`, `FCC-BENCHMARK-REPORT.md`, `FCC-EXPERIMENTS.md`, `FCC-IMPROVEMENTS.md`, and `FCC-MERGE-NOTES.md`; README's audit section links only `audit/`.
- `EVAL-AUDIT.md` describes `eval/runner.mjs:1-115` and older 119/104-case counts, while `eval/runner.mjs` is now 144 lines and current fixtures are 121 development and 25 held-out scenarios. `eval/current-result.json` and `eval/pre-sprint-result.json` are older result files.
- The root reports are excluded from the package by the root allowlist, so they do not affect shipped files.

**Impact:** Contributors searching the repository can find old line references, counts, and recommendations that look current but are not maintained. Previous rounds accepted keeping scratch notes; this remains documentation debt rather than a runtime defect.

**Recommendation:** Move historical root notes into `audit/archive/` with a dated header, or delete/regenerate stale root reports and result JSON files. Link the archive from README so current audit reports are unambiguous.

## Verified clean areas

- Current `manifest.json` has an explicit strict CSP (`default-src 'self'; script-src 'self'; object-src 'self'; ...`), only `storage`, `tabs`, and `alarms` permissions, optional `history` only, no host permissions or content scripts, and no sandbox/external-connect keys. The policy gap above is about future edits that the gate would miss, not the current manifest.
- `check` passes syntax, local imports, manifest references/icons, model size, and JSON checks for the current tree; `tooling regressions` passes tokenizer, manifest-policy, and symlink checks for their covered cases.
- Runtime roots contain no symlinks, and the current packager/check code rejects symlinks inside the copied runtime subtrees and in the packaged file list.
- The preview server's path allowlist blocks `/README.md`, `/eval/`, `/audit/`, traversal (including encoded dot segments), null bytes, and symlink escapes; Host parsing is strict for bracketed IPv6 and malformed bracket suffixes. The header probe above is the only new server finding.
- The current development and held-out fixtures have no duplicate title or URL rows, so the held-out reuse issue is latent in current data.
- No npm dependencies or lockfile are used; CI runs the same built-in Node test gate on Node 20 as the local Node 24 environment target, and no network install is needed.

## Architectural and test weaknesses

- **Core depends upward on the extension app.** `packages/core/day.mjs:1` and `packages/core/map-file.mjs:1` import `researchAddress`, `sanitizeProjectUrl`, `cleanText`, and `isInterstitial` from `../../apps/extension/projects-capture.mjs`. Core analysis and backup code cannot be loaded or tested without the extension application folder, and a capture/privacy change in the extension changes core behavior directly. This is the round-5 deferred R6 refactor and remains open; move shared address sanitization, capture text cleanup, and research address parsing into a core module (for example `packages/core/urls.mjs`) and make the extension import it.
- **Duplicated extension/page helpers can drift.** `openPage` is duplicated in `apps/extension/popup.js:13-28` and `apps/web/projects.mjs:25-39`; the HTML escaper is duplicated as `esc` in `apps/extension/popup.js:5-7`, `apps/web/projects.mjs:8`, and `apps/day/day.mjs:11`. Current copies are materially the same, but tab-hash handling, error fallback, and escaping need three coordinated edits. Move shared helpers into a small extension/shared module without adding dependencies.
- **The workspace remains one DOM-coupled module.** `apps/day/day.mjs` is 1,351 lines and references DOM/storage APIs in 30 places. `change()` (`apps/day/day.mjs:149-153`) is intended to snapshot undo, save, redraw, and notify, but other handlers still mutate and save directly, such as `expand` at `:1081-1084`, `locate` at `:945`, and drag/pinch cleanup at `:1227` and `:1277`. Round 5 fixed several save/undo gaps, but the absence of a single mutation path means future handlers can repeat the same mistakes. A small pure state-transition layer or one `mutate` helper would make save/undo/notice behavior consistent.
- **Tests mostly check source strings and pure models, not browser behavior.** `eval/ui-regressions.mjs` has 25 checks, 12 `readFileSync` calls, and 54 `.includes()` calls; many focus, dialog, touch, and hash assertions are static substring checks on `day.mjs`. `eval/keyboard.mjs` does not create a keyboard event or test shortcuts/focus/pan/zoom; it only runs a core grouping scenario. `eval/extension.mjs` has 139 checks, 8 `readFileSync` calls, 49 `.includes()` calls, and a fake-Chrome worker probe near line 600, but no real popup/welcome/Projects DOM test. A minimal DOM test harness or an optional browser smoke test would catch regressions these string checks cannot.
- **Scorer/harness structure has no invariant layer.** `scoreScenario` trusts group arrays and `heldoutEvent` has no consumed-event state, as detailed in findings 3 and 4. The adversarial suite checks several important failure classes but misses duplicate ownership, dangling IDs, and duplicate-title held-out rows.

## Missed opportunities

- Add a lightweight browser/DOM smoke path for popup, welcome, Projects, and the workspace using a fake DOM or an optional Playwright run documented outside the default dependency-free gate. Real Chrome runtime remains unavailable locally, but DOM logic can be exercised without a full browser.
- Run a performance trend report or a soft budget check in CI; `eval/perf.mjs` has no threshold and is not part of `npm test` or CI, so a regression in the 2,000-event path would not fail or even appear in CI logs.
- Include the strict benchmark metric (`strictPass`, `groupCountOk`, `fragmented`) as a non-blocking report in CI alongside the existing development benchmark, so quality changes are visible even while legacy failures remain accepted.
- Harden CI supply chain with pinned action commit SHAs and a timeout/concurrency policy; currently `.github/workflows/ci.yml` uses major tags and default concurrency, and the development benchmark is the only non-blocking step.
- Make the manifest contract explicit and self-testing from one shared helper; the same policy helper is used by check, package, and release, so fixing findings 1 and 2 there closes all three gates at once.
- Add an archive/index for historical audit notes and stale result files so current numbers do not compete with old reports.

## Unverified limits

- No Chromium or Chrome binary is available. Real service-worker lifecycle, alarms, storage quota/session behavior, popup/welcome/Projects rendering, permission prompts, DOM focus/touch/hash navigation, and visual layout were not executed.
- I did not run the full `npm test`, `eval/release.mjs`, repository `package-extension.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, or `eval/perf.mjs`; the parent agent and serialized delivery verifier own those gates. Node 20/GitHub Actions CI was not run locally. Local checks used Node 24.22.1 and npm 11.19.1.
- Temp fixture probes used copied files in `/tmp` and were removed after each probe. No product, test, config, or script file was changed by this audit.
