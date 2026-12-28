// Pure capture state helpers shared by the background worker and tests.
// Everything here is local: no network, no page content, only safe address
// metadata and the tab title the browser already shows.
import {
  sanitizeProjectUrl, researchAddress, exclusions, isInterstitial, cleanText, normalizeHost,
  retain, withheldRule, isGoogleSearchHost, DEFAULT_DAYS, RETENTION_DAYS, EVENT_LIMIT,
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

// Add one user-supplied site. URLs, paths and a leading www. are normalized
// to one canonical host so example.com covers every subdomain.
export function addExcludedHost(settings, host) {
  const current = normalizeSettings(settings);
  const clean = normalizeHost(host);
  if (!clean || current.excludedHosts.includes(clean)) return current;
  return { ...current, excludedHosts: [...current.excludedHosts, clean].slice(0, 100) };
}

export function removeExcludedHost(settings, host) {
  const current = normalizeSettings(settings);
  const name = normalizeHost(host) || String(host ?? '').trim().toLowerCase();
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

// Rich capture can hold search terms or extra address details. Turning rich
// capture off must remove them from stored history, not only from new visits.
// A search with no query has no safe page to reopen, so it is dropped.
function isSearchEvent(event) {
  if (event?.query) return true;
  try {
    const u = new URL(event?.reopenUrl || event?.url || '');
    return isGoogleSearchHost(u.hostname) && u.pathname === '/search' && [...u.searchParams.keys()].some(k => k === 'q');
  } catch { return false; }
}

export function redactRichEvents(events) {
  if (!Array.isArray(events)) return [];
  const out = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const search = isSearchEvent(event);
    const wasRich = search || event.rich === true || !!event.basic || event.exactKind === 'Section' || event.exactKind === 'Variant';
    if (!wasRich) { out.push(event); continue; }
    if (search) continue;
    const base = sanitizeProjectUrl(event.url || event.reopenUrl, []);
    if (!base?.reopenUrl) continue;
    const { rich, basic, query, pageTitle, description, headings, activeMs, switches, exactKind, ...rest } = event;
    const safeTitle = cleanText(pageTitle ?? '', 180);
    out.push({ ...rest, ...base, pageTitle: safeTitle || base.title });
  }
  return out;
}

// Append a visit, fold instant duplicates, and apply retention while protecting
// pages the user named, noted, moved or gave a next step.
export function addVisitResult(events, event, settings, now = event.time, keep = new Set()) {
  const rules = normalizeSettings(settings);
  const raw = Array.isArray(events) ? events : [];
  // Basic mode must not retain rich events left over from an earlier setting.
  const list = rules.richCapture ? raw : redactRichEvents(raw);
  const recent = [...list].reverse().find(e => e.reopenUrl === event.reopenUrl && !e.query);
  if (recent && event.time - recent.time < 60000) return { events: list, eventId: recent.id, folded: true };
  const sorted = [...list, event].sort((a, b) => a.time - b.time);
  const next = retain(sorted, Math.max(now, event.time), rules.days, keep);
  const stored = next.find(e => e.id === event.id);
  return { events: next, eventId: stored?.id ?? null, folded: false };
}

export function addVisit(events, event, settings, now = event.time, keep = new Set()) {
  return addVisitResult(events, event, settings, now, keep).events;
}

// A late tab title improves a slug label. If a page turns out to be a browser
// challenge screen after its title loads, remove it. Unsafe text is rejected.
export function updateTitle(events, id, rawTitle) {
  const list = Array.isArray(events) ? events : [];
  if (!id) return list;
  const title = cleanText(rawTitle ?? '', 180);
  if (!title) return list;
  if (isInterstitial(title)) return list.filter(e => e.id !== id);
  return list.map(e => {
    if (e.id !== id) return e;
    if (e.query) return e;
    if (e.pageTitle === title) return e;
    if (e.pageTitle && e.pageTitle !== e.title && e.pageTitle !== hostOf(e.reopenUrl)) return e;
    return { ...e, pageTitle: title };
  });
}

export function pruneEvents(events, settings, now = Date.now(), keep = new Set()) {
  if (!Array.isArray(events)) return [];
  const rules = normalizeSettings(settings);
  const safe = rules.richCapture ? events : redactRichEvents(events);
  return retain(safe, now, rules.days, keep);
}

// Capture ids that belong to pages the user touched in the saved map.
export function mapKeptIds(map) {
  const kept = new Set();
  if (!map || typeof map !== 'object') return kept;
  const events = Array.isArray(map.events) ? map.events : [];
  const groups = Array.isArray(map.groups) ? map.groups : [];
  const byId = new Map(events.filter(e => e && e.id).map(e => [e.id, e]));
  const add = id => { const captureId = byId.get(id)?.captureId; if (captureId) kept.add(captureId); };
  for (const e of events) if (e?.titleOverride) add(e.id);
  for (const g of groups) {
    if (g && (g.titleOverride || g.goal || (Array.isArray(g.facts) && g.facts.length))) {
      for (const id of Array.isArray(g.ids) ? g.ids : []) add(id);
    }
  }
  const addTarget = target => {
    add(target);
    for (const g of groups) if (g?.id === target) for (const id of Array.isArray(g.ids) ? g.ids : []) add(id);
  };
  for (const step of Array.isArray(map.steps) ? map.steps : []) {
    if (step?.target) addTarget(step.target);
  }
  const noteIds = new Set((Array.isArray(map.notes) ? map.notes : []).map(n => n?.id).filter(Boolean));
  for (const link of Array.isArray(map.links) ? map.links : []) {
    if (!link) continue;
    if (noteIds.has(link.a)) addTarget(link.b);
    else if (noteIds.has(link.b)) addTarget(link.a);
  }
  return kept;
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

export function snapshotEvents(events, settings, now = Date.now(), keep = new Set()) {
  const rules = normalizeSettings(settings);
  return pruneEvents(filterExcluded(events, rules), rules, now, keep)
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
  const keep = mapKeptIds(map);
  switch (message?.type) {
    case 'projects:status':
      return {
        ok: true,
        value: {
          ...settings,
          count: snapshotEvents(events, settings, now, keep).length,
          map: mapSummary(map),
        },
      };
    case 'projects:snapshot': {
      const visible = snapshotEvents(events, settings, now, keep);
      return {
        ok: true,
        value: {
          events: visible,
          excludedHosts: settings.excludedHosts,
          settings,
          count: visible.length,
        },
      };
    }
    case 'projects:settings:get':
      return { ok: true, value: settings };
    case 'projects:settings:set': {
      const incoming = message.settings && typeof message.settings === 'object' ? message.settings : {};
      let hosts;
      const rejectedHosts = [], overLimitHosts = [];
      if (Array.isArray(incoming.excludedHosts)) {
        const seen = new Set();
        hosts = [];
        for (const raw of incoming.excludedHosts) {
          if (raw == null) continue;
          if (typeof raw !== 'string') { rejectedHosts.push(String(raw)); continue; }
          if (!raw.trim()) continue;
          const host = normalizeHost(raw);
          if (!host) { rejectedHosts.push(raw.trim()); continue; }
          if (seen.has(host)) continue;
          seen.add(host);
          hosts.push(host);
        }
        overLimitHosts.push(...hosts.slice(100));
        hosts = hosts.slice(0, 100);
      }
      const next = normalizeSettings({ ...settings, ...incoming, ...(hosts !== undefined ? { excludedHosts: hosts } : {}) });
      const filtered = filterExcluded(events, next);
      const nextEvents = pruneEvents(filtered, next, now, keep);
      return {
        ok: true,
        value: next,
        effects: { events: nextEvents, removed: events.length - nextEvents.length },
        ...(rejectedHosts.length ? { rejectedHosts } : {}),
        ...(overLimitHosts.length ? { overLimitHosts } : {}),
      };
    }
    case 'projects:exclude': {
      const host = normalizeHost(message.host);
      if (!host) return { ok: false, error: 'Enter a site name such as example.com.' };
      if (settings.excludedHosts.includes(host)) {
        const filtered = filterExcluded(events, settings);
        return { ok: true, value: settings, host, alreadyExcluded: true, effects: { events: filtered, removed: events.length - filtered.length } };
      }
      if (settings.excludedHosts.length >= 100) return { ok: false, error: 'You can exclude up to 100 sites. Remove one first.' };
      const next = addExcludedHost(settings, host);
      const filtered = filterExcluded(events, next);
      return {
        ok: true,
        value: next,
        host,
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
      const validEntry = (value, listKey) => value && typeof value === 'object' && !Array.isArray(value) &&
        typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 100 &&
        (listKey !== 'groups' || Array.isArray(value.ids) && value.ids.every(id => typeof id === 'string'));
      const optionalList = key => next?.[key] === undefined || Array.isArray(next[key]);
      const invalidMap = !next || typeof next !== 'object' || Array.isArray(next) ||
        !Array.isArray(next.events) || !Array.isArray(next.groups) ||
        next.events.length > EVENT_LIMIT || next.groups.length > 4000 ||
        !next.events.every(e => validEntry(e, 'events')) ||
        !next.groups.every(g => validEntry(g, 'groups')) ||
        !['notes', 'links', 'hidden', 'steps', 'expanded'].every(optionalList) ||
        (next.positions !== undefined && (typeof next.positions !== 'object' || next.positions === null || Array.isArray(next.positions)));
      if (invalidMap) return { ok: false, error: 'Invalid map.' };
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
