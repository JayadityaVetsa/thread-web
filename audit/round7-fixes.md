# Thread Round 7 Fix Log and Decisions

Scope: round-7 audits in [round7-extension.md](round7-extension.md), [round7-core.md](round7-core.md), [round7-ui.md](round7-ui.md), and [round7-reliability.md](round7-reliability.md), based on commit `320d381`. The audits were committed at `be3494b`. Implementation commits are `11db7b2` (capture), `51a67a8` (extension), `817eb00` (core), `72e63a7` (UI), `67e6557` (tooling and scoring), and `99526f9` (scanner follow-up).

## Decisions

- **Capture policy closes private host gaps and keeps public pages.** Common private subdomain labels (`myaccount`, `myprofile`, `billing`, `payroll`, `hr`, `members`, `vpn`, `orders`, `invoices`) are blocked at host level. Local-only names `localhost.localdomain`, `*.localdomain`, and `*.home.arpa` are rejected. Google search redaction now applies only to actual Google search hosts, so public product roots such as `developers.google.com/`, `support.google.com/`, `cloud.google.com/`, `scholar.google.com/`, and `maps.google.com/` are capturable while `www.google.com/` and `google.com/` roots stay redacted.
- **Public docs topics are allowed without weakening credentials.** Payments, billing, orders, dashboards, and checkout documentation topics are allowed in public docs context. Checkout was removed from the global credential regex but stays blocked by the private path rule outside docs. Credential actions (`login`, `signin`, `signup`, `sso`, token, secret, invite, callback, password reset) remain blocked everywhere, including docs.
- **Safe public fragments keep the clean base page.** Pages with a common generic public anchor (`#History`, `#readme`, `#comments`, and a small list such as `#overview`, `#introduction`, `#examples`, `#usage`, `#faq`, `#details`, `#top`, `#contents`, `#resources`) now keep the clean base URL with the fragment dropped. Sensitive or unknown fragments (`#alice-smith`, `#invoice-2026`, `#meeting-notes`, `#session-12345`, and similar), unknown query parameters, and blocked paths remain withheld. Documentation section identity and product variant behavior are preserved. Other arbitrary anchors remain conservative and are skipped.
- **Stored extension events follow the saved-event contract.** `pruneEvents` and `snapshotEvents` drop rows with missing, unsafe, reserved (`loose`), or duplicate IDs, invalid times, non-boolean `failed` flags, or invalid bounded fields. The first row wins for duplicate IDs, so title updates touch one row. Valid legacy rows remain usable.
- **Rich capture off cleans session state.** When `richCapture` changes from on to off, the worker clears session tab and pending challenge records so no query, fragment, or variant URL remains in session storage. Clearing all session records is a fail-closed tradeoff: it breaks a same-tab trail once on that setting change and also drops safe basic pending records. It does not rewrite saved maps or backups, matching the README.
- **Settings updates are atomic.** `projects:settings:set` validates every excluded host before changing state. Any rejected or over-limit host returns `ok: false` with the lists and leaves settings, events, and `onboardingDone` unchanged. Welcome, popup, and Projects show the rejected or over-limit details when a request fails.
- **Saved maps use one strict contract across store, core, and UI.** `validSavedMap` rejects failed event references in group metadata, links, steps, hidden pairs, and expanded targets; rejects more than one expanded branch; rejects note ID `loose`; and treats an invalid stored revision as `null`. `restoreMap` drops failed references, keeps only the first expanded branch, and rejects a `loose` note. `normalizeStoredMap` drops failed references, rejects non-boolean `failed` values and `loose` notes, keeps one expanded branch, and sorts events by time with an ID tie-breaker. `day:save` compares invalid stored revisions as `null`, and boot derives the client revision from the normalized map. Older valid maps can be repaired by normalization; strict save validation accepts only the canonical shape.
- **Complete backups now round-trip `sources` and `demo`.** `mapFile` and `restoreMap` include validated capture-link pairs and the sample-day flag, so the README promise about capture links is true and restoring a sample or captured map keeps its marker.
- **Core analysis follows rules and deterministic inputs.** Explicit topic rules take priority over automatic page-only research groups, and matching rule queries join the rule theme; search-anchored research trees stay intact. Topic clusters merge when they share a strong subject term covering at least half of the combined members. `insights()` sorts a copy by time and ID so open questions do not depend on input order. `readDay` accepts only finite positive numeric visit times and rejects booleans, numeric strings, arrays, and objects.
- **Workspace UI enforces data safety and navigation guidance.** Erase removes the active web map before optional IndexedDB cleanup and tolerates a rejecting `discard`. Notes, themes, and links are capped at 2,000, 4,000, and 6,000 with clear messages, and the web save path guards against invalid maps. Dense maps show their hint on desktop, allow Fit map to zoom down to 0.18, and explain when `locate` or `expand` skips child nodes. Resume, details, and question-step actions share one question precedence and target helper.
- **Tooling and scoring fail closed where needed.** Manifest CSP policy rejects duplicate directives, duplicate tokens, empty directives, and invalid names. HTML asset scanning skips comments, accepts unquoted `src`/`href`/`srcset`, scans inline styles and style blocks, and keeps anchors as navigation. Check, package, and release reject imports and HTML/CSS assets whose resolved or real paths escape the repository root. Scorer ownership requires every usable event to be owned; valid failed backup rows may be unowned, while dangling IDs, duplicate ownership, duplicate group IDs, and groups claiming failed rows still fail. The import scanner accepts same-line and multiline object/class methods named `import()`, rejects ASI blocks after dynamic imports, and rejects computed/remote dynamic imports. The preview server rejects symlinked public roots or `index.html` paths that escape the repository.
- **Baselines stay unchanged.** Development benchmark remains 121 total, 21 failed, and 100 passed with 0 invariant failures; `strictPass` improved from 97 to 99 and `groupCountOk` from 110 to 112. Held-out remains 25 total, 0 failed, `strictFailed 1`, `missing 1` (`academic-transformers`). No scenario, threshold, or existing privacy assertion was weakened.

Accepted or deferred items:

- `sqlite-debugging` has conflicting scenario expectations (`expectedGroupCount: 3` while every expected row uses one group); the scenario was left unchanged rather than weakened. The grouping fix is covered by a core regression, and the scenario has `fragmented: 0` while its strict flag remains false from the scenario's own group-count conflict.
- Turning rich capture off clears all session tab and pending records, including safe basic records, when the setting changes from on to off. This is fail-closed for privacy; preserving safe basic records is future work.
- Common safe public anchors use a conservative allowlist. Other arbitrary fragments remain skipped.
- Root historical notes and old result JSON files remain documentation debt.
- CI action pinning, timeouts, concurrency policy, drag-and-drop import, per-visit delete, and a browser DOM test harness remain future work.
- Performance was not rerun in round 7, and no speed claim is made.
- The development runner still matches duplicate-URL rows by first canonical URL when fixtures lack times, and the held-out legacy pass rule still does not count missing rows; both are documented harness gaps and the baselines are intentionally unchanged.

## Implemented by audit area

| Audit area | Main outcomes |
| --- | --- |
| Extension | Stored-event identity/field/duplicate/flag validation; rich-off session cleanup; atomic welcome/settings errors; strict saved-map failed references, one expanded branch, loose-note rejection, invalid revision normalization; fake-Chrome worker and policy regressions. |
| Core | Rule precedence and query attachment; cross-institution cluster merge; backup `sources`/`demo`; failed-reference and expanded parity in restore; `insights()` sorting; strict numeric `readDay` times; regressions. |
| UI | IndexedDB-tolerant erase; mutation and save limits; dense hint, fit zoom, and locate/expand guidance; normalization parity, sorting, failed-flag and loose-note rejection; shared question helper; revision and backup metadata handling. |
| Reliability and tooling | Strict CSP parsing; quote-aware HTML asset parser; repository containment for imports/assets; scorer usable-event ownership; brace-context import-method scanner; preview-server root containment; fixture regressions. |
| Documentation | README capture, privacy, backup, benchmark, and audit claims updated; eval README ownership rules updated; round-7 fix and verification logs added. |

## Independent verification and iteration

- Independent verifiers reviewed the integrated worktree and ran serialized delivery gates. All gates passed; `npm test` exit 0, package 46 files, release server checks passed, runner 121/21/100 with `strictPass 99` and `groupCountOk 112`, held-out 25/0 with `strictFailed 1` and `missing 1`.
- The fix verifier confirmed capture, extension, core, UI, and tooling fixes and found one medium-low scanner gap: a dynamic import followed by an ASI block was mistaken for an `import()` method and passed. It also noted the low-impact rich-off cleanup clears safe basic session records. The scanner was fixed with newline tracking and regression tests in `67e6557`.
- A fresh follow-up verifier at `67e6557` confirmed the ASI cases fail closed and the rich-off transition guard, but found a false positive for valid multiline methods named `import()`. Commit `99526f9` replaced the newline rule with brace-context detection and added regressions for multiline methods, static blocks, method-body ASI blocks, and remote/computed imports. A final recheck passed tooling, extension, and check gates.

## Verification evidence

- [round7-verification.md](round7-verification.md): independent verification report with commands and results.
- Green gate: `npm test` exit 0; check 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK; extension checks passed; held-out `25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed; release checks passed with a 46-file package.
- Development benchmark: `node eval/runner.mjs` exits 1 with 121 total, 21 failed, 100 passed, `strictPass 99`, `groupCountOk 112`, and 0 invariant failures.
- Regressions: core 49 checks; UI 33 check definitions; extension, tooling, adversarial, privacy, and release checks include the new fixtures and probes.
- Packaging: 46 files, 8.18 MB, 7 manifest assets, 29,528 model tokens, 47 local imports, 11 HTML assets, `LICENSE` included; 0 symlinks, hidden, development, log, markdown, or forbidden entries.
- Release server: package 46 files, server allowlist, methods, Host policy, and symlinked-root/watchdog fixture checks passed.

## Known gaps

- No Chromium or Chrome binary is available. Real service-worker lifecycle, alarms, storage quota/session behavior, popup, welcome, Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus, hash navigation, and visual layout were not executed. No browser-runtime or visual claim is verified.
- GitHub Actions CI and Node 20 were not run locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The development benchmark keeps its 21 documented failures in unchanged scenarios.
- Performance was not rerun, and no speed claim is made.
