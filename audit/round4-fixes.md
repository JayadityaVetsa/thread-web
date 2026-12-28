# Thread Round 4 Fix Log and Decisions

Scope: round-4 audits in [round4-extension.md](round4-extension.md), [round4-core.md](round4-core.md), [round4-ui.md](round4-ui.md), and [round4-reliability.md](round4-reliability.md), based on commit `e120542`. The audits were committed at `f936b89`. Implementation commits are `61da15c` through `d01d9de`. Three fresh independent verification passes reviewed the changes, found remaining defects, and rechecked each follow-up range.

## Decisions

- **Public pages stay usable while private routes stay blocked.** Account route blocks apply to root `bank` and `console` paths, while public articles such as `/wiki/Bank` and `/blog/console` stay captured. Profile routes block real handles but allow public how-to article slugs. Documentation exemptions use only real documentation segments or `docs.` hosts, so `/docs/chat/...` stays allowed while `/chat/docs/...`, `/not-docs/...`, and `/chat-docs/...` do not inherit an exemption. `sanitizeProjectUrl` and `withheldRule` share the `_settings` topic screening.
- **Captured paths stay narrow.** The path allowlist allows Unicode letters, numbers, and marks plus only the needed punctuation, including `;`. Encoded separators, control characters, bidi controls, encoded quotes, hash, percent, ampersand, question mark, and double-encoded punctuation are rejected.
- **Saved maps must be valid for save, load, and backup restore.** `limits.mjs` is the shared limit table. `validSavedMap`, `normalizeStoredMap`, and `restoreMap` agree on nested text limits, ID rules, cross-type ID collisions, duplicate reference lists, and canonical HTTPS event URLs. Usable events need at least one valid HTTPS address. Failed rows need a valid base URL and no reopen URL. Misspaced or uppercase-scheme URLs are rejected so backup keys match fresh rows. Normalization still repairs repairable legacy overlap, ownership, and reference problems.
- **Legacy research data is preserved.** `recap.options` stays an optional string array through normalization, save validation, backup restore, merge, search, and details rendering. Options, facts, sections, and connection links are shown and searched. Merging themes remaps other themes' connections, and deleting pages protects the last usable page.
- **Saved storage failures stay visible and friendly.** Background storage read and write failures return one friendly message and set the persistent capture warning. Successful recovery clears the warning. Settings changes do not rewrite unchanged events. The unused `projects:page:open` endpoint was removed.
- **Analysis validates and caps its output.** `analyzeDay` rejects malformed visits, unsafe IDs, invalid timestamps, bad failed flags, invalid or non-canonical addresses, and invalid text fields. It accepts rich `reopenUrl`-only events, caps all correction-derived and returned metadata at shared limits, and keeps a safe unique group ID space. Pasted link parsing cleans wrapper punctuation and keeps semicolon paths.
- **Tooling checks match runtime policy.** The import scanner tokenizes code rather than matching text. It handles templates, template expressions, regex literals, property calls, postfix division, control blocks, and parenthesized static specifiers. Runtime modules must use relative imports only, and the manifest privacy boundary is checked by the same helper in check, package, and release.
- **The preview and release checks are safer.** The preview server resolves real paths before serving, blocks symlink escapes, reports the real port for `PORT=0`, and keeps Host and method policy. Release checks build a unique hidden temporary package folder and remove it. The duplicate CI package build was removed because `npm test` already builds and validates the package.
- **The benchmark baselines do not change.** The development benchmark stays at 121 total, 21 failed, and 100 passed. Held-out matching uses URL and time with title fallback, reports `strictFailed` and `missing`, and keeps the legacy 25/0 gate. The strict signal exposes missing non-detour rows without changing the legacy gate.

Accepted or deferred items:

- Correction-blocked rows remain in the loose group. Removing them would break the map partition invariant that every usable row has one owner.
- Per-visit deletion and inline browse-field validation are not added.
- Root scratch notes and older 104-case result JSON files stay in place.
- The hub hover CSS audit finding was a false positive because `.node.hub:hover` and `.node.hub.selected` have higher specificity.
- The import scanner remains a tokenizer, not a full JavaScript parser. New syntax may need explicit handling if it is added.

## Implemented by audit area

| Audit area | Main outcomes |
| --- | --- |
| Extension | Scoped docs exemption; root bank/console and profile route blocks with public article allowances; safe public URL capture, Unicode paths, semicolon paths, and encoded-path rejection; shared `_settings` screening; strict `validSavedMap` limits, URL shapes, duplicate refs, and namespace checks; friendly storage read/write errors; late-title error clearing; settings write avoidance; dead endpoint removal; Projects error timer and accessible exclude labels. |
| Core | Shared `MAP_LIMITS` and `SAFE_MAP_ID`; strict `analyzeDay` input validation and metadata caps; safe unique group IDs and reference cleanup; backup deep clone; shared restore limits; `recap.options` restore; pasted title and URL cleanup; punctuation and semicolon handling. |
| UI | Normalization aligned with save and restore contracts; canonical URL and failed-row normalization; merged theme connection remap; last usable page guard; page rename; options, facts, sections, research search, and connection buttons; `recap.question` step fallback; all-days preview for captured and JSON imports; legacy recap options render and merge; malformed library/home unavailable state; normalized pending steps and library views. |
| Reliability and tooling | Tokenizer-based import scanner; runtime import and manifest privacy policy; symlink-safe preview server and `PORT=0`; unique temporary release package; held-out URL/time matching with strict/missing metrics; tooling regressions; CI duplicate build removed; README and eval README updated. |

## Independent verification and iteration

- First pass at `8389f9d` (after `61da15c`, `f3ca276`, `4b49a57`, `8389f9d`): full gates passed, but verifiers found a capture regression that blocked public `Bank`/`Console` articles and `how-to` profile slugs, a `for await`/parenthesized/template scanner gap, incomplete `analyzeDay` URL checks and metadata caps, normalization mismatches for `failed` and link scores, incomplete `recap.options` support, malformed library records still marked readable, storage read failures returning raw text, and URL-less events passing validation but failing restore. Follow-ups: `08a39c6`, `8cebd2b`, `0d22469`, `6fc1a71`.
- Second pass at `6fc1a71`: core, UI, and tooling checks passed, but verifiers found a path allowlist range that admitted unsafe encoded punctuation, URL-less event contracts still open, a `withheldRule` `_settings` mismatch, parenthesized dynamic import and regex tokenizer gaps, dangling opening punctuation in pasted titles, raw versus normalized library step counts, and a canonical URL edge case. Follow-ups: `7496a6a`, `f708a39`, `57e71d2`, `a5d62f9`.
- Third pass at `a5d62f9`: full gates passed; one remaining defect showed whitespace and uppercase-scheme HTTPS URLs passed validation but failed backup restore. Fixed in `d01d9de` by requiring canonical `URL.href` equality in both validators, with tests.
- The path allowlist was tightened after review found that adding `;` without escaping the hyphen created a character range. Tests now cover encoded quotes, hash, percent, ampersand, question mark, and double-encoded separators.

## Verification evidence

- [round4-verification.md](round4-verification.md): independent verification report with commands and results.
- Passing green gate after `d01d9de`: `npm test` exit 0. `check` passes 53 modules, 120 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, and model assets; extension checks pass; held-out is `total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts pass; release checks pass with a 44-file package.
- Regression checks: core 24 checks; UI regressions pass; tooling regressions pass; extension checks pass; keyboard check passes.
- Development benchmark: `node eval/runner.mjs` exits 1 with the unchanged baseline of 121 total, 21 failed, and 100 passed. Extra metrics: `strictPass` 97, `groupCountOk` 109.
- Scenario round-trip: all 121 development and 25 held-out scenario maps pass raw validation, normalization, save validation, backup export, and restore (146/146, 0 failures).
- Packaging: 44 runtime files, 8.14 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included; no hidden, development, log, markdown, or secret content.
- Preview server probe: `PORT=0` reported a real port; allowed paths returned 200; traversal and blocked paths returned 404; a symlink escape returned 403; `POST /` returned 405; foreign `Host` returned 403.
- Performance: `node eval/perf.mjs` exits 0 with no threshold. At 2,000 events: varied about 2.3 s, shared vocabulary about 4.1 s, search-heavy about 6.3 s. Timings vary with machine load; a round-3 baseline run under the same load showed no regression.
- Held-out strict finding: `academic-transformers` has one missing non-detour Scholar row; the legacy threshold still passes and the strict metric reports it.

## Known gaps

- No Chromium or Chrome binary is available. Real service-worker lifecycle, alarms, storage quota behavior, popup, welcome, Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus, and visual layout were not executed. No browser-runtime or visual claim is verified.
- The GitHub Actions workflow was inspected but not run on GitHub Actions or Node 20 locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The development benchmark keeps its 21 documented failures in unchanged scenarios.
- Real Chrome extension runtime and Node 20 CI remain unverified.
