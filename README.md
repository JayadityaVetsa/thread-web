# Thread

Thread turns browsing activity into a private research map. It groups the pages you visit into themes, keeps the question behind the research, and lets you save a next step to pick up later.

Thread runs in two forms from this repository:

- A local web app (`index.html`) for pasting links, opening a history export, or browsing a saved map.
- A Chrome extension (Manifest V3) that captures safe visit metadata, builds a map from saved visits, and links to the same web app.

Thread has no account, no server, no analytics, and no remote model calls. Everything stays in your browser.

## Quick start: web app

Requires Node.js 20 or newer. There are no npm dependencies to install.

```sh
npm run serve
```

Open <http://localhost:3000>. Set `PORT` to use another port, for example `PORT=3100 npm run serve`.

From the home page you can:

- Open the sample day to see a finished map.
- Paste public HTTPS links (with optional titles) to build a map.
- Open a Thread map backup or a Chrome `Browser History.json` export from Google Takeout. Thread shows a review list before saving.
- Return to a previously saved map from **My maps**.

The preview server serves only `index.html` and runtime files under `apps/`, `packages/`, and `models/`. It does not serve `.git`, `eval/`, `audit/`, or other development files.

## Quick start: Chrome extension

No build step is needed. Load the repository root as an unpacked extension:

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this repository folder (the one containing `manifest.json`).
4. The welcome page opens. Choose your retention period, decide whether to include search terms, and optionally add excluded sites. Then start using Thread or open the sample map.

The extension toolbar popup shows capture status, saved pages, your current map, and pending next steps. The options page (**Privacy & sites**) lists saved visits, themes, next steps, excluded hosts, and delete controls.

### Permissions

| Permission | Why Thread uses it |
| --- | --- |
| `storage` | Keep captured visits, settings, and the saved map in `chrome.storage.local`. |
| `tabs` | Read tab addresses and titles when tabs change, so Thread can capture visits. Also open Thread pages or focus an existing Thread tab. Thread does not read page content and has no content scripts. |
| `alarms` | Run periodic cleanup of visits older than the retention window. |
| `history` (optional) | Import a chosen date range from Chrome history only when you click **Chrome history**. Thread requests the permission for that read and attempts to remove it in a `finally` block afterward. |

There are no host permissions. In rich mode, Thread reads search wording only on Google search result pages it already captures.

### What capture saves

Basic capture is the default. It saves only clean public `https` addresses and safe titles. Tracking parameters, fragments, and unknown URL parameters are removed.

Rich capture is an explicit option. When enabled, it can also keep clean Google search terms (so searches connect to the pages they led to), safe reference sections, and simple product variants. Other unknown parameters stay removed.

Thread always skips private and sensitive pages, including accounts, sign-in and authentication screens, email, chat and AI assistants, banking and payments, health and patient pages, intranet and admin pages, local addresses, IP hosts, unusual ports, and browser challenge pages. Additional hosts you list in **Privacy & sites** are skipped too. Adding an excluded host removes its saved visits.

Untouched visits expire after the retention period (default 90 days; choices are 1, 3, 7, 14, 30, or 90 days). Capture keeps up to 2,000 recent events, plus older events someone protected. Pages you rename, add a next step to, link from a note, or group in a theme with a custom name or goal stay until deleted. Saved maps, notes, links, and next steps are separate from raw capture and stay until you erase the map.

## Using Thread

The map workspace has four views:

- **Map**: an automatically arranged graph of research themes and pages. Drag nodes to pin them, drag the canvas to pan, scroll or use the zoom buttons, or choose **Auto arrange** to reset. Expand a theme to see its pages and searches as a branch. Add notes, add words, draw links between items, and merge or rename themes.
- **List**: every theme and page in reading order.
- **Insights**: repeated questions, searches without a saved source, turning points, frequent words, longest ungrouped stretch, and follow-up questions.
- **Resume**: pending next steps and suggestions for what to revisit. Mark steps done, edit them, or add new steps from any source, theme, or open question. The next time you open a map with pending steps, Thread opens Resume first in the web app.

Theme details show the research goal, what you found, the open question, sections, the reason for the grouping, and suggested links to other themes. You can save an open question as a next step in one click. Search (`/`) matches titles, addresses, notes, next steps, goals, questions, and section names.

### Backups and limits

- A map can hold 1 to 2,000 visits. Chrome history import reads at most 5,000 URLs in one chosen range, and the review step rejects ranges over 2,000 visits.
- **Map options → Download complete map** writes a portable JSON backup (`format: "thread-map"`, version 2) with visits, groups, notes, links, layout, next steps, research recaps, and section data. Version 1 backups still restore. Restore a backup with **Open a file** and select every visit; failed-page rows in version 2 backups stay checked.
- **Download visits as JSON** exports visits only.
- **Erase this map** removes the saved map, notes, links, and undo history for that map. It does not erase the original file or extension captures.
- IndexedDB (`thread.local.maps`) keeps older web maps. Extension maps live in `chrome.storage.local` under `thread.day.capture`; extension capture events use `thread.capture.events` and settings use `thread.capture.settings`.

## Local model and licenses

Grouping uses a bundled static word-embedding model in `models/potion/` (`vocab.json` plus int8 `weights.i8`). The model loads from extension or local files; it makes no network requests.

- Project code: MIT License, Copyright (c) 2026 Thread contributors. See [LICENSE](LICENSE).
- Bundled Potion model files: MIT License, Copyright (c) 2024 Thomas van Dongen. See [models/potion/LICENSE](models/potion/LICENSE).

## Checks and tests

Run from the repository root:

```sh
npm run check                 # syntax, JSON, manifest assets, bundled model files
npm run test:extension        # extension store, capture, privacy, and message tests
npm run test:heldout          # held-out research scenarios
npm run test:regression       # 14 focused regression scripts
npm run eval:dev              # development benchmark (see status below)
npm run test:perf             # synthetic timing report (no pass/fail threshold)
npm test                      # runs dev benchmark, held-out, then extension tests
```

Test status after the audit fixes (audit reports are in [audit/](audit/)):

- `npm run check`: **passes**. It checks syntax of every `.js`/`.mjs` file, parses JSON, verifies `manifest.json` references and PNG icon sizes, and checks the bundled model files and weight size.
- `npm run test:extension`: **passes**. These are Node tests of pure extension logic; no Chromium is installed in this environment, so service-worker, popup, and real `chrome.*` runtime behavior are not covered automatically.
- `npm run test:heldout`: **passes** (25 of 25 scenarios).
- `npm run test:regression`: **passes** (all 14 scripts: grouping, sqlite-direct, keyboard, interstitial, dedup, pivot, research, edgecases, privacy, blocked, exactkind, multiday, adversarial, core-regressions).
- `npm run eval:dev`: **does not pass yet**. The latest run still fails 21 of 121 development scenarios, the same count as before the fixes; some are intentional privacy-filter misses, while others are real grouping gaps or over-merges. Run the command for current numbers, and read [audit/core.md](audit/core.md) for the evidence.
- `npm test` starts with `eval/runner.mjs`, so it currently exits nonzero at that step. Use the individual check commands above for the passing gates.

Independent audit reports are in [audit/extension.md](audit/extension.md), [audit/core.md](audit/core.md), [audit/ui.md](audit/ui.md), and [audit/reliability.md](audit/reliability.md). The fix log is in [audit/fixes.md](audit/fixes.md), and the independent verification report is in [audit/verification.md](audit/verification.md).

## Repository layout

```text
manifest.json            MV3 extension manifest (load the repo root unpacked)
index.html               Thread web app shell
apps/day/                Map workspace, map storage, local analysis worker, history import
apps/extension/          Background worker, capture filters, store logic, popup, welcome UI
apps/web/                Projects & privacy page for the extension
packages/core/           Grouping, research threads, clustering, recaps, embeddings, map files
models/potion/           Bundled local embedding model and license
scripts/                 Local static server and repository checks
eval/                    Development and held-out evaluation scripts
audit/                   Independent audit reports with file and command evidence
```
