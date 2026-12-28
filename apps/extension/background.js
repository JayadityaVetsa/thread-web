// Thread background worker. Captures safe visit metadata into local storage,
// answers requests from the Thread pages, and never sends data over a network.
import {
  KEYS, normalizeSettings, captureVisit, addVisit, updateTitle, pruneEvents,
  filterExcluded, handleMessage, snapshotEvents, mapSummary, hostOf, RETENTION_DAYS,
} from './store.mjs';
import { isInterstitial } from './projects-capture.mjs';

const ALARM = 'thread-maintenance';
let queue = Promise.resolve();
const serial = task => (queue = queue.then(task).catch(() => {}));

async function read() {
  const data = await chrome.storage.local.get([KEYS.events, KEYS.settings, KEYS.map]);
  return {
    events: Array.isArray(data[KEYS.events]) ? data[KEYS.events] : [],
    settings: normalizeSettings(data[KEYS.settings]),
    map: data[KEYS.map] ?? null,
  };
}

async function write(patch) {
  const out = {};
  if ('events' in patch) out[KEYS.events] = patch.events;
  if ('settings' in patch) out[KEYS.settings] = patch.settings;
  if ('map' in patch) out[KEYS.map] = patch.map;
  await chrome.storage.local.set(out);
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
  const pending = mapSummary(map)?.pending.length ?? 0;
  try {
    await chrome.action.setBadgeText({ text: pending ? String(Math.min(99, pending)) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#304ede' });
  } catch {}
}

async function applyEffects(effects) {
  if (!effects) return;
  const patch = {};
  if ('events' in effects) patch.events = effects.events;
  if ('map' in effects) patch.map = effects.map;
  if (Object.keys(patch).length) await write(patch);
  if ('map' in effects) await badge(effects.map);
}

async function maintenance() {
  const state = await read();
  const pruned = pruneEvents(filterExcluded(state.events, state.settings), state.settings, Date.now());
  if (pruned.length !== state.events.length) await write({ events: pruned });
  await badge(state.map);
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

function recentParent(tabs, tabId, now, maxAge = 30 * 60000) {
  const entry = tabs?.[tabId];
  if (!entry?.eventId || !Number.isFinite(entry.time)) return null;
  if (now - entry.time > maxAge) return null;
  return entry.eventId;
}

async function recordUrl(tabId, url, title, openerTabId) {
  const state = await read();
  if (state.settings.paused) return;
  const now = Date.now();
  const tabs = await tabState();
  const linkParentId = openerTabId != null && openerTabId !== tabId ? recentParent(tabs, openerTabId, now) : null;
  const sameTabParentId = recentParent(tabs, tabId, now);
  const result = captureVisit({ url, title }, state.settings, {
    time: now, tabId, sameTabParentId, linkParentId,
  });
  if (!result.event) {
    // A private or filtered page breaks the trail. Never link across it.
    tabs[tabId] = { eventId: null, url: null, time: now };
    await saveTabState(tabs);
    return;
  }
  const events = addVisit(state.events, result.event, state.settings, now);
  await write({ events });
  tabs[tabId] = { eventId: result.event.id, url: result.event.url, time: now };
  await saveTabState(tabs);
}

async function recordTitle(tabId, title) {
  if (!title) return;
  const state = await read();
  if (state.settings.paused) return;
  const tabs = await tabState();
  const entry = tabs[tabId];
  if (!entry?.eventId || !entry.url) return;
  let events = updateTitle(state.events, entry.eventId, title);
  if (events.length !== state.events.length) {
    await write({ events });
    tabs[tabId] = { ...entry, eventId: null };
    await saveTabState(tabs);
    return;
  }
  // A slug title from the address is replaced once the real page title arrives.
  const stored = events.find(e => e.id === entry.eventId);
  if (stored && !stored.query && stored.pageTitle !== title) {
    const clean = String(title).trim().slice(0, 180);
    if (clean && !isInterstitial(clean) && (stored.pageTitle === stored.title || stored.pageTitle === hostOf(stored.reopenUrl))) {
      events = events.map(e => e.id === stored.id ? { ...e, pageTitle: clean } : e);
      await write({ events });
    }
  }
}

chrome.runtime.onInstalled.addListener(details => {
  serial(async () => {
    await ensureSettings();
    await badgesRefresh();
    chrome.alarms.create(ALARM, { periodInMinutes: 360 });
    if (details.reason === 'install') {
      await chrome.tabs.create({ url: chrome.runtime.getURL('apps/extension/welcome.html') });
    }
  });
});

async function badgesRefresh() {
  const state = await read();
  await badge(state.map);
}

chrome.runtime.onStartup.addListener(() => serial(async () => {
  await ensureSettings();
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
  serial(async () => {
    if (url !== undefined) await recordUrl(tabId, url, title ?? '', openerTabId);
    else if (title !== undefined) await recordTitle(tabId, title);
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

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  serial(async () => {
    try {
      if (message?.type === 'projects:page:open') {
        await chrome.tabs.create({ url: chrome.runtime.getURL(message.page || 'index.html') });
        sendResponse({ ok: true });
        return;
      }
      const state = await read();
      const response = handleMessage(message, state, Date.now());
      if (response.ok) {
        const patch = {};
        if (SETTING_TYPES.has(message?.type)) patch.settings = response.value;
        if (response.effects && 'events' in response.effects) patch.events = response.effects.events;
        if (response.effects && 'map' in response.effects) patch.map = response.effects.map;
        if (Object.keys(patch).length) await write(patch);
        if (response.effects && 'map' in response.effects) await badge(response.effects.map);
        if (message?.type === 'projects:clear') {
          await write({ events: [] });
          try { await chrome.storage.session.set({ [KEYS.tabs]: {} }); } catch {}
        }
      }
      const { effects, ...clean } = response;
      sendResponse(clean);
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || 'Something went wrong.' });
    }
  });
  return true;
});

// Keep the action badge current when another page saves a map directly.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[KEYS.map]) badge(changes[KEYS.map].newValue);
});

ensureSettings().catch(() => {});
