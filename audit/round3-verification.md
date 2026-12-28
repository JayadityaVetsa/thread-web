# Thread Round 3 Independent Verification

Scope: round-3 audits at `e147e1d` and fix commits through `b01a7d3` on branch `freebuff/53da34a7453332e17f8f4e82`. Fresh independent verifiers reviewed the changes without implementation ownership. Verification used Node v24.22.1 and npm 11.19.1. No Chromium or Chrome binary was available, so real browser and extension runtime behavior was not executed.

## Independent passes

- First pass at `2462ed8` (after the four initial round-3 fix commits): `npm test` passed, the development benchmark stayed at 121 total / 21 failed / 100 passed, and package and preview server checks passed. The pass found nine remaining defects in merge limits, connection evidence, private path coverage, map save/restore invariants, overlap references, save rollback, history errors, destructive dialog focus, and capture error clearing.
- Second pass at `b01a7d3` (after commits `5ad393c`, `88796bc`, and `b01a7d3`): all serialized gates passed. Independent node probes confirmed each prior finding is fixed and found no new regression.
- One first-pass `npm test` run failed because two verification commands built the shared `dist/thread-extension` folder at the same time. A serial rerun passed, and the second pass ran gates serially.

## Commands and observed results at b01a7d3

| Check | Observed result |
| --- | --- |
| `git rev-parse --short HEAD` | `b01a7d3` |
| `npm test` | Exit 0. `check passed: 52 modules, 117 local imports, 11 HTML assets, 2 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0`; all regression scripts passed (`core regressions passed: 16`, `ui regressions passed`); `release checks passed: package 44 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100, 121 results. Extra metrics: `strictPass` 97, `groupCountOk` 109. |
| `node eval/perf.mjs` | Exit 0, no threshold. N=2000 varied 2751.7 ms; N=2000 shared vocabulary 5924.1 ms; N=2000 search-heavy 7393.2 ms. |
| `node scripts/package-extension.mjs` | Exit 0. `dist/thread-extension`: 44 files, 8.12 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included. |
| `node eval/release.mjs` | Exit 0; package contents and preview server path, method, null-byte, traversal, and Host rules passed. |
| Focused checks | `node eval/extension.mjs`, `node eval/core-regressions.mjs`, `node eval/ui-regressions.mjs`, and `node eval/keyboard.mjs` exited 0. |

## Test integrity

- `eval/scenarios.mjs` and `eval/runner-heldout.mjs` are unchanged.
- The development benchmark scorer now lives in one exported function used by `eval/adversarial.mjs`; the legacy pass rule, scenarios, and thresholds are unchanged.
- New tests are stronger checks for section and fact limits, target-theme connection evidence, private routes, ownership and failed-row invariants, overlap reference repair, rollback warning clearing, `DOMException` history errors, nested metadata, and destructive focus.
- Two expectations changed to match intentional round-3 rules: overlap repair keeps one owner, and merged next-question references keep event IDs only.

## Round-3 findings confirmed fixed

- **Map limits:** merging two 70-section, 40-fact themes gave 100 sections, 50 facts, 50 options, 50 findings, and 20 connections, and the merged map restored from backup. The section limit and legacy trimming pass.
- **Connection evidence:** an "answers" connection with a source page in the target theme keeps `{other, sourceIds}`; missing references are removed.
- **Privacy:** portal, hospital, clinic, pharmacy, refill, and bank-host routes return no safe address in basic and rich mode. Public education transfer links stay accepted, and the transfer benchmark scenario keeps all rows.
- **Saved map invariants:** normalization moves failed rows out of themes and adds unowned usable pages to a reading list; save validation rejects unowned usable events, failed rows in themes, and over-limit nested lists. Repaired maps restore from backup.
- **Overlap repair:** links, hidden pairs, expanded themes, steps, positions, and connection targets are remapped or dropped without failing an old map.
- **Save and history behavior:** local save rollback clears the warning; a history `DOMException` includes both the original error and remaining-permission warning.
- **Focus and capture errors:** destructive dialogs focus the close button; maintenance keeps a capture error until a write succeeds.
- **Release and tooling:** package validation, shared static checks, adversarial scorer tests, Host/method/path checks, and CI package build pass. The preview server rejects foreign Host headers on loopback and honors `ALLOWED_HOSTS`.

## Remaining gaps

- Real Chrome service worker startup, Chrome 109 alarm callbacks, `chrome.storage.session` behavior, popup and Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus behavior, and visual layout were not executed. No visual or browser-runtime claim is verified.
- GitHub Actions CI and Node 20 were not run locally. Local checks used Node 24.22.1.
- The shared `dist/thread-extension` folder can collide when two package or release commands run at the same time in one workspace. Serial runs pass.
- The development benchmark remains red with its documented 21 failures. The new quality metrics are reported but do not change the legacy pass rule.
