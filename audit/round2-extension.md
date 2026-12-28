# Thread extension audit — round 2

**Scope:** browser extension, privacy filters, capture store, popup/welcome/Projects pages, and history import at HEAD `08ac18b`. This was a read-only source review plus Node probes. No Chromium/Chrome runtime was available, so service-worker lifecycle, real `chrome.*` calls, popup rendering, and the permission prompt were not executed.

## Tests run

| Command / probe | Observed result |
| --- | --- |
| `node eval/extension.mjs` | Pass: `extension checks passed` |
| `node scripts/check.mjs` | Pass: 46 modules, 2 JSON files, 7 manifest assets, model assets OK |
| Node probes (inline, current source) | Reproduced every evidence item below: basic AI-page capture, history-import query retention, rich-mode fragments, maintenance length check, `day:save` malformed maps, and keep-set growth |

## Findings

### 1. [High, privacy] Basic capture does not skip several AI assistant pages

`captureVisit` uses `sanitizeProjectUrl` in basic mode (`apps/extension/store.mjs:57-67`). The explicit AI-assistant rejection list exists only in `researchAddress` (`apps/extension/projects-capture.mjs:167-174`). The shared private host and provider checks (`projects-capture.mjs:5-6`) do not cover NotebookLM, AI Studio, Poe, Character.ai, You.com, Pi, Meta AI, or the DeepSeek/Qwen roots.

Probe output (default settings, basic mode):

```text
basic AI capture: https://notebooklm.google.com/notebook/12345678-1234-1234-1234-123456789abc => captured
basic AI capture: https://aistudio.google.com/app/prompts/new => captured
basic AI capture: https://poe.com/ => captured
basic AI capture: https://character.ai/ => captured
```

Rich mode (`researchAddress`) rejects the same NotebookLM, AI Studio, and Poe URLs. In basic mode, a NotebookLM notebook URL with a UUID and a prompt URL are stored. A later tab title can label them with the real notebook/prompt title. This contradicts README's "AI assistants" skip promise and the comment that private pages are always rejected.

**Fix:** move AI assistant host/path rejection into `sanitizeProjectUrl` (or a shared helper called by both modes), covering the listed hosts and common root forms. Add tests for NotebookLM notebook URLs, AI Studio prompt URLs, and the other listed hosts. Review whether `phind.com` and `blackbox.ai` should also be listed.

### 2. [High, privacy] History/file imports and pasted links ignore `richCapture: false`

`preview()` always calls `readDay(data, hosts, native)` (`apps/day/day.mjs:155-156`). `readDay` always calls `researchAddress` (`packages/core/day.mjs:22`), which keeps Google search terms. `preview()` never receives or applies the extension's `richCapture` setting. The Chrome history path passes only excluded hosts (`apps/day/day.mjs:848-853`), and the same preview path handles JSON history files, pasted links, and backup files.

Probe with a Google search row:

```text
readDay google event: {"query":"secret medical query","reopenUrl":"https://www.google.com/search?q=secret+medical+query","rich":true}
basic capture same row: {"skip":"redacted","rule":"address"}
```

A user who leaves "Include search terms" off can still save those terms into the map through Chrome history, a Browser History.json file, or pasted links. This contradicts the setting copy ("When off, only clean page addresses are saved"). Backup restore is different because the user is restoring a file that may contain rich data; that path should warn or ask, not silently bypass the setting.

**Fix:** pass the rich setting into `preview()`/`readDay` (or filter preview events with `redactRichEvents` when off) for history, file, and paste imports. Keep backup restore explicit and ask or warn before keeping rich fields while rich capture is off. Add regression tests for all three import paths.

### 3. [Medium, privacy] Rich mode keeps arbitrary URL fragments on any site as "sections"

`researchAddress` accepts any hash that matches a simple pattern, passes `privatePath`, and passes `cleanText` (`apps/extension/projects-capture.mjs:185-190`). The stricter docs-only helper `reviewableAddress` (`projects-capture.mjs:137-149`) is not used by the product anywhere.

Probe:

```text
rich hash: https://example.com/article#alice-smith
rich hash: https://example.com/article#invoice-2026
rich hash: https://example.com/article#meeting-notes
rich hash: https://example.com/article#session-12345
```

All four are stored in rich mode as `exactKind: "Section"` links. They are rejected in basic mode. A fragment can carry a name, invoice, session-like ID, or note; `#session` and `#invoice` are not in `privatePath`. The same code also allows `?variant=12` on any path, while `reviewableAddress` limits variants to `/products/...`.

**Fix:** apply the docs/section allowlist from `reviewableAddress` when preserving fragments (or keep fragments only for an explicit safe host list). Restrict variants to the intended path. Add tests showing arbitrary-host fragments and non-product variants are dropped.

### 4. [Medium, privacy/trust] History permission cleanup can fail without telling the user

`chromeVisits` attempts `api.permissions.remove` in `finally` and only calls `console.warn` when removal returns false or throws (`apps/day/history.mjs:24-34`). No page checks `chrome.permissions.contains` afterward or shows a warning. At the same time, the import dialog says "then gives up access" (`apps/day/day.mjs:845`) and onboarding says "It gives the permission back straight away" (`apps/extension/welcome.html:20`). README was already changed to "attempts to remove", but the product UI was not.

**Fix:** verify removal with `permissions.contains`, show a persistent warning and retry action in Projects/onboarding if the permission remains, and change the UI copy to "tries to remove". Add a fake-API test where `permissions.remove` returns false or rejects.

### 5. [Medium, privacy/cleanup] `maintenance()` skips content-only cleanup because it only compares lengths

`maintenance()` writes events only when `pruned.length !== state.events.length` (`apps/extension/background.js:58-62`). `pruneEvents()` can change event contents while keeping the same count: rich-off redaction strips section/variant fields without dropping the event, and `retain()` can strip dangling parent IDs without changing count.

Probe:

```text
variant before/after: https://sqlite.org/wal.html?variant=12 -> https://sqlite.org/wal.html
lengths 1 -> 1; maintenance would write: false
```

If stored events contain rich fields while `richCapture` is false (for example after settings migration or an older/corrupt settings record), startup maintenance leaves the rich fields in raw storage even though snapshots hide them. Dangling parent references also remain.

**Fix:** compare the cleaned array with the stored array (or make `pruneEvents` return a changed flag) and write whenever contents differ. Add a Node test using a fake storage layer or a pure `diffEvents` helper.

### 6. [Medium, data loss] Welcome page can overwrite existing settings after a settings load failure

The welcome page catches `projects:settings:get` failure and shows a notice (`apps/extension/welcome.js:85-99`), but it leaves **Start using Thread** and **See a sample map** active (`welcome.js:63-81`). Both buttons call `save()`, which sends the current controls as a complete settings object with `onboardingDone: true` (`welcome.js:36-56`). The controls still hold defaults (`days: 90`, `richCapture: false`, `excludedHosts: []`) when loading failed.

If the first message fails briefly and the next succeeds, clicking Start erases the user's earlier retention, rich-capture, or exclusion settings. **Fix:** disable the two action buttons until settings load succeeds, or load settings before enabling the form; add a retry path. Cover a failed first load followed by a successful save in a fake-DOM test.

### 7. [Medium/Low, validation] `day:save` accepts malformed maps and broken references

`handleMessage` validates top-level arrays, entry IDs, group `ids` being an array of strings, and array types for optional lists (`apps/extension/store.mjs:313-333`). It does not validate entries inside `notes`, `links`, `steps`, or `expanded`, duplicate event IDs, or references from groups, links, and steps to existing IDs.

Probe results:

```text
day:save null step => accepted
day:save dangling group => accepted
day:save duplicate events => accepted
day:save bad notes entries => accepted
```

A later resume view (`steps.map` reading `s.done`) or map render can throw on these shapes, and the saved map can silently lose pages. **Fix:** add a small pure map validator that checks unique event/group/note IDs, non-null entries, and target references; return a specific `Invalid map` error. Add tests for each rejected shape and a valid map fixture.

### 8. [Low, docs/UX] Privacy copy and onboarding disclosure do not match behavior

- `apps/web/projects.html:53` says only addresses and page titles are kept. With rich capture on, search terms, section fragments, and variants are also kept; the same page has a toggle for search terms (`:42`).
- `apps/extension/welcome.html:35` says pages someone names, notes, or moves stay until deleted. `mapKeptIds` (`apps/extension/store.mjs:162-189`) covers renamed events, groups with a custom name/goal/facts, steps, and note-linked targets, but not pages that were only moved or linked to another page.
- Onboarding does not say capture watches all tabs; `chrome.tabs.onUpdated` handles every tab (`background.js:170-179`), while README now discloses "when tabs change". Add a short onboarding line or an active-tab-only option.
- `welcome.html:20` and `day.mjs:845` overstate history-permission cleanup (see finding 4).

**Fix:** align copy with actual behavior, or add the missing moved/linked protection markers and an active-tab setting. Add a test that checks the README/onboarding claims against `mapKeptIds`.

### 9. [Low, architecture/reliability] Duplicated policy code, silent worker errors, and quota/queue risks

- **Duplicate and dead policy code:** `reviewableAddress` and `forgetResearch` in `projects-capture.mjs:137-149,192-202` are unused by product code (only one test imports `forgetResearch`); `applyEffects` and `badgesRefresh` in `background.js:49-56,156-159` are unused. Rich stripping exists twice (`store.mjs:92-116` and `projects-capture.mjs:192-202`), and AI filtering exists only in the rich/non-rich split. This drift directly caused findings 1 and 3.
- **Initial settings race:** `ensureSettings()` at `background.js:231` runs outside the `serial` queue (`:193-223`). A stored settings normalization write can interleave with a user `projects:settings:set` write and restore older values. Queue the initial call or remove it where install/startup already handle settings.
- **Silent capture failures:** background task failures only log `console.warn` (`background.js:10`). If a tab capture write fails, the user sees no error state; only the popup map save has a visible toast. Persist a safe error status (no URLs) and show it in the popup/Projects page.
- **Unbounded protected events and shared quota:** `retain` always keeps every ID in `keep` beyond the 2,000-event fresh cap (`projects-capture.mjs:213-221`; probe returned `['a','b']` for a 14-day window with protected `a`). Renaming a large theme protects all its pages. Raw events and the saved map share `chrome.storage.local`; a large protected set can hit quota, and capture writes then fail silently (above). Add a visible limit/warning and test quota failure.
- **Missed testing opportunity:** `eval/extension.mjs` is pure logic only. No fake `chrome.storage`/`chrome.tabs` harness tests `background.js`, the message queue, or permission removal. A small fake-Chrome harness would catch findings 4, 5, and 6 and the queue race without a browser.

## Top recommended fixes

1. Move AI-assistant/private-host rejection into the shared basic sanitizer and test basic and rich modes (finding 1).
2. Make history/file/paste imports honor `richCapture` and handle backup restore explicitly (finding 2).
3. Restrict rich-mode fragments and variants to the intended hosts/paths (finding 3).
4. Verify history permission removal and surface failures; fix the UI copy (finding 4).
5. Fix `maintenance()` content comparison, queue initial settings work, and gate the welcome form after load failure (findings 5, 6, 9).
6. Strengthen `day:save` validation and add a fake-Chrome background test harness (findings 7, 9).
