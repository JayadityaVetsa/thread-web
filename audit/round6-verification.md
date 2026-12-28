# Thread Round 6 Independent Verification

Scope: round-6 audits at `f1616cc` (based on `941657d`) and fix commits through `4c6e5ce` on branch `freebuff/53da34a7453332e17f8f4e82`. Fresh independent verifiers reviewed the changes without implementation ownership. Verification used Node v24.22.1 and npm 11.19.1. No Chromium or Chrome binary was available, so real browser and extension runtime behavior was not executed.

## Independent passes

- First pass at `dc6f7f9` (after `f29b05c`, `184fd70`, `54414c9`, `c2252c5`, `dc73de6`, `dc6f7f9`): three fresh verifiers reviewed capture/core/extension, UI/tooling, and serialized delivery gates. Full gates passed and baselines held. Verifiers found remaining defects: live Google dashboards and LinkedIn feed/legacy profile routes; overbroad Groups/Sites and generic messaging blocks; a `withheldRule` mismatch for SQLite transaction docs; `readableAddress` skipping URL-only events; recapture dropping trail parents; `srcset` data URLs splitting; CSS comments treated as assets; anchor navigation links treated as assets; and dense layout overlap risk without a List hint.
- Follow-up commits `6d0fc8b`, `3a1b0cf`, and `df1f2c4` fixed those issues with regressions. A fresh verifier at `df1f2c4` found that spring movement could still overlap grid nodes on linked dense maps. Commit `4c6e5ce` skips springs and expanded collision in grid mode. A final verifier at `4c6e5ce` built 400-node and 2,000-node geometry probes (mixed and all-theme nodes) with high-degree springs and expanded state; both produced 0 overlaps, including padding.
- Delivery gates ran serially; no concurrent package builds used `dist/`.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `npm test` at `4c6e5ce` | Exit 0. `check passed: 55 modules, 134 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed (43 core checks, 28 UI checks, tooling and adversarial checks); `release checks passed: package 46 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` at `4c6e5ce` | Exit 1 as expected. Total 121, failed 21, passed 100; `strictPass` 97; `groupCountOk` 110; 0 scenarios reported invariant problems. |
| `node eval/runner-heldout.mjs` at `4c6e5ce` | Exit 0. `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers strictCov 0.50 missing 1 loose 1 det 1.00 grp 1 / 1`. |
| `node eval/core-regressions.mjs` | Exit 0, 43 checks passed. |
| `node eval/ui-regressions.mjs` | Exit 0, 28 checks passed. |
| `node eval/extension.mjs` | Exit 0, extension checks passed, including fake-Chrome worker probes for recapture, stale titles, revisioned delete, malformed state, and retention. |
| `node eval/tooling-regressions.mjs` | Exit 0, tooling regressions passed, including manifest/CSP allowlist, concrete import, HTML/CSS asset, package syntax, symlink, and scorer-invariant fixtures. |
| `node eval/adversarial.mjs` | Exit 0; ownership-invariant detection reported with 121 scenarios. |
| `node scripts/check.mjs` at `4c6e5ce` | Exit 0; 55 modules, 134 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK. |
| 146-scenario round-trip probe at `df1f2c4` | 146/146 development and held-out scenarios passed validation, normalization, save validation, export, and restore with 0 failures. |
| `node scripts/package-extension.mjs` at `df1f2c4` | Exit 0. 46 files, 8.17 MB, 7 manifest assets, 29,528 model tokens, 47 local imports, 11 HTML assets, `LICENSE` included. Top level: `LICENSE, apps, index.html, manifest.json, models, packages`. Included `apps/shared/extension-ui.mjs` and `packages/core/capture.mjs`; 46 regular files, 0 symlinks, 0 hidden/dev/log/markdown/eval/audit/scripts files, 0 secret-pattern hits. |
| Server probe at `df1f2c4` | 31/31 checks passed; `PORT=0` bound port `45221`. `/`, `popup.html`, `projects.html`, and `welcome.html` returned 200 with strict CSP containing `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `nosniff`; runtime assets returned 200 with security headers; blocked/traversal paths returned 404; symlink escape returned 403; `POST` returned 405 with `allow: GET, HEAD`; `HEAD` returned 200 with empty body; `localhost`, `127.0.0.1`, and valid `[::1]:port` returned 200; foreign Host and malformed bracketed Host values returned 403. |
| `node eval/perf.mjs` at `df1f2c4` | Exit 0, no threshold. N=2000 varied 56.8 s, shared-vocabulary 70.0 s, search-heavy 13.5 s under shared load. Earlier run at `dc6f7f9` gave about 55.3 s, 58.7 s, and 7.3 s. Timings are noisy; no speed claim is made. |
| Dense grid geometry probe at `4c6e5ce` | 400-node and 2,000-node grids, mixed and all-theme, with high-degree springs and expanded state: 0 overlaps including padding; dense mode skips springs and expanded collision. |
| Targeted follow-up probes | Additional Google dashboard hosts and LinkedIn feed/pub routes blocked with `account`; public Groups/Sites, generic messaging articles, docs auth pages allowed; credential paths blocked; SQLite transaction docs allowed and classified clean; URL-only `readableAddress` works; recapture keeps same-tab trail parent; `srcset` data URLs and anchor links handled; CSS comments ignored. |

## Test integrity

- Development benchmark scenarios and thresholds are unchanged. The baseline remains 121 total / 21 failed / 100 passed; `strictPass` 97, `groupCountOk` 110, and 0 ownership-invariant failures.
- Held-out scenario data is unchanged. The legacy 25/0 rule is preserved; `strictFailed 1` and `missing 1` remain reported for `academic-transformers`.
- Core regressions grew from 35 to 43 checks; UI regressions grew from 25 to 28 checks. Extension, tooling, adversarial, and release checks gained probes for new privacy hosts/docs, stored revalidation, interstitial recapture and trail parents, stale titles, strict map validation, revisioned delete, manifest/CSP policy, concrete imports/assets, package syntax/symlinks, scorer ownership invariants, held-out no-reuse, and server security headers.
- No product threshold, privacy allowlist assertion, or benchmark scenario was weakened.
- Independent verifiers found the dense-grid spring overlap after the first grid fix; it was fixed before completion and re-probed.

## Round-6 findings confirmed fixed

- **Privacy and capture:** Additional Google private services/dashboards and LinkedIn profile/messaging/feed/pub routes are blocked; profile routes require a public article signal; public docs auth/OAuth/account/profile topics are allowed while credential actions remain blocked; public Groups/Sites and general messaging articles stay allowed; SQLite transaction docs classify consistently; stored basic and rich events are revalidated under current policy; interstitial recapture works in both orders and preserves trail parents; stale titles cannot overwrite another page; saved-map URLs/times/IDs/self-parents are strict; `retain` sorts before the cap; revisioned serialized delete rejects conflicts; Projects errors and host validation are accessible.
- **Core analysis:** Shared capture module and canonical URL helper; reopenUrl-only and untitled URL-only events work in merge review, address labeling, search context, and pasted lists; analysis is input-order deterministic; reading-list group IDs are unique; manual research projects stay separate and keep titles; array assignment corrections are order-independent; missing encoders are tolerated; malformed descriptions/headings are dropped; scorer ownership invariants and held-out no-reuse/main guard hold.
- **UI:** Erase/reset use revisioned serialized delete with conflict handling; stale async completions cannot replace dialogs or the conflict screen; save failures show the real reason, preserve warnings, and guard unload; map normalization enforces URL/time/`loose`/note-alias/expanded contracts; IME Enter, My maps Enter, empty Find, question precedence, merge target visibility, focus restoration, and pinch rebasing are fixed; dense maps use a non-overlapping grid with a List hint.
- **Reliability and tooling:** Required strict manifest CSP and allowlisted keys; concrete relative imports and HTML/CSS assets including `srcset`, inline styles, CSS `url()`/`@import`, comment stripping, data URL handling, and remote rejection; standalone package syntax and symlinked `models` checks; preview HTML security headers; scorer ownership invariants; held-out per-scenario matching and main guard.

## Remaining gaps

- Real Chrome service worker startup, alarms, `chrome.storage` quota/session behavior, popup, welcome, Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus behavior, hash navigation, and visual layout were not executed. No browser-runtime or visual claim is verified.
- GitHub Actions CI and Node 20 were not run locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The development benchmark remains red with its documented 21 failures. The quality metrics are reported but do not change the legacy pass rule.
- Root historical notes and old result JSON files remain as documentation debt; CI hardening, drag-and-drop import, per-visit delete, and browser DOM tests remain future work.
- Performance has no threshold and timings vary with host load; no speed claim is made.
