// Pure capture state helpers shared by the background worker and tests.
// Everything here is local: no network, no page content, only safe address
// metadata and the tab title the browser already shows.
import {
  sanitizeProjectUrl, researchAddress, exclusions, isInterstitial, cleanText,
  retain, withheldRule, DEFAULT_DAYS, RETENTION_DAYS, EVENT_LIMIT,
} from './projects-capture.mjs';

export const KEYS = Object.freeze({
  events: 'thread.capture.events',
  settings: 'thread.capture.settings',
  tabs: 'thread.capture.tabs',
  map: 'thread.day.capture',
});

export const DEFAULT_SETTINGS = Object.freeze({
  paused: false,
  days: DEFAULT_DAYS,
  richCapture: false,
  excludedHosts: [],
  onboardingDone: false,
});

export function normalizeSettings(raw = {}) {
  const days = RETENTION_DAYS.includes(Number(raw?.days)) ? Number(raw.days) : DEFAULT_DAYS;
  return {
    paused: raw?.paused === true,
    days,
    richCapture: raw?.richCapture === true,
    excludedHosts: exclusions(raw?.excludedHosts),
    onboardingDone: raw?.onboardingDone === true,
  };
}

// Add one user-supplied host name. Invalid input is ignored.
export function addExcludedHost(settings, host) {
  const clean = exclusions([String(host ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0]]);
  if (!clean.length) return normalizeSettings(settings);
  const current = normalizeSettings(settings);
  return { ...current, excludedHosts: exclusions([...current.excludedHosts, ...clean]) };
}

export function removeExcludedHost(settings, host) {
  const current = normalizeSettings(settings);
  const name = String(host ?? '').toLowerCase();
  return { ...current, excludedHosts: current.excludedHosts.filter(h => h !== name) };
}

export function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

// Decide whether a tab visit can be saved. Returns {event} or {skip, rule}.
// Basic mode keeps only clean addresses. Rich mode (opt-in) also keeps Google
// search terms and safe variants. Private pages are always rejected.
export function captureVisit(row, settings, opts = {}) {
  const rules = normalizeSettings(settings);
  if (rules.paused) return { skip: 'paused' };
  const raw = typeof row?.url === 'string' ? row.url : '';
  if (!/^https:\/\//i.test(raw)) return { skip: 'protocol' };
  const info = (rules.richCapture ? researchAddress : sanitizeProjectUrl)(raw, rules.excludedHosts);
  if (!info?.reopenUrl) {
    return {
      skip: info?.redactionReason ? 'redacted' : 'filtered',
      rule: withheldRule(raw, rules.excludedHosts),
    };
  }
  const title = cleanText(row?.title ?? '', 180);
  if (isInterstitial(title)) return { skip: 'interstitial', rule: 'interstitial' };
  const time = Number.isFinite(opts.time) ? opts.time : Date.now();
  const event = {
    id: opts.id || 'c' + time.toString(36) + Math.random().toString(36).slice(2, 8),
    time: Math.round(time),
    url: info.url,
    reopenUrl: info.reopenUrl,
    title: info.title,
    pageTitle: info.query || title || info.title,
    ...(info.query ? { query: info.query } : {}),
    ...(info.rich ? { rich: true } : {}),
    ...(info.exactKind ? { exactKind: info.exactKind } : {}),
    ...(opts.tabId != null ? { tabId: opts.tabId } : {}),
    ...(opts.sameTabParentId ? { sameTabParentId: opts.sameTabParentId } : {}),
    ...(opts.linkParentId ? { linkParentId: opts.linkParentId } : {}),
  };
  return { event };
}

// Append a visit, fold instant duplicates, and apply the retention window.
export function addVisit(events, event, settings, now = event.time) {
  const rules = normalizeSettings(settings);
  const list = Array.isArray(events) ? events : [];
  const recent = [...list].reverse().find(e => e.reopenUrl === event.reopenUrl && !e.query);
  if (recent && event.time - recent.time < 60000) return list;
  const sorted = [...list, event].sort((a, b) => a.time - b.time);
  return retain(sorted, Math.max(now, event.time), rules.days);
}

// A late tab title improves a slug label. If a page turns out to be a browser
// challenge screen after its title loads, remove it.
export function updateTitle(events, id, rawTitle) {
  const list = Array.isArray(events) ? events : [];
  if (!id) return list;
  const title = cleanText(rawTitle ?? '', 180);
  if (!title) return list;
  if (isInterstitial(title)) return list.filter(e => e.id !== id);
  return list.map(e => {
    if (e.id !== id) return e;
    if (e.query) return e;
    if (e.pageTitle && e.pageTitle !== e.title && e.pageTitle !== hostOf(e.reopenUrl)) return e;
    return { ...e, pageTitle: title };
  });
}

export function pruneEvents(events, settings, now = Date.now()) {
  if (!Array.isArray(events)) return [];
  return retain(events, now, normalizeSettings(settings).days);
}

// Remove every saved visit from hosts the user just excluded.
export function filterExcluded(events, settings) {
  const hosts = normalizeSettings(settings).excludedHosts;
  if (!hosts.length) return Array.isArray(events) ? events : [];
  return (Array.isArray(events) ? events : []).filter(e => {
    const name = hostOf(e.reopenUrl || e.url || '');
    return !hosts.some(host => name === host || name.endsWith('.' + host));
  });
}

export function snapshotEvents(events, settings, now = Date.now()) {
  const rules = normalizeSettings(settings);
  return pruneEvents(filterExcluded(events, rules), rules, now)
    .filter(e => e && e.reopenUrl)
    .map(e => ({ ...e, pageTitle: e.pageTitle || e.title || hostOf(e.reopenUrl) }));
}

export function openSteps(map) {
  return (map?.steps ?? []).filter(s => s && !s.done);
}

export function mapSummary(map) {
  if (!map || !Array.isArray(map.groups)) return null;
  const steps = openSteps(map);
  return {
    name: map.name || '',
    updated: map.updated || 0,
    groups: map.groups.map(g => ({
      title: g.titleOverride || g.title || 'Untitled',
      count: Array.isArray(g.ids) ? g.ids.length : 0,
      goal: g.goal || '',
    })),
    visits: Array.isArray(map.events) ? map.events.length : 0,
    pending: steps.map(s => ({ body: s.body, done: false })),
  };
}

// Used by the background worker. Returns {ok, value} or {ok:false, error}.
// Kept pure so the message contract can be tested without Chrome.
export function handleMessage(message, state, now = Date.now()) {
  const events = Array.isArray(state.events) ? state.events : [];
  const settings = normalizeSettings(state.settings);
  const map = state.map ?? null;
  switch (message?.type) {
    case 'projects:status':
      return {
        ok: true,
        value: {
          ...settings,
          count: snapshotEvents(events, settings, now).length,
          map: mapSummary(map),
        },
      };
    case 'projects:snapshot':
      return {
        ok: true,
        value: {
          events: snapshotEvents(events, settings, now),
          excludedHosts: settings.excludedHosts,
          settings,
          count: snapshotEvents(events, settings, now).length,
        },
      };
    case 'projects:settings:get':
      return { ok: true, value: settings };
    case 'projects:settings:set': {
      const next = normalizeSettings({ ...settings, ...(message.settings ?? {}) });
      const filtered = filterExcluded(events, next);
      return {
        ok: true,
        value: next,
        effects: {
          events: pruneEvents(filtered, next, now),
          removed: events.length - filtered.length,
        },
      };
    }
    case 'projects:exclude': {
      const next = addExcludedHost(settings, message.host);
      if (!next.excludedHosts.length || next.excludedHosts.length === settings.excludedHosts.length && !next.excludedHosts.includes(String(message.host ?? '').trim().toLowerCase())) {
        if (!exclusions([message.host]).length) return { ok: false, error: 'Enter a site name such as example.com.' };
      }
      const filtered = filterExcluded(events, next);
      return {
        ok: true,
        value: next,
        effects: { events: filtered, removed: events.length - filtered.length },
      };
    }
    case 'projects:unexclude': {
      const next = removeExcludedHost(settings, message.host);
      return { ok: true, value: next, effects: { events } };
    }
    case 'projects:clear':
      return { ok: true, value: { events: [] }, effects: { events: [] } };
    case 'day:save': {
      const next = message.map;
      if (!next || typeof next !== 'object' || !Array.isArray(next.events) || !Array.isArray(next.groups)) {
        return { ok: false, error: 'Invalid map.' };
      }
      const current = map?.revision ?? null;
      if ((message.expected ?? null) !== current) return { ok: false, error: 'Map changed in another tab.' };
      return {
        ok: true,
        value: { ...next, revision: next.revision ?? null, updated: now },
        effects: { map: { ...next, revision: next.revision ?? null, updated: now } },
      };
    }
    case 'day:get':
      return { ok: true, value: map };
    case 'day:delete':
      return { ok: true, value: null, effects: { map: null } };
    default:
      return { ok: false, error: 'Unknown request.' };
  }
}

export { EVENT_LIMIT, RETENTION_DAYS };
