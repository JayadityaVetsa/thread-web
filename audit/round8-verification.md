# Thread Round 8 Independent Verification

Scope: round-8 audits at `effb829` and implementation commits through `dfebbf5` on branch `freebuff/53da34a7453332e17f8f4e82`. Fresh independent agents audited the code at `494df61`, and fresh verifiers reviewed the fixes without implementation ownership. Local checks used Node v24.22.1 and npm 11.19.1. No Chromium or Chrome binary was available, so real browser and extension runtime behavior was not executed.

## Independent passes

- **Audit pass:** four fresh read-only audit agents covered the extension, core, UI, and reliability/tooling areas. They wrote [round8-extension.md](round8-extension.md), [round8-core.md](round8-core.md), [round8-ui.md](round8-ui.md), and [round8-reliability.md](round8-reliability.md) with probe outputs and unverified limits.
- **Initial fix verifiers:** three fresh verifiers reviewed the integrated fixes against the audit reports. They confirmed the main fixes and baselines. They found residual defects:
  - generic `dashboard`/`dash`/`console` hosts and additional health member portals were still captured;
  - all-uppercase compound private paths bypassed token matching;
  - non-Wikimedia `hr.*` language subdomains stayed blocked (accepted conservative tradeoff);
  - a minimal map accepted by `validSavedMap` failed backup restore when optional arrays were omitted;
  - `restoreMap` accepted numeric-string or null times when backup times matched;
  - restored reference aliases were unioned into both fields, causing normalization drift;
  - optional computed `import.meta?.['url']` and `.href` chain asset forms were missed;
  - inline SVG `image xlink:href` assets were not scanned.
- **Follow-up fixes:** capture word splitting and dashboard/member rules were extended; restore optional arrays and event time types were made strict; reference aliases stay separate and normalize idempotently; optional `import.meta` forms and SVG references are scanned; regressions were added.
- **Final follow-up verifier:** a fresh verifier rechecked the residual fixes with independent probes and ran the serialized full gate, development runner, and held-out runner. It confirmed all fixes and baselines with no blocking defect.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `npm test` | Exit 0. `check passed: 55 modules, 145 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed; `release checks passed: package 46 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100; `strictPass 99`; `groupCountOk 112`; 0 invariant failures. |
| `node eval/runner-heldout.mjs` | Exit 0. `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers strictCov 0.50 missing 1 loose 1 det 1.00 grp 1 / 1`. |
| `node scripts/check.mjs` | Exit 0; 55 modules, 145 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK. |
| `node eval/core-regressions.mjs` | Exit 0; 55 checks passed. |
| `node eval/ui-regressions.mjs` | Exit 0; UI regressions passed, including 39 check definitions. |
| `node eval/extension.mjs` | Exit 0; extension checks passed, including strict settings, session scrub fail-closed paths, title identity, interstitial parents, and connection targets. |
| `node eval/tooling-regressions.mjs` | Exit 0; tooling regressions passed, including output-ancestor symlink fixtures, HTML comment/attribute/SVG cases, optional `import.meta` forms, manifest policy, ESM syntax, and zero time offsets. |
| `node eval/adversarial.mjs` | Exit 0; `adversarial OK ... scenarios= 121`, including the wrong-group-count-only strict assertion. |
| `node eval/release.mjs` | Exit 0; package 46 files, server allowlist, methods, Host policy, and release checks passed. |
| Independent temp-fixture probes | Confirmed symlinked `dist`/nested output ancestors exit non-zero and leave outside sentinels untouched; minimal maps restore; invalid time types fail with the friendly map error; alias round-trips normalize idempotently; private allow/block matrix passes; scanner edge forms pass. |

## Test integrity

- Development benchmark scenarios and thresholds are unchanged. The legacy baseline remains 121 total / 21 failed / 100 passed; `strictPass` remains 99, `groupCountOk` remains 112, with 0 ownership-invariant failures.
- Held-out scenario data is unchanged. The legacy 25/0 rule and `strictFailed 1` / `missing 1` (`academic-transformers`) are preserved.
- Core regressions grew from 49 to 55 checks. UI regressions grew from 33 to 39 check definitions. Extension, tooling, adversarial, and release checks gained probes for round-8 privacy names, session cleanup, strict settings, title identity, interstitial parents, connection targets, alias/tabId round-trips, minimal maps, event time types, hidden/expanded guards, symlinked output paths, HTML comment/attribute/SVG scanning, optional `import.meta` forms, manifest required fields, explicit ESM syntax checking, zero time offsets, and wrong group counts.
- No product threshold, privacy allowlist assertion, scenario, or existing regression assertion was weakened; legacy test fixtures only gained the new non-self connection-target rule.

## Round-8 findings confirmed fixed

- **Capture:** camel-case, digit, separator, and compound private names blocked; watch/purchase history, saved lists, travel, favorites, file dashboards, generic dashboards, and health member portals blocked; public docs/articles and public `.hr`/`.chat`/Wikimedia hosts allowed; underscore hostnames rejected.
- **Extension:** excluded hosts and rich-off transitions scrub session state or fail closed with a persistent warning; settings reject invalid types/unknown keys and ignore undefined fields; late titles use safe reopen identity; URL-resolved challenges keep trail parents; foreign senders rejected; saved maps enforce group-only non-self connection targets.
- **Core:** research comparison `recap.options` preserved; optional event metadata bounded and cleaned; `readDay` rounds and validates times, falls back from invalid `time_usec`, and honors explicit `failed: false`; corrections resist `__proto__`; fragment merges drop invalid connection targets.
- **UI and contracts:** optional restore arrays and strict times; `ids`/`sourceIds` preserved separately and normalize idempotently; valid `tabId` and option citations round-trip; usable interstitial-titled maps restore; hidden links remap/dedupe/cap; expanded note removal clears targets; workspace save guards hidden/expanded entries; hash imports keep drafts and retry; expanded theme drag moves unpinned children.
- **Reliability and tooling:** symlinked output ancestors blocked before deletion/write; HTML comments, loaded attributes, and SVG references scanned; optional `import.meta` forms detected without string false positives; manifest name/version/worker/minimum Chrome 109 enforced; packaged `.js` syntax checked explicitly as ESM; explicit zero `timeOffset` honored; wrong group count sets strict flags without changing legacy pass.

## Remaining gaps

- Real Chrome service-worker lifecycle, alarms, `chrome.storage` quota and session behavior, popup, welcome, and Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus, hash navigation through real tab reuse, and visual layout were not executed. No browser-runtime or visual claim is verified.
- GitHub Actions CI and Node 20, 21, and 22 were not run locally. Local checks used Node v24.22.1 and npm 11.19.1.
- Non-Wikimedia Croatian-language `hr.*` subdomains remain blocked as a conservative privacy tradeoff.
- A raw legacy fact with only `sourceIds` fails `validSavedMap` before normalization; the UI normalizes before saving.
- `validSavedMap` still accepts duplicate hidden keys, while the UI guard rejects them and normalize/restore deduplicate.
- The release-side symlink output guard is verified by probe and shares `outputPathProblems` with packaging; the automated fixture is package-side.
- Root historical notes and old result JSON files remain documentation debt. CI hardening, drag-and-drop import, per-visit delete, and browser DOM tests remain future work.
- The development benchmark keeps its documented 21 failures in unchanged scenarios; performance was not rerun and no speed claim is made.
