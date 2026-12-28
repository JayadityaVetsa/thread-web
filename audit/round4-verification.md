# Thread Round 4 Independent Verification

Scope: round-4 audits at `f936b89` and fix commits through `d01d9de` on branch `freebuff/53da34a7453332e17f8f4e82`. Fresh independent verifiers reviewed the changes without implementation ownership. Verification used Node v24.22.1 and npm 11.19.1. No Chromium or Chrome binary was available, so real browser and extension runtime behavior was not executed.

## Independent passes

- First pass at `8389f9d` (after `61da15c`, `f3ca276`, `4b49a57`, `8389f9d`): full gates passed and baselines held. Verifiers found public article capture regressions, remaining analyze/restore mismatches, incomplete legacy option support, malformed library records still readable, and scanner edge cases. Follow-ups `08a39c6` to `6fc1a71` fixed them with regressions.
- Second pass at `6fc1a71`: focused checks and 146-scenario round-trip passed. Verifiers found a path allowlist range regression, URL-less event contract gaps, a `withheldRule` settings-topic mismatch, parenthesized import and regex tokenizer gaps, dangling punctuation in pasted titles, and raw/normalized library step counts. Follow-ups `7496a6a` to `a5d62f9` fixed them.
- Third pass at `a5d62f9`: serialized delivery gates and independent probes passed. One verifier found whitespace and uppercase-scheme HTTPS URLs still passed save validation but failed backup restore. Commit `d01d9de` requires canonical `URL.href` equality in both validators and adds regressions.
- Final follow-up check after `d01d9de`: `npm test`, the development benchmark, held-out runner, 146-scenario round-trip probe, packaging, and canonical URL probes passed. Delivery gates ran serially; no concurrent package builds used `dist/`.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `npm test` after `d01d9de` | Exit 0. `check passed: 53 modules, 120 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed; `release checks passed: package 44 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100; extra metrics `strictPass` 97 and `groupCountOk` 109. |
| `node eval/runner-heldout.mjs` | Exit 0. `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers strictCov 0.50 missing 1 loose 1 det 1.00 grp 1 / 1`. |
| `node eval/core-regressions.mjs` | Exit 0, 24 checks passed. |
| `node eval/ui-regressions.mjs` | Exit 0, UI regressions passed. |
| `node eval/extension.mjs` | Exit 0, extension checks passed. |
| `node eval/tooling-regressions.mjs` | Exit 0, tooling regressions passed. |
| `node eval/perf.mjs` | Exit 0, no threshold. N=50 `analyzeDay` 36.1 ms; N=100 16.1 ms; N=500 143.6 ms; N=1000 488.6 ms; N=2000 varied 2278.1 ms; N=2000 shared vocabulary 4098.3 ms; N=2000 search-heavy 6280.9 ms. |
| Scenario round-trip probe | 146/146 scenarios (121 development, 25 held-out) passed raw `validSavedMap`, `normalizeStoredMap`, normalized `validSavedMap`, `mapFile`, and `restoreMap` with 0 failures. |
| `node scripts/package-extension.mjs` | Exit 0. 44 files, 8.14 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included. Top level: `LICENSE, apps, index.html, manifest.json, models, packages`. No hidden, dev, log, markdown, or secret content. |
| Server probe at `a5d62f9` | `PORT=0` logged `http://127.0.0.1:35921 bound_port 35921`; `/`, `/apps/day/x.js`, `/models/target.txt` returned 200; `/README.md`, traversal paths returned 404; symlink escape returned 403; `POST /` returned 405; `HEAD /` returned 200; foreign `Host` returned 403; `Host: localhost` returned 200. |
| Canonical URL probe after `d01d9de` | Trailing space, leading space, uppercase scheme, and newline URLs return false in `validSavedMap` and fail normalization; canonical HTTPS and percent-encoded Unicode URLs pass. |

## Test integrity

- Development benchmark scenarios and thresholds are unchanged. The baseline remains 121 total / 21 failed / 100 passed.
- Held-out scenario data is unchanged. The legacy 25/0 rule is preserved; strict and missing metrics are reported separately.
- New tests are stronger checks for capture allow/block cases, encoded path attacks, shared limits, event URL shapes, duplicate references, legacy options, malformed library entries, normalized library views, pasted titles, tokenizer edge cases, preview symlink safety, and manifest policy.
- One intentional expectation changed in round 4: `chat-docs/guide` is now blocked because only real `docs` segments or `docs.` hosts grant a docs exemption. `/docs/guide` remains allowed.

## Round-4 findings confirmed fixed

- **Privacy and capture:** public `/wiki/Bank`, `/wiki/Console`, `/blog/console`, and `/u/how-to-vote` return safe addresses; root `/bank`, `/console`, `/u/alice`, `/members/alice`, `/people/alice`, `/chat/docs/...`, and `/chat-docs/...` are blocked; `/docs/chat/...` stays allowed; encoded and double-encoded punctuation/separators are rejected; semicolon paths are allowed; `withheldRule` and `sanitizeProjectUrl` agree on docs `_settings` topics.
- **Core analysis:** `analyzeDay` rejects HTTP, credential, private, whitespace, uppercase-scheme, non-canonical, missing-URL, null/boolean-time, unsafe-ID, and invalid failed rows; failed rows from `readDay` still analyze and restore; long correction metadata is capped; `recap.options` restores; pasted link titles clean wrappers and dangling punctuation.
- **Map invariants:** valid, normalized, and restored maps use the same limits and namespaces; duplicate reference lists are rejected; usable URL-only events work; failed rows require a base URL and normalize to a null reopen URL; malformed library records show unavailable while repairable overlap maps stay readable; merged connections remap; the last usable page is protected.
- **UI:** provider error messages clear on recovery; capture settings avoid unchanged event writes; page rename, options/facts/sections/search, `recap.question` step fallback, all-days preview, and normalized library/home pending steps are wired.
- **Tooling and release:** tokenizer handles templates, template expressions, parenthesized static imports, regex after control blocks and `for await`/`default`, property import calls, and postfix division; import/manifest checks pass; release builds a unique temporary package and removes it; preview server blocks traversal and symlink escapes and supports `PORT=0`; CI removes the duplicate package build.

## Remaining gaps

- Real Chrome service worker startup, alarms, `chrome.storage` quota/session behavior, popup, welcome, Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus behavior, and visual layout were not executed. No visual or browser-runtime claim is verified.
- GitHub Actions CI and Node 20 were not run locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The tokenizer remains a heuristic rather than a full JavaScript parser, so unusual future syntax may need explicit handling.
- The development benchmark remains red with its documented 21 failures. The quality metrics are reported but do not change the legacy pass rule.
