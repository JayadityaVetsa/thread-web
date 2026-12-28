# Thread Round 5 Fix Log and Decisions

Scope: round-5 audits in [round5-extension.md](round5-extension.md), [round5-core.md](round5-core.md), [round5-ui.md](round5-ui.md), and [round5-reliability.md](round5-reliability.md), based on commit `7aba1b9`. The audits were committed at `0298dd1`. Implementation commits are `6ce0a51` (core), `31ae3cc` (extension), `e3e974a` (UI), `611a933` (tooling and reliability), and `29820ee` (verifier follow-ups). Independent verifiers reviewed the changes and found remaining defects that were fixed and rechecked.

## Decisions

- **Shared map limits and reserved IDs match save, normalization, and restore.** `SAFE_MAP_ID` rejects prototype-inherited names (`constructor`, `toString`, `valueOf`, `hasOwnProperty`, and similar names). `MAP_LIMITS` adds limits for skills, sources, event URLs, titles, descriptions, queries, headings, active time, switches, and exact kinds. `validSavedMap` checks event text, top-level fields, self-links, hidden duplicates, position keys, and source pairs. `map-model.mjs` normalization drops or truncates the same fields so saved maps stay valid after a reload. `readDay` keeps normal titles up to the shared 600-character event limit, so backup restore does not shorten valid titles.
- **Private Google services stay blocked, while public documentation stays usable.** Explicit private-provider rules cover `pay`, `myactivity`, `takeout`, `passwords`, `one`, `keep`, `tasks`, `meet`, `messages`, `wallet`, and `security` Google hosts. Documentation context uses one host helper including `*.readthedocs.io`, accepts `.html`/`.md`/`.rst` file extensions, and allows public `settings` and `users` documentation terms. Credential, secret, and account paths stay blocked.
- **Malformed saved state fails safely.** Stored map summaries, open steps, retention, and snapshots tolerate null/non-object rows and non-array steps or groups. Badge refresh catches failures. Worker storage errors return one friendly message. Persistent capture warnings keep a dismiss control, and popup/welcome errors use alert roles. Welcome, Projects, and README copy discloses the 2,000-visit cap.
- **Analysis inputs and outputs follow one contract.** `analyzeDay` validates correction maps and reports friendly errors. Rich `custom-*` assignments stay manual collections. Rule matching excludes broad Wikipedia detour pages. A later search can claim compatible earlier pages within the same bounded evidence thresholds. URL-only events work in related-page results. Event IDs reserve the synthetic `loose` bucket. `readDay` ignores non-string titles and falls back to the safe URL title. `linksFromText` parses every URL on a line and counts dropped HTTP or blocked links as skipped.
- **The benchmark scorer matches rows without reuse.** Development and held-out runners compare canonical URLs, then titles. `scoreScenario` never reuses an already matched event for a duplicate-title row, so a missing duplicate row counts as missing.
- **UI state changes stay safe, persistent, and focusable.** Layout lookups use own properties and reject reserved IDs. Two pinned nodes never push each other apart. IndexedDB cleanup is best effort after a map switch. Main-sheet actions keep focus by action key, step owner, and a guard against closed completed sections. `locate` saves expanded state with undo. Stale async errors are ignored after dialog close. Required fields show validation messages. Library and home summaries use one cached normalized view, including the normalized title and earliest visit. Pasted-link duplicate checks include URL-only events. Touch pinch restores single-finger pan and saves an undo snapshot. Citations and page search use `eventUrl`, so URL-only events render working links. Existing tabs handle `#captured` and `#sample` through `hashchange`.
- **Tooling and release checks fail closed.** Runtime trees reject symlinks in check, package, and release. Manifest policy rejects resource exposure, external messaging, developer pages, URL overrides, side panels, and CSP weakening. Computed dynamic imports fail the runtime import policy, including expressions that start with a string literal, while static parenthesized and template imports still pass. The preview server validates bracketed IPv6 Host values strictly. Release symlink tests use a temporary fixture. Interstitial, privacy, and dedup scripts assert exact outcomes instead of skipping missing rows.
- **Benchmark baselines and test gates do not weaken.** The development benchmark stays at 121 total, 21 failed, and 100 passed. The Wikipedia detour fix removes contamination from `shopping-comparison` and raises `groupCountOk` from 109 to 110; that scenario still fails on the loose `ThinkPad X1` row. Held-out stays at 25 total, 0 failed, with `strictFailed 1` and `missing 1`.

Deferred or accepted items:

- **Round 6 architecture item:** move shared capture/URL helpers (`researchAddress`, `sanitizeProjectUrl`, `cleanText`, `isInterstitial`) out of `apps/extension/projects-capture.mjs` so `packages/core` no longer depends upward on the extension app.
- Per-visit delete and drag-and-drop import on welcome are not added.
- The duplicated `openPage` and `escapeHTML` helpers in popup and Projects remain separate.
- No browser DOM test harness is added for `apps/day/day.mjs`; focus, dialogs, touch, and hash navigation remain checked by static assertions and pure model tests.
- The import scanner remains a heuristic tokenizer, not a complete JavaScript parser.
- Correction-blocked rows remain in the loose group to keep the map partition invariant.
- The development benchmark keeps its documented failures, including the loose `ThinkPad X1` row in `shopping-comparison`.

## Implemented by audit area

| Audit area | Main outcomes |
| --- | --- |
| Extension | Block private Google services; share docs-host context; allow docs `.html` and public `settings`/`users` pages; harden malformed stored maps, events, steps, and retention; catch badge/storage errors; keep dismiss control and alert roles; validate event/top-level map fields, self-links, positions, and sources; disclose the 2,000-visit cap. |
| Core | Reject prototype-inherited and `loose` IDs; validate corrections; keep manual custom assignments as collections; exclude Wikipedia detours from rule themes; let search groups claim compatible earlier pages; support URL-only related pages; ignore non-string titles; preserve long titles through restore; parse multiple URLs per line and count skipped HTTP/blocked links; match scorer rows by canonical URL without event reuse. |
| UI | Safe own-property position lookups; keep overlapping pinned nodes fixed; best-effort IndexedDB cleanup; restore main-sheet focus with step owner and closed-details guard; persist locate expansion with undo; ignore stale async dialog errors; validate required fields; cache normalized library/home entries; detect URL-only duplicates; restore touch pan and pinch undo; use normalized summary title/earliest time; handle `#captured`/`#sample` hash changes; render URL-only citations. |
| Reliability and tooling | Reject runtime symlinks in check, package, and release; expand manifest and CSP policy checks; fail closed on computed dynamic imports including leading-string expressions; validate bracketed IPv6 Host headers; use temp symlink release fixture; strengthen legacy regression assertions; align normalized map data with save validation; update docs and visit-cap copy. |

## Independent verification and iteration

- First pass at `611a933` (after `6ce0a51`, `31ae3cc`, `e3e974a`, `611a933`): three independent verifiers reviewed core/extension, UI/tooling, and serialized delivery gates. All gates passed and baselines held. They found six remaining defects:
  - Duplicate-title benchmark rows could reuse one already matched event.
  - Event titles between 180 and 600 characters shortened after backup restore.
  - Mixed HTTPS/HTTP pasted lines did not count dropped HTTP links as skipped.
  - URL-only legacy events rendered `href="undefined"` in citations.
  - Resume focus restoration could target a control inside closed details or a different step after deletion.
  - Computed dynamic imports whose expression starts with a string literal bypassed the fail-closed runtime policy.
- Follow-up `29820ee` fixed those six defects and added regressions. A fresh verifier then ran targeted probes and the serialized gates at `29820ee`, found no remaining defect in scope, and confirmed the fixes.
- During implementation checks, a normalization/validator gap was also found and fixed: oversized event fields and top-level data were truncated or dropped by normalization so every normalized map stays valid for save and restore. All 146 scenario maps passed round-trip validation.

## Verification evidence

- [round5-verification.md](round5-verification.md): independent verification report with commands and results.
- Green gate at `29820ee`: `npm test` exit 0. `check` passes 53 modules, 122 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, and model assets; extension checks pass; held-out is `total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts pass with 35 core checks and 25 UI checks; release checks pass with a 44-file package.
- Development benchmark: `node eval/runner.mjs` exits 1 with the unchanged baseline of 121 total, 21 failed, and 100 passed. Extra metrics: `strictPass` 97 and `groupCountOk` 110. `shopping-comparison` contamination is 0; its remaining failure is the loose `ThinkPad X1` row.
- Scenario round-trip: all 121 development and 25 held-out scenario maps pass raw validation, normalization, save validation, backup export, and restore (146/146, 0 failures). A follow-up probe confirms a 285-character title survives restore and an oversized title truncates to the shared 600-character limit.
- Packaging at `29820ee`: 44 runtime files, 8.16 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included; no symlinks, hidden, development, log, markdown, or secret content.
- Preview server probe at `29820ee`: loopback and valid bracketed IPv6 Host return 200; blocked and traversal paths return 404; a symlink escape returns 403; `POST /` returns 405; foreign hosts and malformed bracketed hosts (`[::1]evil.com`, `[::1]evil.com:80`) return 403; `HEAD /` returns 200.
- Performance at `611a933`: `node eval/perf.mjs` exits 0 with no threshold. Timings were noisy under shared load (N=2000 varied about 50 s, shared vocabulary about 53 s, search-heavy about 7 s). No speed claim is made.

## Known gaps

- No Chromium or Chrome binary is available. Real service-worker lifecycle, alarms, storage quota behavior, popup, welcome, Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus, hash navigation, and visual layout were not executed. No browser-runtime or visual claim is verified.
- The GitHub Actions workflow was inspected but not run on GitHub Actions or Node 20 locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The development benchmark keeps its 21 documented failures in unchanged scenarios.
- Round 6 architecture refactor for shared capture/URL helpers, per-visit deletion, drag-and-drop import, shared extension page helpers, and browser DOM tests remain open.
