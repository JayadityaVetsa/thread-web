# Thread Round 3 Core, Import and Backup Audit

Scope: HEAD `c493862` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `packages/core/*`, `apps/extension/projects-capture.mjs` where it feeds core capture/imports, `apps/day/analysis.mjs`, and the relevant eval scripts. Earlier audit reports were not trusted; every finding below was reproduced against current code. No product code, tests, or git state were changed. The only repository file written is this report. No Chromium was available.

## Commands and observed results

| Command / probe | Observed result |
| --- | --- |
| `node scripts/check.mjs` | Exit 0. `check passed: 49 modules, 2 JSON files, 7 manifest assets, model assets OK` |
| `node eval/core-regressions.mjs` | Exit 0. 10 checks passed; pivot timings varied 19 ms, identical 184 ms on this run. |
| `node eval/runner-heldout.mjs` | Exit 0. `heldout total 25 failed 0`. |
| `node eval/runner.mjs` | Exit 1. `total: 121`, `failed: 21`, `passed: 100` (unchanged baseline). |
| `node eval/perf.mjs` | Exit 0. N=50 read 10.8 ms / analyze 71.9 ms; N=100 13.2 / 66.4 ms; N=500 24.4 / 384.5 ms; N=1000 22.5 / 1018.7 ms; N=2000 30.4 / 4771.2 ms; N=2000 shared-vocabulary 22.5 / 11402.4 ms. |
| `/tmp/r3-core-perf-probe.mjs` | 2,000 varied search queries: `analyzeDay` 16.24 s, `insights` 0.89 s. 2,000 mixed searches: 4.08 s. 2,000 pasted titles: 5.50 s. 2,000 shared-title pages: 3.05 s. 2,000 short unique titles: 4.40 s. |
| `/tmp/r3-core-probe1.mjs` | 200 realistic mixed maps (titles, Unicode, variants, fragments, tracking, failed rows, rich on/off, pasted): 0 analyze throws, 0 backup round-trip failures; 3 cases produced zero groups (all rows failed). |
| `/tmp/r3-core-fuzz2.mjs` | 500 mixed cases: 499 non-empty maps passed `validSavedMap`, backup, restore, second save validation and re-restore; 1 case returned zero groups and `validSavedMap: false` (all-failed input). |
| `/tmp/r3-core-evidence.mjs` | Reproduced findings 1-4 and 6 below. |

## Findings

### 1. [High] Maps with more than 100 research sections fail their own backup restore

`analyzeDay` copies every section from the research tree without a cap (`packages/core/day.mjs:207`). The research tree makes one section per distinct query branch (`packages/core/research-tree.mjs:68-78`; `research.mjs:340-347`). `restoreMap` accepts only 100 sections per group (`packages/core/map-file.mjs:114`). Neither `validSavedMap` (`apps/extension/store.mjs:237-295`) nor `normalizeStoredMap` enforces that limit.

Reproduction (`/tmp/r3-core-evidence.mjs`): 101 Google searches for `sqlite locking timeout page N`, each followed by a `sqlite.org/pageN` result, gives 202 events and one group with 101 sections. Observed:

```text
EVIDENCE sections {"queries":101,"sections":101,"validSavedMap":true,"events":202}
sections restore FAILED: Invalid or incomplete Thread map. Open a complete Thread map backup.
```

A 130-query probe likewise produced 130 sections and the same restore error. The map saves in the extension because `validSavedMap` accepts it, but **Open a file** cannot restore it. The same 101-section overflow can come from merging projects or importing a large search-heavy day.

**Recommendation:** cap `group.sections` in `analyzeDay` at the same limit `restoreMap` uses (prefer sections with the most distinct sources or newest sources), and share the section limit between producer, restore, and save validation. Add a regression with more than 100 query branches that exports and restores its own backup.

### 2. [Medium] `analyzeDay` drops comparison options and strips recap connection targets

`inferProjects` builds comparison `options` (for example `keyboard-choice` has `keychron-k2`, `nuphy-air75-v3`, `flow` at `packages/core/projects.mjs:143,152`; `alternatives` in `packages/core/topics.mjs`). `restoreMap` explicitly supports restored `options` (`packages/core/map-file.mjs:150-156`), and the UI merge helper merges `options` (`apps/day/map-model.mjs:294-296`). But `analyzeDay` copies only `kind`, `reason`, `days`, `goal`, `sources`, `facts`, `sections`, `nextQuestion`, and `recap` (`packages/core/day.mjs:198-215`). It never copies `p.options`.

Reproduction with four keyboard visits (`/tmp/r3-core-evidence.mjs`):

```text
EVIDENCE options
infer:  [{"id":"keyboard-choice","options":["keychron-k2","nuphy-air75-v3","flow"]}]
analyze:[{"title":"Keyboard comparison","options":null,
          "keys":["id","title","ids","kind","reason","days","sections","nextQuestion"]}]
```

In the same function, `recap.connections` are reduced to `{text}` (`packages/core/day.mjs:213`) even though research connections carry `kind`, `other`, and `sourceIds` (`packages/core/recap.mjs:197-200`). `restoreMap` also drops `other`/`sourceIds` from connections (`packages/core/map-file.mjs:141-147`). The user loses comparison choices and link targets before the map is saved or merged.

**Recommendation:** copy filtered `options` into each group in `analyzeDay` (`sourceIds` limited to the group, max 50, matching `restoreMap`), and preserve validated `kind`, `other`, and `sourceIds` on recap connections if the UI or merge logic uses them; otherwise remove the dead backup/merge fields and make the data contract explicit. Add producer-to-backup regression checks for options and connections.

### 3. [Medium, privacy] Common webmail roots are accepted by the shared sanitizer and rich-off imports

The privacy copy says email is always skipped (`README.md:71`, `apps/extension/welcome.html:41`, `apps/web/projects.html:57`). `privateHost` blocks `mail`, `webmail`, `outlook`, `proton`, and `icloud`, and `privateProvider` blocks several Google apps (`apps/extension/projects-capture.mjs:5-6`), but `gmail.com`, `hotmail.com`, and `aol.com` do not match any rule. `sanitizeProjectUrl` and `researchAddress` both return clean URLs for them; `readDay(..., rich=false)` preserves them as ordinary imported visits.

Reproduction (`/tmp/r3-core-evidence.mjs`):

```text
EVIDENCE webmail
https://gmail.com/      basic=https://gmail.com/      rich=https://gmail.com/
https://www.gmail.com/  basic=https://www.gmail.com/  rich=https://www.gmail.com/
https://hotmail.com/    basic=https://hotmail.com/    rich=https://hotmail.com/
https://www.hotmail.com/ basic=https://www.hotmail.com/ rich=https://www.hotmail.com/
https://aol.com/        basic=https://aol.com/        rich=https://aol.com/
https://mail.yahoo.com/ basic=null                    rich=null
https://outlook.com/    basic=null                    rich=null
EVIDENCE gmail import rich=false [{"url":"https://www.gmail.com/","pageTitle":"Inbox"}]
```

Because Chrome history import, file import, pasted links, and capture all use this sanitizer, a user can save an inbox URL from these hosts even with rich capture off. The page title is also kept if the browser supplied a safe title such as "Inbox".

**Recommendation:** add exact-root email host rules (for example `gmail.com`, `hotmail.com`, `aol.com`, `live.com`, `msn.com`, `yahoo.com` or its mail paths, `zoho.com` mail paths) in a shared private-host list and test both basic and rich capture/import for each. Keep the exact-domain approach so unrelated hosts are not blocked.

### 4. [Medium/Low] All-failed imports produce a zero-group map that store/UI validation rejects

`readDay` correctly keeps interstitial/failed rows as `failed: true` with no `reopenUrl`. If every row is failed, `analyzeDay` returns `{groups: [], links: []}` because failed ids are filtered from every group (`packages/core/day.mjs:195,221,233`). `restoreMap` accepts an all-failed backup with zero groups (`packages/core/map-file.mjs:89-160`: required non-failed count is 0), but `validSavedMap` requires at least one group (`apps/extension/store.mjs:240`), and `normalizeStoredMap` rejects maps with no themes (`apps/day/map-model.mjs:38`). The UI ranking in `apps/day/day.mjs:320-321` also dereferences `ranked[0].id` without an empty check.

Reproduction (`/tmp/r3-core-evidence.mjs`):

```text
EVIDENCE all-failed {"events":[{"failed":true,"url":"https://sqlite.org/isolation.html"},{"failed":true,"url":"https://sqlite.org/wal.html"}],"groups":0,"valid":false}
all-failed restoreMap accepted groups 0
```

Normal non-backup previews exclude failed rows before analysis, so this is mostly an API/backup edge, but a complete backup containing only failed rows restores to a state that cannot be saved in the extension and fails web boot validation on reload.

**Recommendation:** define the contract for all-failed input: either return a clear "no usable pages" error before saving, or keep a valid empty/placeholder group consistently in `validSavedMap`, `normalizeStoredMap`, `restoreMap`, and the UI. Add a regression for an all-failed import and backup, and guard `start()` against empty `result.groups`.

### 5. [Low, usability/privacy heuristic] Broad chat-path filtering blocks public documentation paths

`aiAssistantPath` rejects `/messages`, `/assistant`, `/threads`, and similar segments on every host unless the path matches the narrow public-thread pattern (`apps/extension/projects-capture.mjs:33-34,112`). That protects conversations, but also rejects public documentation pages whose path happens to contain those words, in both basic and rich mode.

Reproduction:

```text
https://platform.openai.com/docs/api-reference/messages -> sanitizeProjectUrl = null
https://docs.example.org/assistant/guide                    -> null
https://example.org/chat-docs/guide                         -> null
```

The first is public API documentation, not a chat transcript. `privateHost`/`aiAssistantHosts` already block the actual assistant hosts, and `privateAddressPath` blocks common private path words. Extending the broad path guard to all hosts made this false positive apply to basic capture too.

**Recommendation:** scope the broad `/chat`, `/conversation`, `/assistant`, `/messages`, `/threads` guard to assistant/chat hosts (including subdomains and known chat domains) or known conversation-ID shapes, and keep only credential/private path blocks global. Add tests for public docs paths under `/messages` and `/assistant`.

### 6. [Low, validation drift] Restored legacy group titles between 301 and 600 characters pass `restoreMap` but fail `validSavedMap`

`restoreMap` accepts group titles up to 600 characters (`text(g.title??g.titleOverride)` at `packages/core/map-file.mjs:95`), while `validSavedMap` limits group titles to 300 (`apps/extension/store.mjs:251`) and `normalizeStoredMap` silently slices titles to 300 on boot (`apps/day/map-model.mjs:68`). A crafted or legacy backup with a 301-character group title restores in the UI, then every extension save fails with `Invalid map.` until the title is shortened.

Reproduction (`/tmp/r3-core-evidence.mjs`):

```text
EVIDENCE title-length restored group {"len":301,"valid":false}
```

**Recommendation:** use one shared maximum for group titles (and the other duplicated limits in `restoreMap`, `validSavedMap`, and `normalizeStoredMap`), or normalize restored metadata through the same validator. Add a boundary test.

### 7. [Medium/Low, performance and test gap] Search-heavy 2,000-event analysis takes 16 seconds and is not measured

The perf script measures repeated single-topic titles and a shared-vocabulary page set (`eval/perf.mjs:20-50`), not a search-heavy day. A direct probe with 2,000 distinct Google search queries took **16.24 s** in `analyzeDay` (2,000 mixed search/page events 4.08 s; 2,000 shared-vocab pages 11.40 s in `eval/perf.mjs` on this run). `insights` on the query set was 0.89 s. Analysis runs in a Worker, so the page stays responsive, but the review dialog still shows only a static progress message and cancellation terminates and reloads the model. The eval script has no threshold and does not cover the slowest input shape found.

**Recommendation:** add a search-heavy 2,000-event case to `eval/perf.mjs`, profile `inferResearch`/`contextualize`/`compareThreads` for repeated encoding, and consider caching per-event vectors/features during one analysis. Keep the Worker boundary and add a progress/elapsed status if analysis remains multi-second.

## Additional observations and test gaps

- **Producer-to-backup invariant coverage is narrow.** Existing round-2 fuzz cases use small event sets (2-7 rows); they do not cover >100 sections, `options`, legacy 301-600 character titles, or all-failed inputs. A shared schema/limit module used by `analyzeDay`, `restoreMap`, `validSavedMap`, and `normalizeStoredMap` would prevent the limit drift found in findings 1 and 6.
- **`linksFromText` is only indirectly tested through UI and `readDay`.** Core tests do not cover pasted links with the current `richCapture` off path, excluded hosts, or long Markdown lines; `core-regressions` tests `readDay` rich off but not `linksFromText` + rich off together.
- **Failed-row title loss is still present.** `readDay` replaces an interstitial row's original title with the safe base title (`packages/core/day.mjs:38-42`), so a restored blocked row loses its old display label unless `titleOverride` exists. No query or private URL leaks; this is minor display data loss.
- **Deterministic ordering under duplicate timestamps/URLs** passed the 500-case fuzz including injected duplicate time/URL rows and failed/normal pairs, but the slot matching in `restoreMap` is order-dependent for identical `time|url` keys with mixed `failed` flags; extra tests would make that invariant explicit.
- **Empty custom projects are dropped.** `inferProjects` creates an empty custom collection from corrections (`packages/core/projects.mjs:188-190`), then `analyzeDay` drops every empty group (`packages/core/day.mjs:196`). This matches the non-empty-group save validator but contradicts the inferProjects comment that a user-made project stays before it has pages. If corrections are still a supported API, decide which contract wins.
- **No Chromium was available.** Browser/extension runtime, service worker, popup/welcome/options pages, and visual UI were not tested. All findings above come from Node commands, source inspection, and `/tmp` probes.

## Top recommended fixes

1. Cap/sync research sections (finding 1) and share validation limits across producer, restore, and save (findings 1, 6).
2. Preserve comparison options and validated connection metadata through `analyzeDay` (finding 2).
3. Add exact-root webmail hosts to the shared privacy filter and scope chat-path blocking (findings 3, 5).
4. Define and test the all-failed import contract (finding 4).
5. Add a 2,000-search perf case and cache repeated embeddings in analysis (finding 7).
