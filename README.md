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

Open <http://localhost:3000>. The server binds to `127.0.0.1` by default. Set `PORT` to use another port, for example `PORT=3100 npm run serve`. In a container or cloud preview, set `HOST=0.0.0.0` so the preview can reach the server. The default server accepts only loopback `Host` headers (`localhost`, `127.0.0.1`, `[::1]`). A wildcard bind (`HOST=0.0.0.0`) accepts any host unless `ALLOWED_HOSTS` sets a comma-separated list; loopback names stay allowed.

From the home page you can:

- Open the sample day to see a finished map.
- Paste public HTTPS links (with optional titles) to build a map.
- Open a Thread map backup or a Chrome `Browser History.json` export from Google Takeout. Thread shows a review list before saving.
- Return to a previously saved map from **My maps**.

The preview server serves only `index.html` and runtime files under `apps/`, `packages/`, and `models/`. It does not serve `.git`, `eval/`, `audit/`, or other development files.

## Quick start: Chrome extension

Requires Chrome 109 or newer and no build step.

For development, load the repository root as an unpacked extension:

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this repository folder (the one containing `manifest.json`).
4. The welcome page opens. Choose your retention period, decide whether to include search terms, and optionally add excluded sites. Then start using Thread or open the sample map.

For a clean runtime package, build the extension folder first:

```sh
npm run package:extension
```

Then load `dist/thread-extension` as an unpacked extension. The package contains only `manifest.json`, `index.html`, `LICENSE`, `apps/`, `packages/`, and `models/potion/`. It excludes `eval/`, `audit/`, `scripts/`, development notes, and `.git`. The `dist/` folder is ignored by git.

The extension toolbar popup shows capture status, saved pages, your current map, and pending next steps. The options page (**Privacy & sites**) shows captured site counts, saved map summaries, excluded hosts, privacy controls, and delete controls.

### Permissions

| Permission | Why Thread uses it |
| --- | --- |
| `storage` | Keep captured visits, settings, and the saved map in `chrome.storage.local`. |
| `tabs` | Read tab addresses and titles when tabs change, so Thread can capture visits. Also open Thread pages or focus an existing Thread tab. Thread does not read page content and has no content scripts. |
| `alarms` | Run periodic cleanup of visits older than the retention window. Thread checks the cleanup alarm when the service worker starts. |
| `history` (optional) | Import a chosen date range from Chrome history only when you click **Chrome history**. Thread requests the permission for that read and tries to remove it in a `finally` block afterward. If Chrome still reports the permission, Thread shows a warning; you can remove it in `chrome://extensions`. |

There are no host permissions. In rich mode, Thread reads search wording only on listed Google search hosts it captures.

### What capture saves

Basic capture is the default. It saves only clean public `https` addresses and safe titles. Tracking parameters are removed, common safe anchors keep the clean page address, and sensitive or unknown fragments are withheld. Pages that need an unknown URL parameter are skipped or reduced to a clean address.

Rich capture is an explicit option. When enabled, it can also keep clean Google search terms (so searches connect to the pages they led to), safe reference sections on documentation pages, and simple product variants on product pages. Other unknown parameters, sensitive or unknown fragments, and variants on other paths stay withheld; common safe anchors keep at most the clean base page.

The rich capture setting also applies to imports in the extension. When rich capture is off, Chrome history import, history JSON files, and pasted links skip Google searches and pages that need unknown URL parameters or sensitive/unknown fragments; common safe anchors keep their clean base page. Those imports keep only clean public addresses, safe titles, and basic research fields. A complete Thread map backup is different: restoring it keeps its saved searches, notes, and research data, and the review dialog says so.

Thread always skips private and sensitive pages, including account, billing, payroll, HR, member, VPN, order, and invoice hosts, sign-in and authentication screens, email, chat and AI assistants, private Google services and personal dashboards, watch and purchase history, saved lists, profile and messaging routes such as LinkedIn profiles, feeds, and messages, banking and payments, health and patient pages and member portals, intranet and admin pages, local addresses and local-only names (including `.local`, `.internal`, `.localdomain`, and `.home.arpa`), IP hosts, unusual ports, and browser challenge pages. Public documentation about authentication, payments, billing, orders, dashboards, and checkout, plus public Groups, Sites, and messaging articles, stay eligible when they look like public pages. Additional hosts you list in **Privacy & sites** are skipped for capture and Chrome history import too. Adding an excluded host removes matching captured visits and matching session tab records. Existing stored captures are checked again against current privacy rules when cleaned or viewed.

Untouched visits expire after the retention period (default 90 days; choices are 1, 3, 7, 14, 30, or 90 days). Capture keeps up to 2,000 recent visits; older untouched visits drop first, plus older visits someone protected. Pages you rename, add a next step to, link from a note, or group in a theme with a custom name or goal stay until deleted. Saved maps, notes, links, next steps, and backups are separate from raw capture. Turning rich capture off or excluding a site does not rewrite a saved map or backup; remove pages or erase the map to delete that data.

## Package both editions

From a clean checkout of the release commit, package the extension and the static website.

```sh
npm run package:extension
git archive --format=zip --output=dist/Thread-Web.zip HEAD .nojekyll LICENSE index.html apps/day packages models/potion
```

Serve the website ZIP contents from a static host. Load `dist/thread-extension` as an unpacked extension in Chrome. With the website ZIP extracted to `dist/thread-web`, run `node eval/browser-release.mjs` to check capture, Resume and backup restore between the two packages. The browser check requires Playwright and its full Chromium build. Set `CHROMIUM_BIN` to use an existing compatible Chromium executable.

## Using Thread

The map workspace has four views:

- **Map**: an automatically arranged graph of research themes and pages. Drag nodes to pin them, drag the canvas to pan, scroll or use the zoom buttons, or choose **Auto arrange** to reset. Expand a theme to see its pages and searches as a branch. Large maps use a compact grid and point to List for every page. Add notes, add words, draw links between items, and merge or rename themes.
- **List**: every theme and page in reading order.
- **Insights**: repeated questions, searches without a saved source, turning points, frequent words, longest ungrouped stretch, and follow-up questions.
- **Resume**: pending next steps and suggestions for what to revisit. Mark steps done, edit them, or add new steps from any source, theme, or open question. The next time you open a map with pending steps, Thread opens Resume first in the web app.

Theme details show the research goal, what you found, the open question, sections, the reason for the grouping, and suggested links to other themes. You can save an open question as a next step in one click. Search (`/`) matches titles, addresses, notes, next steps, goals, questions, and section names.

### Backups and limits

- A map can hold 1 to 2,000 visits. Chrome history import reads at most 5,000 URLs in one chosen range, and the review step rejects ranges over 2,000 visits.
- **Map options → Download complete map** writes a portable JSON backup (`format: "thread-map"`, version 2) with visits, groups, notes, links, layout, next steps, research recaps, section data, failed-page markers, capture links when present, and the sample-day flag. Version 1 backups still restore. Restore a backup with **Open a file** and select every visit; failed-page rows in version 2 backups stay checked. A complete restore keeps the backup's saved searches and research fields even when rich capture is off, and the review dialog warns about this.
- **Download visits as JSON** exports visits only.
- **Erase this map** removes the saved map, notes, links, and undo history for that map. It does not erase the original file or extension captures.
- IndexedDB (`thread.local.maps`) keeps older web maps. Extension maps live in `chrome.storage.local` under `thread.day.capture`; extension capture events use `thread.capture.events` and settings use `thread.capture.settings`.
- If a saved map cannot load, the error screen offers actions to download a raw copy and clear the saved map after confirmation. Thread does not delete saved data without confirmation.

## Local model and licenses

Grouping uses a bundled static word-embedding model in `models/potion/` (`vocab.json` plus int8 `weights.i8`). The model loads from extension or local files; it makes no network requests.

- Project code: MIT License, Copyright (c) 2026 Thread contributors. See [LICENSE](LICENSE).
- Bundled Potion model files: MIT License, Copyright (c) 2024 Thomas van Dongen. See [models/potion/LICENSE](models/potion/LICENSE).

## Checks and tests

Run from the repository root:

```sh
npm run check                 # syntax, local imports, HTML assets, JSON, manifest, model
npm test                      # green gate: check, extension, held-out, regression, release
npm run test:extension        # extension store, capture, privacy, and message tests
npm run test:heldout          # held-out research scenarios
npm run test:regression       # 16 focused regression scripts
npm run test:release          # package build, package contents, and preview server checks
npm run test:dev              # development benchmark (known failures; see below)
npm run eval:dev              # alias for the development benchmark
npm run test:all              # green gate, then the development benchmark
npm run test:perf             # synthetic timing report up to 2,000 visits (no threshold)
npm run package:extension     # build dist/thread-extension from runtime files only
```

Test notes:

- `npm run check` checks syntax of every `.js`/`.mjs` file, resolves every relative import and HTML/CSS asset inside the repository to a concrete browser-loadable file, rejects escaping paths and remote assets, validates quoted and unquoted HTML `src`, `href`, `srcset`, `object[data]`, `video[poster]`, `source`/`embed` sources, and SVG `image`/`use` references; skips normal, abrupt (`<!-->`/`<!--->`), and bang-closed (`--!>`) comments; treats `area` and canonical/alternate links as navigation while scanning loaded stylesheets; checks inline styles, style blocks, and runtime CSS assets; detects module-based `new URL` assets including optional `import.meta` forms; enforces relative-only imports in runtime modules; parses JSON; verifies `manifest.json` references, PNG icon sizes, required fields (`name`, `version`, background service worker), a numeric `minimum_chrome_version` of 109 or newer, a strict manifest CSP (including rejecting duplicate directives), and the manifest allowlist (storage/tabs/alarms permissions, history optional only, no host permissions, content scripts, sandbox pages, or unknown keys); and checks the bundled model files and weight size.
- `npm test` is the default gate. It runs `check`, extension tests, held-out tests, all regression scripts, and release checks. It does not run the development benchmark.
- `npm run test:regression` runs grouping, sqlite-direct, keyboard, interstitial, dedup, pivot, research, edgecases, privacy, blocked, exactkind, multiday, adversarial, tooling-regressions, core-regressions, and ui-regressions. The adversarial check runs broken outputs through the same scoring function as the development benchmark and verifies ownership-invariant failures. Tooling regressions check the import scanner, asset scanner (including optional `import.meta` forms and SVG references), manifest policy, package syntax and symlink checks, symlinked output-ancestor containment, explicit zero `timeOffset` handling, and scorer helpers.
- `npm run test:release` builds the package once in a unique temporary folder and removes it, checks the packaged manifest version, strict policy, `LICENSE`, concrete local imports, HTML/CSS assets, runtime imports, and syntax, then starts the preview server to test its path allowlist, methods, null bytes, traversal, symlink escapes, `PORT=0`, `Host` policy, and HTML security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`). The packager rejects symlinked output ancestors before deleting or writing anything, checks packaged `.js` files in an explicit ES module context, excludes hidden files, and rejects runtime symlinks, packaged hidden files, development files, and unknown file types.
- `npm run test:extension` runs Node tests of pure extension logic and fake-Chrome worker probes for capture recovery, stale titles and reopen identity, strict settings, session cleanup on exclusions and rich-off changes, revisioned delete, malformed state, and retention. It does not cover the real Chrome service worker, popup, welcome page, options page, IndexedDB UI, or real `chrome.*` runtime behavior.
- `npm run test:heldout` runs 25 held-out scenarios. Row matching uses URL and time so rewritten search titles map to their event, with title fallback, and never reuses one event for two rows. The legacy threshold keeps the 25/0 baseline; `strictFailed` and `missing` are reported separately, and the strict signal counts missing non-detour rows as uncovered.
- `npm run eval:dev` is the development benchmark. It still fails 21 of 121 scenarios (100 pass), the same baseline as before the fixes; some failures are intentional privacy-filter misses, while others are real grouping gaps or over-merges. Its scenarios and thresholds are unchanged, and it is not part of `npm test`. Run it for current numbers and read [audit/core.md](audit/core.md) for the evidence. The runner now also reports `fragmented`, non-loose `groupCount`, `groupCountOk`, and `strictPass` as quality metrics; current quality metrics are `strictPass` 99 and `groupCountOk` 112 with 0 invariant failures. The legacy `pass` rule keeps the 121/21 baseline; split themes and group-count drift remain documented known gaps rather than newly failing scenarios.
- `.github/workflows/ci.yml` runs `npm test` on Node.js 20 (the release gate builds and validates the runtime-only package in a temporary folder) and runs `npm run eval:dev` as a non-blocking step so the known development benchmark failures stay visible.

Independent audits and verification are in [audit/](audit/): round 1 reports ([extension](audit/extension.md), [core](audit/core.md), [ui](audit/ui.md), [reliability](audit/reliability.md)), the [fix log](audit/fixes.md), the [verification report](audit/verification.md), round 2 reports ([extension](audit/round2-extension.md), [core](audit/round2-core.md), [ui](audit/round2-ui.md), [reliability](audit/round2-reliability.md)), the [round 2 fix log](audit/round2-fixes.md), the [round 2 verification report](audit/round2-verification.md), round 3 reports ([extension](audit/round3-extension.md), [core](audit/round3-core.md), [ui](audit/round3-ui.md), [reliability](audit/round3-reliability.md)), the [round 3 fix log](audit/round3-fixes.md), the [round 3 verification report](audit/round3-verification.md), round 4 reports ([extension](audit/round4-extension.md), [core](audit/round4-core.md), [ui](audit/round4-ui.md), [reliability](audit/round4-reliability.md)), the [round 4 fix log](audit/round4-fixes.md), the [round 4 verification report](audit/round4-verification.md), round 5 reports ([extension](audit/round5-extension.md), [core](audit/round5-core.md), [ui](audit/round5-ui.md), [reliability](audit/round5-reliability.md)), the [round 5 fix log](audit/round5-fixes.md), the [round 5 verification report](audit/round5-verification.md), round 6 reports ([extension](audit/round6-extension.md), [core](audit/round6-core.md), [ui](audit/round6-ui.md), [reliability](audit/round6-reliability.md)), the [round 6 fix log](audit/round6-fixes.md), the [round 6 verification report](audit/round6-verification.md), round 7 reports ([extension](audit/round7-extension.md), [core](audit/round7-core.md), [ui](audit/round7-ui.md), [reliability](audit/round7-reliability.md)), the [round 7 fix log](audit/round7-fixes.md), the [round 7 verification report](audit/round7-verification.md), round 8 reports ([extension](audit/round8-extension.md), [core](audit/round8-core.md), [ui](audit/round8-ui.md), [reliability](audit/round8-reliability.md)), the [round 8 fix log](audit/round8-fixes.md), and the [round 8 verification report](audit/round8-verification.md).

## Repository layout

```text
manifest.json            MV3 extension manifest (load the repo root unpacked)
index.html               Thread web app shell
apps/day/                Map workspace, map storage, local analysis worker, history import
apps/extension/          Background worker, store logic, popup, welcome UI, capture compatibility re-export
apps/shared/             Shared extension page helpers (escaping and tab opening)
apps/web/                Projects & privacy page for the extension
packages/core/           Shared capture policy and URL checks, grouping, research threads, clustering, recaps, embeddings, map files
models/potion/           Bundled local embedding model and license
scripts/                 Local static server, repository checks, extension packaging
eval/                    Development and held-out evaluation scripts and regressions
audit/                   Independent audit reports, fix log, and verification evidence
.github/workflows/       Continuous integration check gate
```
