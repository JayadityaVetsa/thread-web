// Pure capture state helpers shared by the background worker and tests.
// Everything here is local: no network, no page content, only safe address
// metadata and the tab title the browser already shows.
import {
  sanitizeProjectUrl, researchAddress, exclusions, isInterstitial, cleanText, normalizeHost,
  retain, withheldRule, isGoogleSearchHost, redactResearch, DEFAULT_DAYS, RETENTION_DAYS, EVENT_LIMIT,
  canonicalPageAddress,
} from '../../packages/core/capture.mjs';
import { MAP_LIMITS, SAFE_MAP_ID } from '../../packages/core/limits.mjs';

export const KEYS = Object.freeze({
  events: 'thread.capture.events',
  settings: 'thread.capture.settings',
  tabs: 'thread.capture.tabs',
  map: 'thread.day.capture',
  error: 'thread.capture.error',
});

export const DEFAULT_SETTINGS = Object.freeze({
  paused: false,
  days: DEFAULT_DAYS,
  richCapture: false,
  excludedHosts: [],
  onboardingDone: false,
});

export function normalizeSettings(raw = {}) {
  const days = typeof raw?.days === 'number' && RETENTION_DAYS.includes(raw.days) ? raw.days : DEFAULT_DAYS;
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

// Stored events must still satisfy the current capture, URL, and map event
// contract. Malformed legacy rows are dropped before retention, and duplicate
// IDs keep the first valid row so one title update cannot alter two pages.
function storedEventAllowed(event) {
  if (!isMapObject(event) || !isMapId(event.id) || event.id === 'loose') return false;
  if (!Number.isInteger(event.time) || event.time <= 0 || event.time >= 8640000000000000) return false;
  if (event.failed !== undefined && typeof event.failed !== 'boolean') return false;
  for (const [key, limit] of [['title', MAP_LIMITS.eventTitle], ['pageTitle', MAP_LIMITS.eventTitle], ['titleOverride', MAP_LIMITS.eventTitle], ['description', MAP_LIMITS.eventDescription], ['query', MAP_LIMITS.eventQuery], ['exactKind', MAP_LIMITS.eventExactKind]]) {
    if (event[key] !== undefined && !isMapText(event[key], limit)) return false;
  }
  if (event.headings !== undefined && (!Array.isArray(event.headings) || event.headings.length > MAP_LIMITS.eventHeadings || !event.headings.every(h => isMapText(h, MAP_LIMITS.eventHeading)))) return false;
  if (event.activeMs !== undefined && !isBoundedNumber(event.activeMs, 0, MAP_LIMITS.eventActiveMs)) return false;
  if (event.switches !== undefined && (!Number.isInteger(event.switches) || !isBoundedNumber(event.switches, 0, MAP_LIMITS.eventSwitches))) return false;
  if (event.rich !== undefined && typeof event.rich !== 'boolean') return false;
  if (event.captureId !== undefined && !isCaptureId(event.captureId)) return false;
  if (event.tabId !== undefined && !isBoundedNumber(event.tabId, 0, Number.MAX_SAFE_INTEGER)) return false;
  for (const key of ['linkParentId', 'sameTabParentId']) {
    if (event[key] !== undefined && (!isMapId(event[key]) || event[key] === event.id)) return false;
  }
  if (event.failed === true) {
    return canonicalPageAddress(event.url, { failed: true }) &&
      (event.reopenUrl === undefined || event.reopenUrl === null);
  }
  const urlOk = event.url === undefined || canonicalPageAddress(event.url);
  const reopenOk = event.reopenUrl === undefined || canonicalPageAddress(event.reopenUrl);
  return urlOk && reopenOk && (event.url !== undefined || event.reopenUrl !== undefined);
}

function uniqueStoredEvents(events) {
  const seen = new Set();
  const out = [];
  for (const event of events) {
    if (!storedEventAllowed(event) || seen.has(event.id)) continue;
    seen.add(event.id);
    out.push(event);
  }
  return out;
}

// Safe address saved while an interstitial title resolves. Never keep a URL
// that current privacy rules block.
export function safePendingUrl(row, settings) {
  const rules = normalizeSettings(settings);
  if (rules.paused) return null;
  const raw = typeof row?.url === 'string' ? row.url : '';
  if (!/^https:\/\//i.test(raw)) return null;
  try {
    const info = (rules.richCapture ? researchAddress : sanitizeProjectUrl)(raw, rules.excludedHosts);
    return info?.reopenUrl || null;
  } catch { return null; }
}

// The address a saved visit represents. A reopen URL carries the page's safe
// identity; a withheld query or fragment has reopenUrl null and falls back to
// its stored canonical address only for an exact URL match.
export function pageIdentity(info) {
  if (!info || typeof info !== 'object') return null;
  if (typeof info.reopenUrl === 'string' && info.reopenUrl) return info.reopenUrl;
  return typeof info.url === 'string' && info.url ? info.url : null;
}

// A late title applies only to the page the tab shows now. The tab address is
// re-sanitized and its safe reopen identity must equal the stored page's
// identity. Withheld URLs have no reopen identity, so they never match a base
// or homepage placeholder. A string target is compared strictly to the reopen
// identity as well.
export function pageAddressMatches(raw, target, settings) {
  if (typeof raw !== 'string' || !raw || (typeof target !== 'string' && (!target || typeof target !== 'object'))) return false;
  const expected = typeof target === 'string' ? target : pageIdentity(target);
  if (typeof expected !== 'string' || !expected) return false;
  const rules = normalizeSettings(settings);
  try {
    const info = (rules.richCapture ? researchAddress : sanitizeProjectUrl)(raw, rules.excludedHosts);
    if (!info) return false;
    const candidates = [];
    if (typeof info.reopenUrl === 'string' && info.reopenUrl) candidates.push(info.reopenUrl);
    if (typeof info.basic?.reopenUrl === 'string' && info.basic.reopenUrl) candidates.push(info.basic.reopenUrl);
    if (info.reopenUrl === undefined && typeof info.url === 'string' && info.url) candidates.push(info.url);
    return candidates.includes(expected);
  } catch { return false; }
}

export function redactRichEvents(events) {
  if (!Array.isArray(events)) return [];
  const out = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const search = isSearchEvent(event);
    const failed = event.failed === true;
    const wasRich = search || event.rich === true || !!event.basic || event.exactKind === 'Section' || event.exactKind === 'Variant';
    if (!failed && !wasRich) { out.push(event); continue; }
    if (search && !failed) continue;
    const safe = redactResearch(event);
    if (safe) out.push(safe);
  }
  return out;
}

// Append a visit, fold instant duplicates, and apply retention while protecting
// pages the user named, noted, moved or gave a next step.
export function addVisitResult(events, event, settings, now = event.time, keep = new Set()) {
  const rules = normalizeSettings(settings);
  const raw = Array.isArray(events) ? events.filter(e => e && typeof e === 'object' && !Array.isArray(e)) : [];
  // Basic mode must not retain rich events left over from an earlier setting.
  const list = uniqueStoredEvents(rules.richCapture ? raw : redactRichEvents(raw));
  const recent = [...list].reverse().find(e => e.reopenUrl === event.reopenUrl && !e.query);
  if (recent && event.time - recent.time < 60000) {
    // A folded duplicate still expires old visits and clears dangling parents.
    const cleaned = retain(list, Math.max(now, event.time), rules.days, keep);
    const stored = cleaned.find(e => e.id === recent.id);
    return { events: cleaned, eventId: stored?.id ?? null, folded: true };
  }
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
  const raw = Array.isArray(events) ? events.filter(e => e && typeof e === 'object' && !Array.isArray(e)) : [];
  const list = [];
  const seen = new Set();
  for (const event of raw) {
    if (typeof event.id === 'string') {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
    }
    list.push(event);
  }
  if (!id) return list;
  const title = cleanText(rawTitle ?? '', 180);
  if (!title) return list;
  if (isInterstitial(title)) return list.filter(e => e.id !== id);
  return list.map(e => {
    if (e.id !== id) return e;
    if (e.query) return e;
    if (e.pageTitle === title) return e;
    // Raw tab titles are provisional. Any later safe title replaces them.
    return { ...e, pageTitle: title };
  });
}

export function pruneEvents(events, settings, now = Date.now(), keep = new Set()) {
  if (!Array.isArray(events)) return [];
  const rules = normalizeSettings(settings);
  const safe = uniqueStoredEvents(rules.richCapture ? events : redactRichEvents(events));
  // Retention keeps the newest untouched visits, so stored legacy arrays must
  // be ordered first. Keep equal timestamps in their original order.
  const ordered = safe.map((event, index) => ({ event, index }))
    .sort((a, b) => (Number(a.event.time) || 0) - (Number(b.event.time) || 0) || a.index - b.index)
    .map(item => item.event);
  return retain(ordered, now, rules.days, keep);
}

// Compare the cleaned list with stored data so content-only cleanup is saved.
export function eventsEqual(a, b) {
  try { return JSON.stringify(Array.isArray(a) ? a : []) === JSON.stringify(Array.isArray(b) ? b : []); }
  catch { return false; }
}

// Capture ids that belong to pages the user touched in the saved map.
export function mapKeptIds(map) {
  const kept = new Set();
  if (!map || typeof map !== 'object') return kept;
  const events = Array.isArray(map.events) ? map.events : [];
  const groups = Array.isArray(map.groups) ? map.groups : [];
  const byId = new Map(events.filter(e => e && e.id).map(e => [e.id, e]));
  const add = id => { const captureId = byId.get(id)?.captureId; if (captureId !== undefined && captureId !== null && captureId !== '') kept.add(captureId); };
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
    if (!e || typeof e !== 'object') return false;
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
  return (Array.isArray(map?.steps) ? map.steps : []).filter(s => s && typeof s === 'object' && !s.done);
}

export function mapSummary(map) {
  if (!map || typeof map !== 'object' || !Array.isArray(map.groups)) return null;
  const steps = openSteps(map);
  return {
    name: typeof map.name === 'string' ? map.name : '',
    updated: Number.isFinite(map.updated) ? map.updated : 0,
    groups: map.groups.filter(g => g && typeof g === 'object').map(g => ({
      title: typeof g.titleOverride === 'string' && g.titleOverride ? g.titleOverride : typeof g.title === 'string' && g.title ? g.title : 'Untitled',
      count: Array.isArray(g.ids) ? g.ids.length : 0,
      goal: typeof g.goal === 'string' ? g.goal : '',
    })),
    visits: Array.isArray(map.events) ? map.events.length : 0,
    pending: steps.map(s => ({ body: typeof s.body === 'string' ? s.body : '', done: false })),
  };
}

const isMapObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const isMapId = value => typeof value === 'string' && SAFE_MAP_ID.test(value);
const isMapText = (value, limit) => typeof value === 'string' && value.length <= limit;
const isEventRefList = (value, eventIds, limit = EVENT_LIMIT) => Array.isArray(value) && value.length <= limit && new Set(value).size === value.length && value.every(id => typeof id === 'string' && eventIds.has(id));
const isHttpsUrl = value => canonicalPageAddress(value);
const isBoundedNumber = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isCaptureId = value => (typeof value === 'string' && value.length > 0 && value.length <= 100) || (typeof value === 'number' && Number.isFinite(value));

// Used by the background worker. Returns {ok, value} or {ok:false, error}.
// Kept pure so the message contract can be tested without Chrome. Validation
// enforces the shared limits and backup-restorable map shape.
export function validSavedMap(next) {
  if (!isMapObject(next)) return false;
  if (!Array.isArray(next.events) || !Array.isArray(next.groups)) return false;
  if (next.events.length < 1 || next.events.length > EVENT_LIMIT || next.groups.length < 1 || next.groups.length > 4000) return false;
  const eventIds = new Set(), failedIds = new Set(), groupIds = new Set(), noteIds = new Set(), claimed = new Set();
  for (const e of next.events) {
    if (!isMapObject(e) || !isMapId(e.id) || e.id === 'loose' || eventIds.has(e.id)) return false;
    if (!Number.isInteger(e.time) || e.time <= 0 || e.time >= 8640000000000000) return false;
    if (e.failed !== undefined && typeof e.failed !== 'boolean') return false;
    if (e.failed === true) {
      if (!canonicalPageAddress(e.url, { failed: true }) || (e.reopenUrl !== undefined && e.reopenUrl !== null)) return false;
    } else {
      const urlOk = e.url === undefined || canonicalPageAddress(e.url);
      const reopenOk = e.reopenUrl === undefined || canonicalPageAddress(e.reopenUrl);
      if (!urlOk || !reopenOk || (e.url === undefined && e.reopenUrl === undefined)) return false;
    }
    for (const [key, limit] of [['title', MAP_LIMITS.eventTitle], ['pageTitle', MAP_LIMITS.eventTitle], ['titleOverride', MAP_LIMITS.eventTitle], ['description', MAP_LIMITS.eventDescription], ['query', MAP_LIMITS.eventQuery], ['exactKind', MAP_LIMITS.eventExactKind]]) {
      if (e[key] !== undefined && !isMapText(e[key], limit)) return false;
    }
    if (e.headings !== undefined && (!Array.isArray(e.headings) || e.headings.length > MAP_LIMITS.eventHeadings || !e.headings.every(h => isMapText(h, MAP_LIMITS.eventHeading)))) return false;
    if (e.activeMs !== undefined && !isBoundedNumber(e.activeMs, 0, MAP_LIMITS.eventActiveMs)) return false;
    if (e.switches !== undefined && (!Number.isInteger(e.switches) || !isBoundedNumber(e.switches, 0, MAP_LIMITS.eventSwitches))) return false;
    if (e.rich !== undefined && typeof e.rich !== 'boolean') return false;
    if (e.captureId !== undefined && !isCaptureId(e.captureId)) return false;
    if (e.tabId !== undefined && !isBoundedNumber(e.tabId, 0, Number.MAX_SAFE_INTEGER)) return false;
    eventIds.add(e.id);
    if (e.failed === true) failedIds.add(e.id);
  }
  const usableIds = new Set([...eventIds].filter(id => !failedIds.has(id)));
  for (const e of next.events) {
    for (const key of ['linkParentId', 'sameTabParentId']) {
      if (e[key] !== undefined && (!isMapId(e[key]) || !eventIds.has(e[key]) || e[key] === e.id)) return false;
    }
  }
  for (const g of next.groups) {
    if (!isMapObject(g) || !isMapId(g.id) || groupIds.has(g.id) || eventIds.has(g.id)) return false;
    groupIds.add(g.id);
  }
  const notes = next.notes === undefined ? [] : next.notes;
  if (!Array.isArray(notes) || notes.length > 2000) return false;
  for (const n of notes) {
    if (!isMapObject(n) || !isMapId(n.id) || n.id === 'loose' || eventIds.has(n.id) || groupIds.has(n.id) || noteIds.has(n.id)) return false;
    if (!isMapText(n.title, MAP_LIMITS.noteTitle)) return false;
    if (n.kind !== undefined && !['note', 'word'].includes(n.kind)) return false;
    if (n.titleOverride !== undefined && !isMapText(n.titleOverride, MAP_LIMITS.noteTitleOverride)) return false;
    noteIds.add(n.id);
  }
  const knownTargets = new Set([...usableIds, ...groupIds, ...noteIds]);
  for (const g of next.groups) {
    if (!isMapText(g.title, MAP_LIMITS.groupTitle) || !Array.isArray(g.ids) || !g.ids.length) return false;
    if (g.titleOverride !== undefined && !isMapText(g.titleOverride, MAP_LIMITS.groupTitleOverride)) return false;
    if (g.kind !== undefined && (!isMapText(g.kind, MAP_LIMITS.groupKind) || !/^[a-z][a-z0-9-]*$/.test(g.kind))) return false;
    if (g.reason !== undefined && !isMapText(g.reason, MAP_LIMITS.groupReason)) return false;
    if (g.goal !== undefined && !isMapText(g.goal, MAP_LIMITS.groupGoal)) return false;
    if (g.days !== undefined && (!Array.isArray(g.days) || g.days.length > MAP_LIMITS.days || !g.days.every(day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)))) return false;
    if (g.sources !== undefined && !isEventRefList(g.sources, usableIds)) return false;
    if (g.facts !== undefined) {
      if (!Array.isArray(g.facts) || g.facts.length > MAP_LIMITS.facts) return false;
      for (const f of g.facts) {
        if (!isMapObject(f) || !isMapText(f.text, MAP_LIMITS.factText) || !isEventRefList(f.ids, usableIds)) return false;
        if (f.sourceIds !== undefined && !isEventRefList(f.sourceIds, usableIds)) return false;
      }
    }
    if (g.sections !== undefined) {
      if (!Array.isArray(g.sections) || g.sections.length > MAP_LIMITS.sections) return false;
      for (const s of g.sections) {
        if (!isMapObject(s) || !isMapText(s.title, MAP_LIMITS.sectionTitle)) return false;
        if (s.id !== undefined && !isMapText(s.id, MAP_LIMITS.sectionId)) return false;
        if (s.ids !== undefined && !isEventRefList(s.ids, usableIds)) return false;
        if (s.sourceIds !== undefined && !isEventRefList(s.sourceIds, usableIds)) return false;
        if (s.detail !== undefined && !isMapText(s.detail, MAP_LIMITS.sectionDetail)) return false;
        if (s.query !== undefined && !(typeof s.query === 'boolean' || isMapText(s.query, MAP_LIMITS.sectionQuery))) return false;
      }
    }
    if (g.options !== undefined) {
      if (!Array.isArray(g.options) || g.options.length > MAP_LIMITS.options) return false;
      for (const o of g.options) {
        if (Array.isArray(o)) {
          if (o.length !== 2 || !isMapText(o[0], MAP_LIMITS.optionId) || !isMapText(o[1], MAP_LIMITS.optionTitle)) return false;
          continue;
        }
        if (!isMapObject(o) || !isMapText(o.id, MAP_LIMITS.optionId) || !isMapText(o.title, MAP_LIMITS.optionTitle)) return false;
        if (o.sourceIds !== undefined && !isEventRefList(o.sourceIds, usableIds)) return false;
        if (o.ids !== undefined && !isEventRefList(o.ids, usableIds)) return false;
      }
    }
    if (g.nextQuestion !== undefined && g.nextQuestion !== null) {
      const q = g.nextQuestion;
      if (!isMapObject(q) || !isMapText(q.text, MAP_LIMITS.nextQuestion)) return false;
      if (q.ids !== undefined && !isEventRefList(q.ids, usableIds)) return false;
      if (q.sourceIds !== undefined && !isEventRefList(q.sourceIds, usableIds)) return false;
      if (q.from !== undefined && !isMapText(q.from, MAP_LIMITS.nextQuestionFrom)) return false;
    }
    if (g.recap !== undefined && g.recap !== null) {
      const r = g.recap;
      if (!isMapObject(r)) return false;
      for (const key of ['goal', 'statusText', 'question', 'shift']) if (r[key] !== undefined && !isMapText(r[key], MAP_LIMITS.recapText)) return false;
      if (r.status !== undefined && !isMapText(r.status, MAP_LIMITS.recapStatus)) return false;
      if (r.found !== undefined) {
        if (!Array.isArray(r.found) || r.found.length > MAP_LIMITS.recapFound) return false;
        for (const f of r.found) {
          if (!isMapObject(f) || !isMapText(f.text, MAP_LIMITS.recapText) || typeof f.sourceId !== 'string' || !usableIds.has(f.sourceId)) return false;
          if (f.ids !== undefined && !isEventRefList(f.ids, usableIds)) return false;
          if (f.sourceIds !== undefined && !isEventRefList(f.sourceIds, usableIds)) return false;
        }
      }
      if (r.connections !== undefined) {
        if (!Array.isArray(r.connections) || r.connections.length > MAP_LIMITS.recapConnections) return false;
        for (const c of r.connections) {
          if (typeof c === 'string') {
            if (!isMapText(c, MAP_LIMITS.connectionText)) return false;
            continue;
          }
          if (!isMapObject(c) || !isMapText(c.text, MAP_LIMITS.connectionText)) return false;
          if (c.kind !== undefined && !isMapText(c.kind, MAP_LIMITS.connectionKind)) return false;
          if (c.other !== undefined && (typeof c.other !== 'string' || !groupIds.has(c.other) || c.other === g.id)) return false;
          if (c.sourceIds !== undefined && !isEventRefList(c.sourceIds, usableIds)) return false;
          if (c.ids !== undefined && !isEventRefList(c.ids, usableIds)) return false;
        }
      }
      if (r.options !== undefined && (!Array.isArray(r.options) || r.options.length > MAP_LIMITS.options || !r.options.every(x => isMapText(x, MAP_LIMITS.optionTitle)))) return false;
    }
    const seen = new Set();
    for (const id of g.ids) {
      if (typeof id !== 'string' || !eventIds.has(id) || failedIds.has(id) || seen.has(id) || claimed.has(id)) return false;
      seen.add(id);
      claimed.add(id);
    }
  }
  for (const id of eventIds) if (!failedIds.has(id) && !claimed.has(id)) return false;
  const links = next.links === undefined ? [] : next.links;
  if (!Array.isArray(links) || links.length > 6000) return false;
  for (const l of links) {
    if (!isMapObject(l) || typeof l.a !== 'string' || typeof l.b !== 'string' || l.a === l.b || !knownTargets.has(l.a) || !knownTargets.has(l.b)) return false;
    if (l.ids !== undefined && !isEventRefList(l.ids, usableIds, MAP_LIMITS.linkIds)) return false;
    if (l.reason !== undefined && !isMapText(l.reason, MAP_LIMITS.linkReason)) return false;
    if (l.score !== undefined && (typeof l.score !== 'number' || !Number.isFinite(l.score) || Math.abs(l.score) > 1000000)) return false;
  }
  const hidden = next.hidden === undefined ? [] : next.hidden;
  if (!Array.isArray(hidden) || hidden.length > 6000) return false;
  for (const key of hidden) {
    if (!isMapText(key, MAP_LIMITS.hiddenKey)) return false;
    const parts = key.split(':');
    if (parts.length !== 2 || parts[0] === parts[1] || !parts.every(id => knownTargets.has(id))) return false;
  }
  const steps = next.steps === undefined ? [] : next.steps;
  if (!Array.isArray(steps) || steps.length > 2000) return false;
  for (const s of steps) {
    if (!isMapObject(s) || typeof s.target !== 'string' || !knownTargets.has(s.target)) return false;
    if (!isMapText(s.body, MAP_LIMITS.stepBody) || !s.body.trim() || typeof s.done !== 'boolean') return false;
  }
  const expanded = next.expanded === undefined ? [] : next.expanded;
  if (!Array.isArray(expanded) || expanded.length > 1 || !expanded.every(id => typeof id === 'string' && knownTargets.has(id))) return false;
  if (next.positions !== undefined) {
    if (!isMapObject(next.positions)) return false;
    for (const [key, pos] of Object.entries(next.positions)) {
      if (!knownTargets.has(key) || !isMapObject(pos)) return false;
      if (typeof pos.x !== 'number' || !Number.isFinite(pos.x) || typeof pos.y !== 'number' || !Number.isFinite(pos.y)) return false;
      if (Math.abs(pos.x) > 1000000 || Math.abs(pos.y) > 1000000) return false;
    }
  }
  if (next.name !== undefined && !isMapText(next.name, MAP_LIMITS.name)) return false;
  for (const key of ['demo', 'pasted']) if (next[key] !== undefined && typeof next[key] !== 'boolean') return false;
  for (const key of ['writer', 'uid']) if (next[key] !== undefined && !isMapId(next[key])) return false;
  if (next.revision !== undefined && next.revision !== null && !isMapId(next.revision)) return false;
  if (next.updated !== undefined && !isBoundedNumber(next.updated, 0, 8640000000000000)) return false;
  if (next.sources !== undefined) {
    if (!Array.isArray(next.sources) || next.sources.length > Math.min(MAP_LIMITS.sources, next.events.length)) return false;
    for (const pair of next.sources) {
      if (!Array.isArray(pair) || pair.length !== 2) return false;
      const [captureId, address] = pair;
      if (!(captureId === undefined || captureId === null || isCaptureId(captureId))) return false;
      if (!isHttpsUrl(address)) return false;
    }
  }
  return true;
}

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
          captureError: state.error && typeof state.error === 'object' ? {
            time: Number.isFinite(Number(state.error.time)) ? Number(state.error.time) : 0,
            message: 'Thread could not save recent data. Browser storage may be full or unavailable.',
          } : null,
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
      if (!isMapObject(message.settings)) return { ok: false, error: 'Settings must be an object.' };
      const incoming = message.settings;
      const allowed = new Set(['paused', 'days', 'richCapture', 'excludedHosts', 'onboardingDone']);
      for (const key of Object.keys(incoming)) {
        if (!allowed.has(key)) return { ok: false, error: 'Unknown setting: ' + (key.length > 40 ? key.slice(0, 40) + '…' : key) + '.' };
      }
      const patch = {};
      for (const key of ['paused', 'richCapture', 'onboardingDone']) {
        if (!Object.hasOwn(incoming, key) || incoming[key] === undefined) continue;
        if (typeof incoming[key] !== 'boolean') return { ok: false, error: key + ' must be true or false.' };
        patch[key] = incoming[key];
      }
      if (Object.hasOwn(incoming, 'days') && incoming.days !== undefined) {
        if (typeof incoming.days !== 'number' || !RETENTION_DAYS.includes(incoming.days)) {
          return { ok: false, error: 'Choose a retention period of 1, 3, 7, 14, 30, or 90 days.' };
        }
        patch.days = incoming.days;
      }
      let hosts;
      const rejectedHosts = [], overLimitHosts = [];
      if (Object.hasOwn(incoming, 'excludedHosts') && incoming.excludedHosts !== undefined) {
        if (!Array.isArray(incoming.excludedHosts)) return { ok: false, error: 'Excluded sites must be a list.' };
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
      if (rejectedHosts.length || overLimitHosts.length) {
        const errors = [];
        if (rejectedHosts.length) errors.push('These entries are not valid site names: ' + rejectedHosts.slice(0, 3).join(', ') + (rejectedHosts.length > 3 ? ' and ' + (rejectedHosts.length - 3) + ' more' : '') + '. Use a name like example.com.');
        if (overLimitHosts.length) errors.push('You can exclude up to 100 sites. Remove some entries first.');
        return {
          ok: false,
          error: errors.join(' '),
          ...(rejectedHosts.length ? { rejectedHosts } : {}),
          ...(overLimitHosts.length ? { overLimitHosts } : {}),
        };
      }
      const next = normalizeSettings({ ...settings, ...patch, ...(hosts !== undefined ? { excludedHosts: hosts } : {}) });
      const filtered = filterExcluded(events, next);
      const nextEvents = pruneEvents(filtered, next, now, keep);
      return {
        ok: true,
        value: next,
        effects: { events: nextEvents, removed: events.length - nextEvents.length },
      };
    }
    case 'projects:exclude': {
      const host = normalizeHost(message.host);
      if (!host) return { ok: false, error: 'Enter a site name such as example.com.' };
      if (settings.excludedHosts.includes(host)) {
        const filtered = pruneEvents(filterExcluded(events, settings), settings, now, keep);
        return { ok: true, value: settings, host, alreadyExcluded: true, effects: { events: filtered, removed: events.length - filtered.length } };
      }
      if (settings.excludedHosts.length >= 100) return { ok: false, error: 'You can exclude up to 100 sites. Remove one first.' };
      const next = addExcludedHost(settings, host);
      const filtered = pruneEvents(filterExcluded(events, next), next, now, keep);
      return {
        ok: true,
        value: next,
        host,
        effects: { events: filtered, removed: events.length - filtered.length },
      };
    }
    case 'projects:unexclude': {
      const next = removeExcludedHost(settings, message.host);
      return { ok: true, value: next, effects: { events: pruneEvents(events, next, now, keep) } };
    }
    case 'projects:clear':
      return { ok: true, value: { events: [] }, effects: { events: [] } };
    case 'projects:error:clear':
      return { ok: true, value: { cleared: true }, effects: { error: null } };
    case 'day:save': {
      const next = message.map;
      if (!validSavedMap(next)) return { ok: false, error: 'Invalid map.' };
      const current = isMapId(map?.revision) ? map.revision : null;
      if ((message.expected ?? null) !== current) return { ok: false, error: 'Map changed in another tab.' };
      return {
        ok: true,
        value: { ...next, revision: next.revision ?? null, updated: now },
        effects: { map: { ...next, revision: next.revision ?? null, updated: now } },
      };
    }
    case 'day:get':
      return { ok: true, value: map };
    case 'day:delete': {
      const current = isMapId(map?.revision) ? map.revision : null;
      if ((message.expected ?? null) !== current) return { ok: false, error: 'Map changed in another tab.' };
      return { ok: true, value: null, effects: { map: null } };
    }
    default:
      return { ok: false, error: 'Unknown request.' };
  }
}

export { EVENT_LIMIT, RETENTION_DAYS };
