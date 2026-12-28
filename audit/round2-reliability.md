# Thread Round 2 Reliability, Architecture, Docs and Test Audit

Scope: current HEAD `08ac18b` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh read-only audit. No product files were edited. I ran the scripts below and used small Node probes to confirm behavior. No Chromium is installed, so real MV3 service-worker, popup, options page, history permission gesture, and IndexedDB UI behavior were not executed. Prior reports in `audit/` were read for context only; every finding below was rechecked against current code or a current command.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `node scripts/check.mjs` | Pass: 46 modules, 2 JSON files, 7 manifest assets, model assets OK |
| `node eval/extension.mjs` | Pass |
| `node eval/core-regressions.mjs` | Pass: 6 checks (pivot timings 20 ms / 159 ms on this run) |
| `node eval/runner-heldout.mjs` | Pass: 25 total, 0 failed |
| `npm run test:regression` | Pass: exit 0, all 14 scripts including `core-regressions` |
| `node eval/perf.mjs` | N=50 analyze 40 ms; N=100 23 ms; N=500 213 ms; N=1000 728 ms |
| `node eval/runner.mjs` | Exit 1: 121 total, 21 failed, 100 passed |
| `npm test` | Exit 1. The first command (`eval/runner.mjs`) fails, so held-out and extension tests never run in this command |
| Local server on `PORT=3210` | 200 for `/`, `/index.html`, runtime files under `apps/`, `packages/`, `models/`; 404 for `/README.md`, `/audit/reliability.md`, `/eval/runner.mjs`, `/.gitignore`, traversal; 405 for POST; 400 for null byte. A request with `Host: rebind.example` also returned 200 |
| Network-call scan | Only `fetch` in `packages/core/embeddings.mjs` loads local `models/potion/*` relative to `import.meta.url`; no remote calls, analytics, or host permissions found |

## Findings

### High

#### 1. Saved-map validation accepts shapes that crash startup, and the boot error has no recovery path

**Evidence**

- `day:save` requires only `events` and `groups` arrays. It treats `notes`, `links`, `hidden`, `steps`, and `expanded` as optional, and `positions` as optional (`apps/extension/store.mjs:313-326`).
- Probe: `handleMessage({type:'day:save', map:{events:[],groups:[]}, expected:null}, {events:[],settings:base,map:null})` returned `ok:true` and stored keys `['events','groups','revision','updated']`. The existing extension test also saves `{events:[],groups:[]}` and expects success (`eval/extension.mjs`, "revision stored").
- Drawing assumes all arrays and at least one event exist: `state.events[0].time` (`apps/day/day.mjs:305`), `state.notes.find(...)` (`:27`), `state.notes.forEach` and `state.positions` (`:382-386`), `state.links.filter`/`state.hidden.includes` (`:320`, `:393`), and `state.expanded.includes` (`:404`, `:423`). An empty or minimal saved map throws during `draw(true)` in `boot()` (`:1060`).
- `boot()` catches the error and calls `bootError()` (`:1063`). `bootError()` renders only "Try again" and "Projects and privacy" (`:1040-1043`). The Projects page can delete captured visits only; it cannot erase or download the saved map (`apps/web/projects.html:74-77`, `apps/extension/store.mjs:311-312`).
- A corrupt or legacy `thread.day.capture` value can therefore lock the workspace. Reload repeats the error, and the user cannot use "Download complete map" or "Erase this map" because neither action is reachable from the error screen.

**Recommended fix**

1. Normalize and validate the full map shape on save and on load: require arrays for `notes`, `links`, `hidden`, `steps`, `expanded`, and an object for `positions`, with missing fields defaulted to empty values; check event/group id references and duplicates.
2. In `bootError()`, add recovery actions that clear only `thread.day.capture` after confirmation and export the raw stored value first. Add a test for a malformed stored map.

#### 2. Privacy controls do not cover saved maps, and history import ignores rich-capture off

**Evidence**

- Turning rich capture off removes search terms and rich fields only from raw `thread.capture.events`. `handleMessage('projects:settings:set')` returns `effects: {events, removed}` only (`apps/extension/store.mjs:259-289`); the background writes settings and events, not the map (`apps/extension/background.js:203-208`).
- Probe: with a saved map containing event `query: "secret query"` and group title `"secret query research"`, `settings:set {richCapture:false}` returned effects keys `['events','removed']` (`map touched: false`) and the saved map still had both query strings. `redactRichEvents` is never applied to map events or recap text (`apps/extension/store.mjs:103-118`).
- The Projects page promises "Turning this off removes stored search terms and keeps only clean addresses" (`apps/web/projects.html:42`). The onboarding page promises "When off, only clean page addresses are saved" (`apps/extension/welcome.html:37`). The saved map still keeps searches and safe titles.
- Excluding a site has the same scope. `projects:exclude` filters only raw capture events (`apps/extension/store.mjs:290-305`). Probe with a saved map event from `example.org`: effects had only `events` after filtering (`map touched?` no; map still had the `example.org` page). The page says "Exclude any site to remove its visits now" (`apps/web/projects.html:60,69`), and README says "Adding an excluded host removes its saved visits" (`README.md:59`).
- Chrome history import ignores the rich-capture setting. `readHistory` calls `preview(rows, ...)` without reading settings (`apps/day/day.mjs:848-853`). `readDay` calls `researchAddress` for every imported URL (`packages/core/day.mjs:22`). Probe with a Google history row returned `query: "secret medical query"`, a query reopen URL, and the query as page title. `readDay` has no setting input, and the history-import path never reads `richCapture`. README says rich mode is what allows search terms (`README.md:51,57`).
- README does say saved maps are separate and stay until erased (`README.md:61`), but the UI text does not make that distinction for search terms or excluded sites, and history import is a new read path with no setting check.

**Recommended fix**

1. Read the current `richCapture` setting before history preview. When off, strip Google query events or redact them to safe base pages before display and save. Add a regression test.
2. Decide and implement one clear policy for saved maps. Either remove query/rich fields from map events and recap text when rich capture is turned off and remove excluded-host pages from map events/groups, or change the UI/README text to state that raw capture only changes and add an explicit "remove from saved map" action.
3. Add tests for both the setting handler and the UI copy claims.

### Medium

#### 3. Extension cross-tab listener shows a false conflict on the home screen and demo map

**Evidence**

- `chrome.storage.onChanged` calls `outdated()` for any other writer's map change, with no check that this tab has a real extension map (`apps/day/day.mjs:1051-1055`).
- `outdated()` sets `stale = true` and opens a blocking dialog (`:51-65`). When `state` is undefined on the home screen, the dialog says "Another tab saved a newer map" and blocks later map creation through `current()` (`:67-69`). In a local demo, `state.demo` is true and the demo is stored in `localStorage`, not `thread.day.capture`; a change from another tab makes the dialog say reloading "would discard edits in this tab" and `current()` then rejects every later demo save.
- The local-storage listener path is also separate (`:946-952`). The extension listener needs its own guard.

**Recommended fix**

In the extension `storage.onChanged` listener, handle only `state && !state.demo` for map conflicts. On the home screen, update or ignore without setting `stale`; for a demo, leave the demo map independent. Add a background/storage mock test.

#### 4. Background worker lifecycle and write failures leave hidden gaps

**Evidence**

- **Retention alarm is created only in `onInstalled`** (`apps/extension/background.js:145-154`). `onStartup` runs `maintenance()` but does not ensure the alarm exists (`:161-164`). The top-level startup only calls `ensureSettings()` (`:231`). Chrome clears alarms on extension updates, treats unpacked reloads like updates, and says pre-Chrome 150 persistence across browser restarts is unpredictable; its alarms guide recommends checking/creating important alarms whenever the service worker starts. If `thread-maintenance` is absent, periodic expiry stops; `onStartup` runs one cleanup only.
- **Capture write failures are silent to the user.** `serial()` catches every queued error and only calls `console.warn` (`:10`). If `write()` fails in `recordUrl()` (for example quota full or transient storage failure), the visit is not stored, `tabs[tabId]` is not updated (`:120-123`), and popup/options still show the old count. No error field is returned by `projects:status`.
- **`ensureSettings()` races with the message queue.** It runs at top level outside `serial()` (`:231`), while settings and capture messages run inside `serial()`. If a worker starts for a popup action and `ensureSettings()` reads missing settings before a message writes the user's first setting, its later defaults write can overwrite that setting.
- Two dead functions remain (`applyEffects` at `:49-56`, `badgesRefresh` at `:156-159`), making the worker harder to follow and test.

**Recommended fix**

Add an `ensureAlarm()` get-or-create check in the serialized startup path and in `onStartup`; pass `persistAcrossSessions` only when supported or catch the option error. Run `ensureSettings()` inside `serial()`. Record a small `lastCaptureError` timestamp in storage and show it in the popup/options page with retry. Remove dead functions and test the worker with a small fake `chrome` object.

#### 5. The default test command is red, benchmark assertions are lenient, and no CI gate exists

**Evidence**

- `npm test` starts with `eval/runner.mjs` and exits at 21 failures out of 121, so held-out and extension tests never run (`package.json` scripts; observed exit 1). README documents this, but the default command cannot serve as a gate and there is no `.github` directory or CI configuration.
- `eval/runner.mjs` computes `fragmented` (`:78-79`) and `groupCountOk` (`:100`) but `pass` ignores both (`:101`); expectedGroupCount is never enforced. The comment says "check group label matches expected" but the code only increments `tp` (`:58-61`). A scenario can pass with fragmented groups, a wrong group count, or a wrong label.
- Extension coverage remains pure helper tests: `eval/extension.mjs` does not import `background.js`, `day.mjs`, `welcome.js`, `popup.js`, or `projects.mjs`. `scripts/check.mjs` only runs syntax checks, JSON parsing, manifest references/icons, and model sizes; it does not execute module imports, HTML structure, or server path tests. The server allowlist was verified only by manual curl.
- Full browser UI checks are absent; the earlier `item(id, snippet)` regression was visible in four views but passed all Node tests.

**Recommended fix**

Make `npm test` run passing gates (check, extension, held-out, regressions) and keep `eval:dev` explicit or baseline-aware. Add CI for the green gates. Fix the benchmark to include fragmentation, group count, and label checks once scenarios are known-good, or record them as explicit known-gap metrics rather than unused variables. Add a fake-`chrome` background test, a `serve.mjs` path/method test, and a small DOM/Playwright smoke test where a browser is available.

#### 6. The unpacked extension includes development, audit, and benchmark files, with no packaging step

**Evidence**

- README tells users to load the repository root as the unpacked extension (`README.md:33-37`). The current root contains seven unrelated development notes (`EVAL-AUDIT.md`, `FCC-BENCHMARK-REPORT.md`, `FCC-EXPERIMENTS.md`, `FCC-IMPROVEMENTS.md`, `FCC-MERGE-NOTES.md`, `OVERNIGHT-STATUS.md`, `V2-QUALITY-AUDIT.md`), plus `eval/` (~244 KB of scenarios/fixtures), `audit/` (~84 KB), `scripts/`, and `.git` metadata. The runtime payload is `models/` (~7.8 MB) plus `apps/` and `packages/`.
- There is no packaging script in `package.json`, no dist allowlist, and no `minimum_chrome_version`. The code relies on `chrome.storage.session`, `:has()` CSS, dynamic viewport units, and modern JavaScript. `package.json` also has no `engines` field even though README says Node.js 20 or newer.

**Recommended fix**

Add a `scripts/package-extension.mjs` that builds a `dist/` folder from an explicit runtime allowlist (`manifest.json`, `index.html`, `apps/web` + day/extension runtime, `packages/core`, `models/potion`, icons, licenses) and verify it has no `.git`, `eval/`, `audit/`, or root notes. Add `engines` and `minimum_chrome_version`, and update README release steps. Test the built folder with the manifest checker.

### Low

#### 7. Onboarding and options copy still contradict the code in two places

- `apps/extension/welcome.html:35` says "Pages you name, note or move stay until you delete them." `mapKeptIds` protects renamed events, groups with a custom title/goal/facts, step targets, and note-linked pages (`apps/extension/store.mjs:162-189`). A page only moved into an ordinary group has no marker and is not protected; README was corrected to match the code (`README.md:61`).
- `apps/web/projects.html:53` says "Only addresses and page titles are kept". Rich mode keeps search terms and section/variant metadata, and imported events can keep descriptions/headings; basic mode keeps safe titles too. `welcome.html:37` also says "only clean page addresses are saved" when off.
- `eval/README.md` still says `node eval/runner.mjs` exit 0 means all pass, without noting the known failing benchmark. Update these copy blocks and add a docs test or checklist for the main privacy claims.

#### 8. Backups lose capture provenance and make restored maps unable to protect raw captures

- `backupEvent` omits `captureId` (`packages/core/map-file.mjs:24-30`). `readDay` adds `captureId` only when `native` is true (`packages/core/day.mjs:31`), and backup restore calls it with `native=false`; `start()` then sets `sources: []` for a file restore (`apps/day/day.mjs:281-283`).
- Result: after restoring a backup inside the extension, events in the map have no capture IDs. Renaming a page or adding a goal cannot keep the matching raw capture event past its retention window through `mapKeptIds`, even though the same edit on a freshly captured map would. This is a small data-portability gap; include validated `captureId`/`sources` in v2 backups or document that restored maps do not protect raw captures, and test it.

#### 9. Local preview server listens on all interfaces and accepts any Host header

- `scripts/serve.mjs` binds `0.0.0.0` and ignores `req.headers.host`; a request with `Host: rebind.example` returned 200 (observed with curl). The allowlist correctly blocks `.git`, `eval/`, `audit/`, docs, traversal, null bytes, and non-GET/HEAD methods, and it serves only runtime files, so private map data is not exposed by this server.
- A simple `HOST` environment option defaulting to `127.0.0.1`, with `HOST=0.0.0.0` documented for the cloud preview, would reduce LAN exposure. If Host checking is added, keep the preview hostname configurable. This is hardening, not a current data leak.

## Architecture and missed opportunities

- `apps/day/day.mjs` is 1,065 lines and mixes DOM rendering, event delegation, storage queues, map layout, backup parsing entry points, and dialogs. Small helper changes can silently affect unrelated views (the snippet `.map(item)` bug is an example). Split pure helpers (snippet rendering, state normalization, node/item HTML, storage adapters) into small modules and test them directly.
- `apps/extension/background.js` cannot be imported in Node because it registers `chrome.*` listeners at top level. Extract worker logic behind injected dependencies or a thin `chrome` adapter so alarms, tab trails, capture failures, and message ordering get real tests.
- A single portable "export everything" file (map + raw captured visits + settings) with a clear privacy warning would help users move between browsers and avoid the current split between map backups and raw capture storage.
- Surface capture health (last successful capture, storage errors, alarm status) in the popup. Users currently cannot tell whether capture is working after a storage failure.
- Keep the development benchmark out of the default contributor gate until it is green, and track its failures separately so meaningful regressions are visible in CI.

## Top recommended fixes

1. Validate and normalize saved maps on save and load; add boot-error export/erase recovery (`apps/extension/store.mjs:313-326`, `apps/day/day.mjs:1040-1063`).
2. Apply rich-capture and excluded-host policy consistently to history import and saved maps, or narrow the UI/README promises and add explicit map cleanup (`packages/core/day.mjs:22`, `apps/day/day.mjs:848-853`, `apps/extension/store.mjs:259-305`, `apps/web/projects.html:42,60,69`).
3. Guard the extension cross-tab listener for home/demo states (`apps/day/day.mjs:1051-1055`).
4. Fix worker startup: reconcile the retention alarm on startup, serialize `ensureSettings()`, and report capture write failures (`apps/extension/background.js:10,145-164,231`).
5. Add a green `npm test` gate, CI, benchmark metric enforcement, and tests for `background.js` and `serve.mjs`.
6. Add a runtime-only extension packaging script and align welcome/projects copy with actual retention and capture behavior.
