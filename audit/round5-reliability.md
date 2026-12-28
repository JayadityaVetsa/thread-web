# Thread Round 5 Reliability, Tooling, Architecture and Test Audit

Scope: HEAD `7aba1b9` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `scripts/*`, `eval/*`, `package.json`, `.github/workflows/ci.yml`, packaging and manifest policy, the preview server, documentation, and cross-module dependencies. No product or test file was changed. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. Other round-5 reports (`round5-core.md`, `round5-extension.md`, `round5-ui.md`) were untracked while this audit ran and were not touched.

## Commands and observed results

| Command / check | Observed result |
| --- | --- |
| `npm test` | Exit 0. `check passed: 53 modules, 120 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed (`core regressions passed: 24`); `release checks passed: package 44 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100; extra metrics `strictPass` 97 and `groupCountOk` 109. |
| `node eval/runner-heldout.mjs` | Exit 0. `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers ... missing 1`. |
| `node scripts/package-extension.mjs` | Exit 0. 44 files, 8.14 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included. Top level: `LICENSE, apps, index.html, manifest.json, models, packages`. |
| `node eval/perf.mjs` | Exit 0, no threshold. N=50 `analyzeDay` 35.8 ms; N=100 29.4 ms; N=500 147.2 ms; N=1000 553.6 ms; N=2000 varied 3057.5 ms; shared vocabulary 5841.0 ms; search-heavy 7831.4 ms. |
| Local Markdown link probe | 33 local links checked across `README.md`, `eval/README.md`, `audit/round4-fixes.md`, and `audit/round4-verification.md`; 0 broken. |
| Preview server probes | Normal loopback and IPv6 Host, `PORT=0`, traversal 404s, symlink escape 403, and POST 405 passed. Malformed bracketed Host headers were accepted; see finding 4. |
| Package / manifest probes | Current package passes the existing checks, but symlinks and several manifest keys are not checked; see findings 1 and 2. |

## Findings

### 1. [Medium] Symlinks in runtime folders bypass package validation and are copied into the extension package

**Evidence**

- `scripts/package-extension.mjs:40-53` copies `apps`, `packages`, and `models/potion` with `fs.cp({ recursive: true, filter })`. The filter checks hidden and development path names only; it does not reject symlinks or set `dereference`. Node copies a symlink as a symlink.
- `scripts/package-extension.mjs:30-38` and `eval/release.mjs:73-81` build their file lists with `entry.isDirectory()` and `entry.isFile()` only. Symbolic links match neither condition, so they disappear from the counted and validated file set.
- Temp-copy probe: copied the runtime tree to `/tmp/thread-r5-pkg-*`, added `apps/r5-link.txt -> /etc/hostname`, and ran `node scripts/package-extension.mjs`. Result: exit 0, `Files: 44 (8.14 MB)`, and `dist/thread-extension/apps/r5-link.txt` was present as a symlink to `/etc/hostname`. `find ... -type f` counted 44 regular files; the symlink was not counted.
- `scripts/check.mjs:20-27` also follows symlinks through `statSync` instead of rejecting them. If a symlink is left in a runtime folder, check, package, and release can all stay green while the package contains an external link. The release server test creates a temporary symlink at `models/round4-escape-test.json` (`eval/release.mjs:150-158`); an interrupted test could leave one behind.

**Impact:** A source tree with an accidental or malicious symlink can produce an extension package that links outside the package while reporting the expected file count and passing all package and release checks. This weakens the privacy and package-content boundary. Current HEAD has no symlinks, so the shipped package is clean.

**Recommendation:** Reject symlinks (`entry.isSymbolicLink()`) in runtime folders during packaging and validation, or dereference with an explicit inside-package target check. Add a release regression that creates a temp symlink and expects failure, and clean the test symlink from a temp fixture rather than the repository tree.

### 2. [Medium] Manifest policy check misses keys that widen extension reach or weaken CSP

**Evidence**

- `manifestPolicyProblems` (`scripts/checks-lib.mjs:307-338`) checks only `permissions`, `optional_permissions`, `host_permissions`, `optional_host_permissions`, and `content_scripts`. It does not inspect `web_accessible_resources`, `externally_connectable`, `devtools_page`, `chrome_url_overrides`, `side_panel`, or `content_security_policy`.
- Direct helper probes with the current allowed base manifest returned `[]` (no problems) for all of these:
  - `web_accessible_resources: [{ resources: ['*'], matches: ['<all_urls>'] }]`
  - `externally_connectable: { matches: ['*://*/*'] }`
  - `devtools_page: 'apps/extension/popup.html'`
  - `chrome_url_overrides: { newtab: 'index.html' }`
  - `side_panel: { default_path: 'apps/extension/popup.html' }`
  - `content_security_policy: { extension_pages: "default-src *; script-src * 'unsafe-eval'" }`
- `scripts/check.mjs:43`, `scripts/package-extension.mjs:84`, and `eval/release.mjs:97` all rely on this helper as the manifest privacy gate. A future manifest edit adding external messaging or resource exposure, or loosening CSP to remote/eval scripts, would pass check and release.

**Impact:** The automated privacy boundary is narrower than the extension's real privilege surface. The current manifest is safe; the gate does not protect that state against several high-impact manifest changes.

**Recommendation:** Extend `manifestPolicyProblems` with an explicit allowlist of manifest keys or checks for these keys. Reject external/non-empty host matches in `web_accessible_resources` and `externally_connectable`, reject unexpected pages such as `devtools_page`, and require CSP `script-src 'self'` with no remote or `unsafe-eval` sources. Add helper and release regressions.

### 3. [Medium-Low] Computed dynamic imports are silently ignored by the runtime import policy

**Evidence**

- `moduleImports` (`scripts/checks-lib.mjs:224-286`) records only static imports/re-exports, literal or no-substitution-template dynamic imports, and `new URL(..., import.meta.url)`. If the argument to `import()` is not a static literal, it returns nothing.
- Direct probes:
  - `moduleImports('const p = "./x.mjs"; import(p);')` -> `[]`, `disallowedRuntimeImports(...)` -> `[]`.
  - `moduleImports('const p = "https://evil.example/x.js"; await import(p);')` -> `[]`, `disallowedRuntimeImports(...)` -> `[]`.
- The runtime policy in `scripts/check.mjs:108-114`, `scripts/package-extension.mjs:148`, and `eval/release.mjs:113` treats an empty disallowed list as success. The web app has no response CSP header in `scripts/serve.mjs`, so a future runtime module with a computed remote import would not be blocked by the static check.

**Impact:** The documented "runtime modules must use relative imports" rule is not fail-closed. A computed specifier can hide a remote, bare, or data import from all three checks. This is a tooling policy gap, not a current product defect.

**Recommendation:** For runtime modules, fail on dynamic `import()` arguments that are not static specifiers, or add an explicit allowlist for the few computed imports the project intends to support. Add tests for variable and template-expression specifiers.

### 4. [Low] Preview server accepts malformed bracketed Host headers as loopback

**Evidence**

- `scripts/serve.mjs:34-42`: when a Host value starts with `[`, `hostKey` returns everything through the first `]` without checking the remaining text or validating the IPv6 literal. `Host: [::1]evil.com` becomes `[::1]`.
- Raw TCP probes against `HOST=127.0.0.1` with `PORT=0` returned:
  - `Host: [::1]evil.com` -> `HTTP/1.1 200 OK`
  - `Host: [::1]evil.com:80` -> `HTTP/1.1 200 OK`
  - `Host: localhost` -> 200; `Host: localhost evil` -> 403; foreign host -> 403.
- `eval/release.mjs` tests normal loopback and foreign hosts but not malformed bracketed hosts.

**Impact:** The Host allowlist accepts a Host header value that is not a loopback authority. Browsers normally do not construct such a Host, so this is not a direct browser rebinding path, but it is a parser correctness bug and a false acceptance in the preview security check.

**Recommendation:** Validate the bracket remainder as either empty or `:digits`, and validate the inside as a bracketed IPv6 address; reject anything else with 403. Add raw/HTTP regressions for `[::1]evil.com` and `[::1]:80`.

### 5. [Low] Three legacy regression scripts can pass vacuously

**Evidence**

- `eval/interstitial.mjs:14-15`: if the interstitial row is missing, the script prints `interstitial skipped at capture (ok)` and exits 0. A regression that drops the row instead of marking it failed stays green.
- `eval/privacy.mjs:4-5`: checks only `/SECRET123|a@b.com/.test(r.reopenUrl)` when `r` and `r.reopenUrl` are truthy. It does not assert that a sensitive row is handled safely in `r.url`, `r.title`, or a null/redacted result.
- `eval/dedup.mjs:17-18`: only checks `loose.ids.length !== 1` when a loose group exists. If deduplication or grouping drops the group or drops rows, the script can still print `dedup check passed`.
- These scripts are part of `npm run test:regression` and `npm test`, so a green gate does not guarantee these specific behaviors.

**Impact:** The 16-script gate is weaker than its count suggests for three legacy checks. Newer round-4 regression scripts cover many adjacent cases, but these files still contain false-pass paths.

**Recommendation:** Make expected outcomes explicit: interstitial must produce exactly one failed row with no reopen URL; privacy must assert either a safe base URL or a redacted result and must not contain secrets in any returned field; dedup must assert the exact deduplicated event/group counts.

### 6. [Low, architecture] Core package depends upward on an extension app module

**Evidence**

- `packages/core/day.mjs:1` imports `researchAddress`, `sanitizeProjectUrl`, `cleanText`, and `isInterstitial` from `../../apps/extension/projects-capture.mjs`.
- `packages/core/map-file.mjs:1` imports `researchAddress` and `cleanText` from the same extension app module.
- `apps/extension/projects-capture.mjs` is also imported by `apps/extension/store.mjs` and extension tests. The `packages/core` layer therefore depends on `apps/extension`, inverting the intended package/app direction.

**Impact:** Core analysis and backup code cannot be reused or tested without the extension app folder. Capture/privacy policy changes in the extension directly change core behavior, and future extraction or packaging of core is harder. This is an architectural weakness, not a current runtime failure.

**Recommendation:** Move shared address sanitization, capture text cleanup, and `researchAddress` into a core module (for example `packages/core/urls.mjs`), make the extension import it, and keep only browser/Chrome-specific logic under `apps/extension`.

## Verified working areas

- The default green gate passes: syntax/import/HTML/JSON/manifest/model checks, extension checks, held-out 25/0, all 16 regression scripts, and release checks.
- Development benchmark baseline is unchanged at 121 total / 21 failed / 100 passed; `strictPass` 97 and `groupCountOk` 109.
- Held-out legacy result is 25/0 with `strictFailed 1` and `missing 1` (`academic-transformers`); the strict metric is reported accurately.
- Default packaging produces 44 runtime files (8.14 MB), no hidden/development/log/secret content, manifest version matching `package.json`, and all 7 manifest assets.
- The current manifest passes the existing policy helper: only `storage`, `tabs`, and `alarms`, optional `history`, no host permissions or content scripts.
- Preview server normal checks pass: `PORT=0` reports the real port; runtime paths return 200; blocked and traversal paths return 404; symlink escape returns 403; `POST /` returns 405; foreign Host returns 403; loopback Host returns 200.
- Local documentation links resolve (33/33), and documentation matches observed command outputs for the tested claims.
- `eval/release.mjs` builds in a unique hidden `dist/.release-*` folder and removes it; CI has one package build through `npm test` and keeps the development benchmark non-blocking.

## Unverified areas

- Real Chrome extension runtime: service worker lifecycle, alarms, `chrome.storage` quota/session behavior, popup/welcome/Projects rendering, permission prompts, and extension packaging behavior in Chrome. No Chromium binary is available.
- GitHub Actions CI and Node.js 20 were not run locally. Local checks used Node v24.22.1 and npm 11.19.1.
- Browser visual layout, modal focus, touch gestures, and IndexedDB UI behavior were not executed here.
- Performance timings vary with host load; no threshold is defined.
