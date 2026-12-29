// Thread background worker. Captures safe visit metadata into local storage,
// answers requests from the Thread pages, and never sends data over a network.
import {
  KEYS, normalizeSettings, captureVisit, addVisitResult, mapKeptIds, updateTitle, pruneEvents,
  filterExcluded, handleMessage, mapSummary, eventsEqual, safePendingUrl, pageAddressMatches, hostOf,
} from './store.mjs';
import { cleanText, isInterstitial } from '../../packages/core/capture.mjs';
import { SAFE_MAP_ID } from '../../packages/core/limits.mjs';

const ALARM = 'thread-maintenance';
const STORAGE_ERROR = 'Thread could not save this change. Browser storage may be full or unavailable.';
const SESSION_CLEAR_ERROR = 'Thread could not clear saved tab data. Check browser storage and try again.';
const isStorageError = error => /quota|storage|database|disk|io error/i.test(String(error?.message || error || ''));
let queue = Promise.resolve();
// Keep the safe error flag in session storage when possible. Session storage
// is small and separate from the local quota that often causes the failure.
async function readCaptureError() {
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get(KEYS.error);
      if (data?.[KEYS.error]) return data[KEYS.error];
    }
  } catch {}
  try {
    const data = await chrome.storage.local.get(KEYS.error);
    return data?.[KEYS.error] ?? null;
  } catch { return null; }
}
async function noteCaptureError() {
  const value = { time: Date.now() };
  let saved = false;
  try {
    if (chrome.storage.session) {
      await chrome.storage.session.set({ [KEYS.error]: value });
      saved = true;
    }
  } catch {}
  if (!saved) {
    try { await chrome.storage.local.set({ [KEYS.error]: value }); } catch {}
  }
}
async function clearCaptureError() {
  try { if (chrome.storage.session) await chrome.storage.session.remove(KEYS.error); } catch {}
  try { await chrome.storage.local.remove(KEYS.error); } catch {}
}
const serial = task => (queue = queue.then(task).catch(error => {
  console.warn('Thread capture task failed:', error?.message || error);
  return noteCaptureError();
}));

async function read() {
  const data = await chrome.storage.local.get([KEYS.events, KEYS.settings, KEYS.map]);
  return {
    events: Array.isArray(data[KEYS.events]) ? data[KEYS.events] : [],
    settings: normalizeSettings(data[KEYS.settings]),
    map: data[KEYS.map] ?? null,
    error: await readCaptureError(),
  };
}

async function write(patch) {
  const out = {};
  if ('events' in patch) out[KEYS.events] = patch.events;
  if ('settings' in patch) out[KEYS.settings] = patch.settings;
  if ('map' in patch) out[KEYS.map] = patch.map;
  if (Object.keys(out).length) await chrome.storage.local.set(out);
}

async function ensureSettings() {
  const data = await chrome.storage.local.get(KEYS.settings);
  if (!data[KEYS.settings]) {
    await chrome.storage.local.set({ [KEYS.settings]: normalizeSettings({}) });
  } else {
    const normalized = normalizeSettings(data[KEYS.settings]);
    if (JSON.stringify(normalized) !== JSON.stringify(data[KEYS.settings])) {
      await chrome.storage.local.set({ [KEYS.settings]: normalized });
    }
  }
}

async function badge(map) {
  try {
    const pending = mapSummary(map)?.pending.length ?? 0;
    await chrome.action.setBadgeText({ text: pending ? String(Math.min(99, pending)) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#304ede' });
  } catch {}
}

async function ensureAlarm() {
  try { if (await chrome.alarms.get(ALARM)) return; } catch {}
  try {
    let result;
    const done = () => {
      if (chrome.runtime?.lastError) console.warn('Thread could not create the cleanup alarm:', chrome.runtime.lastError.message);
    };
    try {
      // Callback form works on Chrome 109; the Promise form starts in Chrome 111.
      result = chrome.alarms.create(ALARM, { periodInMinutes: 360 }, done);
    } catch {
      result = chrome.alarms.create(ALARM, { periodInMinutes: 360 });
    }
    if (result && typeof result.then === 'function') await result;
  } catch (error) { console.warn('Thread could not create the cleanup alarm:', error?.message || error); }
}

async function maintenance() {
  const state = await read();
  const pruned = pruneEvents(filterExcluded(state.events, state.settings), state.settings, Date.now(), mapKeptIds(state.map));
  let wrote = false;
  if (!eventsEqual(pruned, state.events)) { await write({ events: pruned }); wrote = true; }
  await badge(state.map);
  // Keep the warning until a write succeeds or the user clears it.
  if (state.error && wrote) await clearCaptureError();
}

async function tabState() {
  try {
    const data = await chrome.storage.session.get(KEYS.tabs);
    return data[KEYS.tabs] && typeof data[KEYS.tabs] === 'object' ? data[KEYS.tabs] : {};
  } catch {
    return {};
  }
}

async function saveTabState(tabs) {
  try { await chrome.storage.session.set({ [KEYS.tabs]: tabs }); } catch {}
}

// Privacy cleanup must fail closed: a failed session write must not report
// success while a search term, excluded host, or trail parent stays stored.
// Clear all records for rich-off or explicit clear; otherwise keep one empty
// tombstone per affected tab so a later visit cannot inherit a stale parent.
async function scrubSessionTabs({ clearAll = false, breakTrail = false, excluded = [] } = {}) {
  if (!chrome.storage.session) throw Error('Session storage unavailable');
  if (clearAll) {
    await chrome.storage.session.set({ [KEYS.tabs]: {} });
    return;
  }
  const hosts = (Array.isArray(excluded) ? excluded : []).filter(host => typeof host === 'string' && host);
  if (!breakTrail && !hosts.length) return;
  const data = await chrome.storage.session.get(KEYS.tabs);
  const tabs = data?.[KEYS.tabs] && typeof data[KEYS.tabs] === 'object' ? data[KEYS.tabs] : {};
  const now = Date.now();
  const next = {};
  let changed = false;
  for (const key of Object.keys(tabs)) {
    const entry = tabs[key];
    const raw = entry && typeof entry === 'object' ? entry : null;
    const address = raw ? (typeof raw.reopenUrl === 'string' && raw.reopenUrl ? raw.reopenUrl : typeof raw.url === 'string' ? raw.url : '') : '';
    const name = hostOf(address);
    const excludedMatch = name && hosts.some(host => name === host || name.endsWith('.' + host));
    if (breakTrail || excludedMatch) {
      next[key] = { eventId: null, url: null, time: now };
      changed = true;
    } else {
      next[key] = entry;
    }
  }
  if (changed) await chrome.storage.session.set({ [KEYS.tabs]: next });
}

function recentParent(tabs, tabId, now, maxAge = 30 * 60000) {
  const entry = tabs?.[tabId];
  if (!entry?.eventId || !Number.isFinite(entry.time)) return null;
  if (now - entry.time > maxAge) return null;
  return entry.eventId;
}

async function recordUrl(tabId, url, title, openerTabId) {
  const state = await read();
  const now = Date.now();
  const tabs = await tabState();
  if (state.settings.paused) {
    // Pausing breaks the trail. Never link a later visit across this gap.
    tabs[tabId] = { eventId: null, url: null, time: now };
    await saveTabState(tabs);
    return;
  }
  // An initial about:blank or other non-HTTP update is not a real page and
  // must not hide the opener link from the first HTTPS navigation.
  if (!tabs[tabId] && !/^https?:\/\//i.test(String(url ?? ''))) return;
  // The opener link belongs to the tab's first navigation only. Later pages
  // in the same tab must not attach to whatever the opener tab shows now.
  // A pending challenge that resolves by URL update keeps the parents saved
  // when the challenge was first seen.
  const existing = tabs[tabId];
  const pendingEntry = existing?.pending ? existing : null;
  const validParent = value => typeof value === 'string' && SAFE_MAP_ID.test(value);
  const firstNavigation = !existing;
  const sameTabParentId = pendingEntry
    ? (validParent(pendingEntry.sameTabParentId) ? pendingEntry.sameTabParentId : null)
    : recentParent(tabs, tabId, now);
  const linkParentId = pendingEntry
    ? (validParent(pendingEntry.linkParentId) ? pendingEntry.linkParentId : null)
    : (firstNavigation && openerTabId != null && openerTabId !== tabId
      ? recentParent(tabs, openerTabId, now) : null);
  const result = captureVisit({ url, title }, state.settings, {
    time: now, tabId, sameTabParentId, linkParentId,
  });
  if (!result.event) {
    // A challenge page can resolve to a public page in the same tab. Keep only
    // the safe address in session state, never a private or blocked one.
    const pendingUrl = result.skip === 'interstitial' ? safePendingUrl({ url }, state.settings) : null;
    tabs[tabId] = pendingUrl
      ? { eventId: null, url: pendingUrl, pending: true, tabId, time: now,
        ...(sameTabParentId ? { sameTabParentId } : {}), ...(linkParentId ? { linkParentId } : {}) }
      : { eventId: null, url: null, time: now };
    await saveTabState(tabs);
    return;
  }
  const added = addVisitResult(state.events, result.event, state.settings, now, mapKeptIds(state.map));
  await write({ events: added.events });
  tabs[tabId] = { eventId: added.eventId, url: result.event.url, reopenUrl: result.event.reopenUrl, time: now,
    ...(result.event.sameTabParentId ? { sameTabParentId: result.event.sameTabParentId } : {}),
    ...(result.event.linkParentId ? { linkParentId: result.event.linkParentId } : {}) };
  await saveTabState(tabs);
  if (state.error) await clearCaptureError();
}

async function recordTitle(tabId, title, tabUrl) {
  if (!title) return;
  const state = await read();
  if (state.settings.paused) return;
  const tabs = await tabState();
  const entry = tabs[tabId];
  if (!entry?.url) return;
  const now = Date.now();
  // Title events carry the tab's current address. Ignore a late title if the
  // tab is no longer on the recorded page or the address is unknown.
  if (typeof tabUrl !== 'string' || !tabUrl || !pageAddressMatches(tabUrl, entry, state.settings)) return;
  if (entry.pending) {
    const safeTitle = cleanText(title ?? '', 180);
    if (!safeTitle || isInterstitial(safeTitle)) return;
    const result = captureVisit({ url: entry.url, title: safeTitle }, state.settings, {
      time: Number.isFinite(entry.time) ? entry.time : now,
      ...(entry.tabId != null ? { tabId: entry.tabId } : {}),
      ...(entry.sameTabParentId ? { sameTabParentId: entry.sameTabParentId } : {}),
      ...(entry.linkParentId ? { linkParentId: entry.linkParentId } : {}),
    });
    if (result.event) {
      const added = addVisitResult(state.events, result.event, state.settings, now, mapKeptIds(state.map));
      await write({ events: added.events });
      tabs[tabId] = { eventId: added.eventId, url: result.event.url, reopenUrl: result.event.reopenUrl, time: now,
        ...(result.event.sameTabParentId ? { sameTabParentId: result.event.sameTabParentId } : {}),
        ...(result.event.linkParentId ? { linkParentId: result.event.linkParentId } : {}) };
      await saveTabState(tabs);
      if (state.error) await clearCaptureError();
    } else if (result.skip !== 'interstitial') {
      tabs[tabId] = { eventId: null, url: null, time: now };
      await saveTabState(tabs);
    }
    return;
  }
  if (!entry.eventId) return;
  const hadEntry = state.events.some(e => e?.id === entry.eventId);
  const events = updateTitle(state.events, entry.eventId, title);
  const entryRemoved = hadEntry && !events.some(e => e?.id === entry.eventId);
  if (entryRemoved) {
    await write({ events });
    // A late challenge title removed the provisional page. Keep only a safe
    // address pending so a later resolved title can capture it again.
    const pendingUrl = safePendingUrl({ url: entry.reopenUrl || entry.url }, state.settings);
    tabs[tabId] = pendingUrl
      ? { eventId: null, url: pendingUrl, pending: true, tabId, time: Number.isFinite(entry.time) ? entry.time : now,
        ...(entry.sameTabParentId ? { sameTabParentId: entry.sameTabParentId } : {}),
        ...(entry.linkParentId ? { linkParentId: entry.linkParentId } : {}) }
      : { eventId: null, url: null, time: now };
    await saveTabState(tabs);
    if (state.error) await clearCaptureError();
    return;
  }
  // updateTitle cleans the text, rejects unsafe or empty values, and removes
  // duplicate rows. Only a safe change is written; raw tab text is never stored.
  if (!eventsEqual(events, state.events)) {
    await write({ events });
    if (state.error) await clearCaptureError();
  }
}

chrome.runtime.onInstalled.addListener(details => {
  serial(async () => {
    await ensureSettings();
    await ensureAlarm();
    await maintenance();
    if (details.reason === 'install') {
      await chrome.tabs.create({ url: chrome.runtime.getURL('apps/extension/welcome.html') });
    }
  });
});

chrome.runtime.onStartup.addListener(() => serial(async () => {
  await ensureSettings();
  await ensureAlarm();
  await maintenance();
}));

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM) serial(maintenance);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url === undefined && changeInfo.title === undefined) return;
  const url = changeInfo.url;
  const title = changeInfo.title;
  const openerTabId = tab?.openerTabId;
  const tabUrl = typeof tab?.url === 'string' ? tab.url : typeof tab?.pendingUrl === 'string' ? tab.pendingUrl : '';
  serial(async () => {
    if (url !== undefined) await recordUrl(tabId, url, title ?? '', openerTabId);
    else if (title !== undefined) await recordTitle(tabId, title, tabUrl);
  });
});

chrome.tabs.onRemoved.addListener(tabId => {
  serial(async () => {
    const tabs = await tabState();
    if (tabs[tabId]) {
      delete tabs[tabId];
      await saveTabState(tabs);
    }
  });
});

const SETTING_TYPES = new Set(['projects:settings:set', 'projects:exclude', 'projects:unexclude']);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender && typeof sender.id === 'string' && sender.id && sender.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: 'Unknown sender.' });
    return false;
  }
  serial(async () => {
    try {
      let state;
      try { state = await read(); }
      catch { await noteCaptureError(); sendResponse({ ok: false, error: STORAGE_ERROR }); return; }
      const response = handleMessage(message, state, Date.now());
      if (response.ok) {
        // Run required privacy cleanup before committing local changes. If the
        // session write fails, abort the request and report the failure.
        let cleanup = null;
        if (message?.type === 'projects:clear') {
          cleanup = { clearAll: true };
        } else if (message?.type === 'projects:exclude') {
          cleanup = { excluded: response.host ? [response.host] : [] };
        } else if (message?.type === 'projects:settings:set') {
          const input = message.settings && typeof message.settings === 'object' ? message.settings : {};
          const clearAll = state.settings.richCapture && response.value?.richCapture === false;
          const breakTrail = typeof input.paused === 'boolean';
          const excluded = Array.isArray(input.excludedHosts) && Array.isArray(response.value?.excludedHosts) ? response.value.excludedHosts : [];
          if (clearAll || breakTrail || excluded.length) cleanup = { clearAll, breakTrail, excluded };
        }
        if (cleanup) {
          try { await scrubSessionTabs(cleanup); }
          catch { await noteCaptureError(); sendResponse({ ok: false, error: SESSION_CLEAR_ERROR }); return; }
        }
        const patch = {};
        if (SETTING_TYPES.has(message?.type)) patch.settings = response.value;
        if (response.effects && 'events' in response.effects && !eventsEqual(response.effects.events, state.events)) patch.events = response.effects.events;
        if (response.effects && 'map' in response.effects) patch.map = response.effects.map;
        if (Object.keys(patch).length) {
          try { await write(patch); }
          catch { await noteCaptureError(); sendResponse({ ok: false, error: STORAGE_ERROR }); return; }
        }
        const clearsError = message?.type === 'projects:error:clear' || message?.type === 'projects:settings:set' ||
          message?.type === 'projects:exclude' || message?.type === 'projects:unexclude' || message?.type === 'projects:clear';
        if (clearsError) await clearCaptureError();
        if (response.effects && 'map' in response.effects) await badge(response.effects.map);
      }
      const { effects, ...clean } = response;
      sendResponse(clean);
    } catch (error) {
      if (isStorageError(error)) {
        await noteCaptureError();
        sendResponse({ ok: false, error: STORAGE_ERROR });
      } else {
        console.warn('Thread request failed:', error?.message || error);
        sendResponse({ ok: false, error: 'Thread could not complete that request. Reload the extension and try again.' });
      }
    }
  });
  return true;
});

// Keep the action badge current when another page saves a map directly.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[KEYS.map]) {
    try { badge(changes[KEYS.map].newValue).catch(() => {}); } catch {}
  }
});

// Serialize startup work with capture and settings messages so defaults never
// overwrite a concurrent user choice.
serial(async () => {
  await ensureSettings();
  await ensureAlarm();
});
