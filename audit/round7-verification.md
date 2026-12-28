# Thread Round 7 Independent Verification

Scope: round-7 audits at `be3494b` and fix commits through `99526f9` on branch `freebuff/53da34a7453332e17f8f4e82`. Fresh independent verifiers reviewed the integrated changes without implementation ownership. Verification used Node v24.22.1 and npm 11.19.1. No Chromium or Chrome binary was available, so real browser and extension runtime behavior was not executed.

## Independent passes

- **Integrated fix and edge verifier:** reviewed all round-7 audit findings and changed files with focused checks and targeted probes. It confirmed capture host google/docs/fragment policy, extension stored-event/settings/session/revision fixes, core rule/clustering/backup/insights/timestamp fixes, UI erase/limits/dense/normalization/question fixes, and reliability CSP/HTML/containment/scorer/scanner/server fixes. It found one medium-low scanner gap: a valid dynamic import followed by an ASI block (`import('https://evil.example/x.js')\n{ ... }`) was mistaken for an object/class method and passed import checks. It also noted the low-impact tradeoff that rich-off cleanup clears all session tab/pending records, including safe basic records.
- **Serialized delivery verifier:** ran `npm test`, the development runner, held-out runner, direct package build, and confirmed preview-server checks were covered by release. All gates passed; package 46 files and the expected worktree scope were confirmed.
- **Follow-up verifier at `67e6557`:** confirmed ASI-block dynamic imports now fail closed, computed/remote dynamic imports still fail, and the rich-off transition guard is correct. It found a false positive for valid multiline methods named `import()` in object and class bodies.
- **Final correction:** commit `99526f9` replaced the newline shortcut with brace-context detection and added regressions for multiline methods, class static blocks, method-body ASI blocks, and remote/computed imports. A fresh final verifier at `99526f9` confirmed 6 same-line/multiline/async/generator/static/getter/setter `import()` method forms allowed and 8 ASI-block dynamic import cases failed closed across top-level, function/block/method bodies, class static blocks, and object methods, with 18 additional allowed/blocked probes and no remaining false positive or false negative. Final focused rechecks passed tooling, extension, check, and release gates.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `npm test` | Exit 0. `check passed: 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed; `release checks passed: package 46 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100; `strictPass 99`; `groupCountOk 112`; 0 invariant failures. |
| `node eval/runner-heldout.mjs` | Exit 0. `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers strictCov 0.50 missing 1 loose 1 det 1.00 grp 1 / 1`. |
| `node eval/core-regressions.mjs` | Exit 0; 49 checks passed. |
| `node eval/ui-regressions.mjs` | Exit 0; UI regressions passed, including erase, limits, dense guidance, normalization parity, sorting, backup metadata, and question helper checks. |
| `node eval/extension.mjs` | Exit 0; extension checks passed, including stored-event validation, atomic settings, rich-off session cleanup, saved-map contract edges, invalid revisions, and capture policy cases. |
| `node eval/tooling-regressions.mjs` | Exit 0; tooling regressions passed, including duplicate/empty CSP, unquoted/commented HTML assets, escaping imports/assets, `import()` method contexts, ASI-block rejection, and manifest fixtures. |
| `node eval/adversarial.mjs` | Exit 0; `adversarial OK ... scenarios= 121`, including failed-row scorer ownership checks. |
| `node scripts/check.mjs` | Exit 0; 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK. |
| `node eval/release.mjs` | Exit 0; package 46 files, server allowlist, methods, Host policy, and symlinked public-root fixture checks passed. |
| `node eval/privacy.mjs`, `node eval/keyboard.mjs` | Exit 0; privacy check passed; keyboard check passed with groups 1. |
| `node scripts/package-extension.mjs` | Exit 0; `dist/thread-extension` built with 46 files, 8.18 MB, 7 manifest assets, 29,528 model tokens, 47 local imports, 11 HTML assets, `LICENSE` included; 0 symlinks, hidden, development, log, markdown, or forbidden entries. `dist/` is ignored. |

## Test integrity

- Development benchmark scenarios and thresholds are unchanged. The legacy baseline remains 121 total / 21 failed / 100 passed; `strictPass` improved 97 to 99, `groupCountOk` improved 110 to 112, with 0 ownership-invariant failures.
- Held-out scenario data is unchanged. The legacy 25/0 rule and `strictFailed 1` / `missing 1` (`academic-transformers`) are preserved.
- Core regressions grew from 43 to 49 checks. UI regressions grew to 33 check definitions. Extension, tooling, adversarial, and release checks gained probes for round-7 privacy hosts and docs, stored revalidation, rich-off session cleanup, atomic settings, saved-map parity, backup metadata, dense navigation, erase/limits, CSP duplicates, HTML comments/unquoted assets, repository containment, failed-row scoring, import-method/ASI scanning, and symlinked public roots.
- No product threshold, privacy allowlist assertion, scenario, or existing regression assertion was weakened; only the new docs-checkout allow and map-contract expectations were added/updated for the agreed policy.

## Round-7 findings confirmed fixed

- **Capture:** private account/billing/payroll/HR/member/VPN/order/invoice hosts blocked; localdomain and home.arpa rejected; public Google product roots allowed while search roots stay redacted; docs payments/billing/orders/dashboards/checkout allowed while credential actions and non-docs sensitive paths stay blocked; safe generic anchors keep the clean base page while sensitive/unknown fragments and unknown queries stay withheld; docs sections and product variants remain intact.
- **Extension:** malformed/duplicate stored rows dropped while valid legacy rows remain; title updates affect one unique row; rich-off settings clear rich session state; invalid host batches leave settings and onboarding unchanged; welcome/popup/Projects show rejected or over-limit details; saved maps reject failed references, multiple expanded branches, loose notes, and normalize invalid revisions.
- **Core:** explicit rules keep SQLite and keyboard pages together and attach matching queries; transfer pages cluster across institutions while Wikipedia detours stay loose; backups round-trip sources and demo; restore drops failed references and clamps expanded branches; insights are order-independent; malformed/coerced times are rejected.
- **UI:** erase tolerates unavailable IndexedDB and clears the active saved map; note/theme/link limits and web save guard work; dense hint is visible and fit/locate guidance works; normalization rejects non-boolean failed flags and loose notes, sorts events, drops failed references, preserves metadata, normalizes revisions, and shares question precedence/targets.
- **Reliability and tooling:** duplicate CSP directives/tokens rejected; HTML comments skipped and unquoted assets scanned; check/package/release enforce repository containment; failed backup rows may be unowned by scorer while invalid ownership still fails; object/class `import()` methods including multiline forms pass while ASI-block, computed, and remote dynamic imports fail closed; symlinked public roots and index files escaping the repository are rejected.

## Remaining gaps

- Real Chrome service-worker lifecycle, alarms, `chrome.storage` quota and session behavior, popup, welcome, Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus behavior, hash navigation, and visual layout were not executed. No browser-runtime or visual claim is verified.
- GitHub Actions CI and Node 20 were not run locally. Local checks used Node v24.22.1 and npm 11.19.1.
- The development benchmark remains red with its documented 21 failures. `sqlite-debugging` still has a contradictory scenario expected group count and remains strict-false despite the grouping fix; the scenario was not changed.
- Rich-off session cleanup clears all tab/pending records when switching from rich on to off; preserving safe basic session records remains future work.
- Root historical notes and old result JSON files remain documentation debt; CI hardening, drag-and-drop import, per-visit delete, and browser DOM tests remain future work.
- Performance was not rerun in round 7, and no speed claim is made.
