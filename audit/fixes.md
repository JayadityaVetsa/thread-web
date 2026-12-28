# Thread audit fixes and results

This log records the decisions and results after the four independent audits in this folder. The original audit reports stay unchanged. The independent verification report is in [verification.md](verification.md).

## Decisions

- **Privacy stays opt-in.** Rich capture is off by default on the welcome page. Turning it off removes stored search terms, sections, and variants from saved capture events. Google search hosts now use one explicit allowlist shared by capture, redaction, and research helpers, so look-alike hosts cannot keep query terms.
- **Host input is canonical.** One helper accepts URLs, paths, and a leading `www.`, rejects invalid single-label hosts and email addresses, and caps excluded hosts at 100. Existing saved host lists are normalized on load.
- **Saves wait for acknowledgement.** Extension map saves run one at a time. The revision changes only after the background worker confirms the write. Conflicts and storage failures keep the draft available for download; the page no longer reloads on failure. The worker validates map shape, size, and list types before storing a map.
- **Backups preserve research data.** The backup format is version 2. It keeps groups, notes, links, layout, steps, sections, questions, recaps, options, failed-row markers, research fields, and renamed page titles. Version 1 backups still restore. Malformed backups fail with a plain error message. Restore validation remaps all identifiers and rejects failed rows inside groups.
- **Failed or blocked rows do not break a map.** File and history previews mark them and exclude them from analysis. A version 2 backup keeps blocked rows checked so a complete restore still works. Restored blocked rows cannot be moved into a theme, and removing them is safe.
- **Large groups stay readable.** A single loose group no longer opens every page at once. Groups larger than 12 start closed. An open group shows at most 36 pages plus a "+N more pages" note, and List shows every page.
- **Pivot analysis is bounded.** Search pivots use token indexing instead of all pairs, return at most 200 entries, and keep the same order as the reference. Fragment merges keep richer metadata, combine sections and connections, remap references, and remove self-connections.
- **Docs match behavior.** README states the real tab, history cleanup, retention, backup version, and test status. Shortcuts and tests are listed separately. The local check script is portable, and the local server serves only runtime files.

## Independent verification

Two fresh verification agents reviewed the fixes at commit `8f77a85`. They ran the Node checks, the regression scripts, the development benchmark, the performance script, and local server checks. They found these issues, which are fixed in `351296d`, `c1db56c`, and `7d9fc21`:

- A regression where the new search snippet parameter received array indexes from `Array.map` in List, Insights, theme details, and meaning search. Fixed with explicit `id => item(id)` callbacks. Browser checks confirm zero stray snippets.
- Arbitrary two-letter Google look-alike hosts were accepted. Replaced the pattern with an explicit allowlist in `apps/extension/projects-capture.mjs`, shared by store redaction and research helpers. Tests cover accepted country hosts and rejected look-alikes.
- Removing or moving an ungrouped failed row crashed `detach()`. Move is now hidden when there is no owner group, Next step is hidden for unusable rows, and removal handles ungrouped rows. Browser check removes a restored failed row and leaves the remaining map intact.
- `day:save` accepted malformed entries and more than 2,000 events. Added shape, type, and size checks with extension tests.
- The Projects page now reports a failed snapshot instead of showing an empty site list.
- The cross-tab warning no longer fires on an empty home page, and its Download action is omitted when there is no map. A local demo still warns because another tab's save can replace it.
- README wording was corrected for all-tab access, retention with protected events, and best-effort history permission cleanup.

## Final checks

All checks below were run after commit `7d9fc21`; the docs commit only changes Markdown.

| Check | Result |
| --- | --- |
| `node scripts/check.mjs` | Pass: 46 modules, 2 JSON files, 7 manifest assets, model assets OK |
| `node eval/extension.mjs` | Pass, including look-alike host and malformed/oversized save checks |
| `node eval/core-regressions.mjs` | Pass: 6 checks, including backup round-trip, pivots, merge metadata/self-connections, and Wikipedia joins |
| `node eval/runner-heldout.mjs` | Pass: 25/25 |
| `npm run test:regression` | Pass: all 14 scripts, including `core-regressions` |
| `node eval/runner.mjs` | Exit 1: 121 scenarios, 21 failed, 100 passed. Same baseline as before fixes. |
| `node eval/perf.mjs` | N=50 44ms, N=100 35ms, N=500 212ms, N=1000 743ms analyze time |

Browser checks on the local server covered: hardened path allowlist and traversal responses; sample map load; pasting 15 links with review and analysis; a 40-page group capped at 36 pages plus a "+4 more pages" note; a version 2 backup restore with a failed row, renamed page, note, step, and layout; zero stray search snippets in List and details; search result snippet display; and safe removal of a restored failed row. No extension service-worker or real Chrome runtime test was possible because Chromium is not installed in this environment.

## Remaining work

- Background capture write errors are still only logged with `console.warn`; the popup has no user-visible error state for a failed tab write.
- Touch pinch zoom is not implemented; zoom buttons and wheel zoom remain.
- The development benchmark still fails its pre-existing 21 scenarios. Its thresholds and scenarios were not changed.
- Real Chrome extension lifecycle, popup, options page, history permission gesture, and IndexedDB UI behavior still need a manual Chrome check.
