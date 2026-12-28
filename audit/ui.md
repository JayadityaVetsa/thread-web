# Thread UI audit (fresh review)

Scope: `index.html`, `apps/day/*`, extension popup/welcome pages, and the extension Projects & privacy page. No product code was changed. No browser or server was used; findings are from source inspection plus the checks below.

## Tests Run

- `node scripts/check.mjs` — **pass** (72 files).
- `node eval/keyboard.mjs` — **pass** (`keyboard check passed; groups= 1`).
- `node eval/extension.mjs` — **pass** (`extension checks passed`).
- Static probe: every `$('#id')` reference in `apps/web/projects.mjs`, `apps/extension/popup.js`, and `apps/extension/welcome.js` exists in its HTML (no missing IDs).
- Static probe: literal CSS classes emitted by `apps/day/day.mjs` all have selectors in the loaded stylesheets (no missing classes).
- Static contrast probe (WCAG ratio): muted text on surfaces is 5.3–6.0:1; blue on white/soft is 5.7–6.4:1; white on blue is 6.4:1; pills are 4.8–5.4:1; edge labels 7.35:1; error/danger text 6.9–7.5:1. All pass AA for normal text.

## Verified Defects

- **[High] Large reading lists auto-open every page at once.** When analysis returns one `loose` group, `start()` sets `expanded=['loose']` (`apps/day/day.mjs:243-244`). `place()` then lays out every page in at most two columns (`apps/day/day.mjs:386-397`), and `renderMap()` creates one DOM node per page (`apps/day/day.mjs:400-408`). A list of 100–2,000 ungrouped links therefore becomes a very tall canvas (50–1,000 rows) with a node per page and a branch line per page, while `fitMap()` clamps zoom to 0.5/0.4 (`apps/day/day.mjs:451-460`). Expected effect: tiny unreadable cards, heavy DOM, and a slow first map. This is the most serious visual/usability defect found.

- **[High, privacy] First-run onboarding pre-checks "Include search terms".** The stored default is `richCapture: false` (`apps/extension/store.mjs:16-31`), yet the checkbox is `checked` in HTML (`apps/extension/welcome.html:37`) and the init script overwrites it with `settings.richCapture || !settings.onboardingDone` (`apps/extension/welcome.js:64`). On the first run this evaluates to `true`. A user who clicks "Start using Thread" without reading the checkbox saves search terms despite the conservative default. The label explains the choice, but the default is not an explicit opt-in.

- **[Medium, data loss risk] Opening the extension sample deletes the saved extension map without asking.** `start()` runs `if(ext&&demo){ state=null; await chrome.storage.local.remove(captureKey) }` (`apps/day/day.mjs:248`), and `captureKey` is `thread.day.capture`, the saved extension map key (`apps/day/day.mjs:13`, `apps/extension/store.mjs:13`). This is reachable from the welcome page's "See a sample map" button and from `index.html#sample` even when a saved map exists. The map, notes, and next steps are removed before the demo is stored in `localStorage`. The preview copy warns that saving replaces the extension map, but the sample path has no confirmation.

- **[Medium] Extension pages can go blank with no error UI when startup messaging fails.** `apps/day/day.mjs` awaits `exclusions()` at module top level (`apps/day/day.mjs:958-959`), which calls `chrome.runtime.sendMessage` and throws on failure (`apps/day/day.mjs:12-16`). A rejected top-level await stops module execution before `home()` or `draw()` runs, leaving an empty `<main>` with no recovery action. Separately, `welcome.js` awaits `send()` in its init IIFE without `try/catch` (`apps/extension/welcome.js:56-57`), and its `send()` does not catch a rejected `sendMessage` (`apps/extension/welcome.js:5-8`). A transient background-worker failure leaves the setup form unpopulated and the error message blank.

- **[Medium] Projects page settings controls do not revert when saving fails.** `updateSettings()` only shows a toast on failure and returns (`apps/web/projects.mjs:95-100`); the `change` listeners for capture pause, search terms, and retention rely on that (`apps/web/projects.mjs:102-104`). After a failed save, the checkbox/select stays in the attempted state while stored settings are unchanged. The popup toggle does revert itself on failure (`apps/extension/popup.js:84-88`), so the two pages behave differently.

- **[Medium] Projects page feedback appears at the bottom of the page.** `#toast` is the last element in `<main>`, after the danger section (`apps/web/projects.html:73-78`); `.toast` only gets `min-height` and normal flow (`apps/extension/ui.css:29`, `apps/web/projects.css:38`). Save confirmation/error messages for controls near the top (theme cards, privacy controls, site list) can be off-screen. Combined with the previous item, a failed change can be silent to the user.

- **[Medium] Generic error dialog mislabels non-file failures.** `fail(err)` always opens "Could not open this day" with a "Try another file" action (`apps/day/day.mjs:870`), and the global click handler sends every `act()` rejection there (`apps/day/day.mjs:884`). Merge failures, IndexedDB/library errors, search failures, and Chrome history errors therefore show the wrong heading and an irrelevant file-upload recovery button.

- **[Medium] Extension popup is a dead end when nothing is saved and onboarding is complete.** In that state `resumeCard`, `mapCard`, and `mapVisits` are hidden, and `setup` is hidden once `onboardingDone` is true (`apps/extension/popup.html:14-34`, `apps/extension/popup.js:46-73`). Only the "Privacy & sites" footer button remains; there is no "Open Thread", "Import file", "Paste links", or "Try sample" action. Also, when `render()` hits an error it hides `captureCard` and shows `#notice` (`apps/extension/popup.js:29-38`) with no Retry button; the notice is never cleared in the success path, so an error state cannot recover in the open popup.

- **[Medium] Text search hides why results matched.** `findInMap()` returns `{id, snippet}` (`apps/day/day.mjs:646-658`), but `matches()` renders only `item(n.id)` and discards the snippet (`apps/day/day.mjs:660-665`). A match inside a next-step body, research goal, open question, or section name shows just the target title. The separate "My maps" dialog does show a snippet (`apps/day/day.mjs:216-217`), so this is inconsistent.

- **[Low/Medium] Resume view throws if a saved step points to a missing item.** `tasks()` does `const target=node(s.target); const ids=target.ids??…` (`apps/day/day.mjs:494-495`). A stale step target (for example, a hand-edited or old saved map) makes `target` undefined and throws while building the view, so Resume cannot render. `restoreMap()` validates imported targets, so this is an edge-state robustness bug.

## Accessibility Issues

- **[Medium] Keyboard focus is lost on every view and map redraw.** `views()` rewrites `$('#views').innerHTML` and `$('#actions').innerHTML` on each `draw()` (`apps/day/day.mjs:253-264`, `apps/day/day.mjs:266-282`). Clicking a nav tab (Map/List/Insights/Resume), expanding a branch, or resizing removes the focused button from the DOM, and no replacement focus is set. Keyboard and screen-reader users lose their place and must tab from the top. Details-panel focus handling itself works, but this broader redraw does not restore focus.
- **[Medium] Map region label is attached to a role-less `div`.** `draw()` emits `<div class="canvas" aria-label="Research map">` (`apps/day/day.mjs:274`). `aria-label` is not reliably exposed on a generic `div`; the map needs `role="application"`/`role="region"` with a label (or equivalent landmark). Screen-reader behavior needs a browser check, but the markup is wrong by ARIA rules.
- **[Low] Zoom percentage is unlabeled.** `<output></output>` has no label or `aria-live` (`apps/day/day.mjs:274`), so the zoom value is announced without context and zoom changes are not reliably announced.
- **[Low] Intermediate progress dialogs are not live regions.** "Comparing themes…" (`apps/day/day.mjs:617`), "Reading visits" (`apps/day/day.mjs:782`), and "Checking sources…" are plain paragraphs, unlike "Mapping your day" which has `role="status"` (`apps/day/day.mjs:227`). Users of assistive tech may not hear that work started.
- **[Low] Several static buttons omit `type="button"`.** Six buttons in `apps/web/projects.html`, two in `apps/extension/welcome.html`, five in `apps/extension/popup.html`, and generated list/node buttons in `day.mjs`/`projects.mjs` rely on the default submit type. They are currently outside forms except the submit button, so this is not a live bug, but it is fragile if markup changes.

## Usability / Visual Issues

- **[Medium] "Back to map"/"Open map"/popup actions always create new tabs.** `openPage()` uses `chrome.tabs.create` in both `apps/web/projects.mjs:23-27` and `apps/extension/popup.js:13-16`; "Back to map" (`apps/web/projects.mjs:145`) therefore opens another Thread tab instead of returning to/reusing the existing map. Repeated navigation accumulates duplicate tabs.
- **[Medium] Per-site "Exclude" deletes visits immediately with no confirmation or undo.** The "Saved sites" button calls `projects:exclude` on one click (`apps/web/projects.mjs:126-133`, `apps/web/projects.html:66-69`). The copy warns that visits are removed, and clear-all has a confirmation dialog, but excluding one site does not; an accidental click is destructive and the only feedback is the off-screen toast.
- **[Medium] No pinch-to-zoom on touch devices.** `.canvas` sets `touch-action:none` (`apps/day/day.css:47`) and the pointer code tracks one `drag.id` only (`apps/day/day.mjs:909-947`). Two-finger pinch and trackpad pinch make no gesture; mobile users can only use the +/- buttons.
- **[Low] Mobile hides the sample's quick actions.** `.demoActions{display:none}` at ≤680px (`apps/day/day.css:198`) removes "Try Resume" and "Paste links" from the sample map; those actions are the guided entry points on first run.
- **[Low] Link mode surprises on a second Shift-click.** The menu says "Shift-click a theme, then select another to link them" (`apps/day/day.mjs:680`). Shift-clicking node A starts link mode, but shift-clicking node B routes to `act('link', B)` and resets the source to B (`apps/day/day.mjs:884`, `apps/day/day.mjs:840-843`) instead of linking A to B. Only shift-click then normal click finishes a link.
- **[Low] Extension users cannot move or remove individual map pages.** "Add pages", "Move to theme", and "Remove" are gated on `!ext` (`apps/day/day.mjs:553-555`). In the extension the only correction tools are exclude-site and erase-map, which is a gap compared with the web app.

## Untested Concerns

- No browser was launched (per audit constraints), so focus-return after dialogs, actual screen-reader announcements, `:has()` fallback behavior, 348px popup rendering, and mobile pointer/pinch behavior were not exercised live.
- The large-loose-list defect is confirmed from code, but frame time and scroll/zoom behavior at 500–2,000 expanded nodes were not measured.
- Focus-loss claims are based on elements being removed from the DOM; exact browser focus behavior after every flow should be checked in a real browser.

## Missed Opportunities

- Add a minimap or "fit readable" overview for large maps, and show only a capped number of expanded children with a "show all" action.
- Add a "reuse existing Thread tab" helper for extension navigation instead of always calling `tabs.create`.
- Let users exclude a site with an undo toast, or place confirmation next to the destructive button.
- Show a preview snippet (and highlight) when search matches recap fields or next-step text, not only page titles.
- Persist focus across `draw()` by focusing the equivalent nav/toolbar control after a view switch.

## Top 3 Recommended Fixes

1. **Stop auto-expanding large `loose` groups** (`start()`/`place()`): skip automatic expansion above a small threshold (for example 12 pages), keep List/search for the rest, and make expanded grids bounded or paged.
2. **Fix first-run privacy and extension startup resilience**: leave "Include search terms" unchecked by default (or require an explicit click), wrap the startup status/settings awaits with a visible retry state, and do not delete a saved extension map when opening the sample without confirmation.
3. **Unify error and feedback handling**: give `fail()` operation-specific titles and recovery actions, revert Projects controls on failed saves, make status messages visible near the controls, and add an "Open Thread"/Retry action to the popup empty/error states.
