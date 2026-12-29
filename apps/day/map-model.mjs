// Pure map helpers shared by the workspace and Node regression tests.
// Keep this module free of DOM and extension globals.
import { MAP_LIMITS, SAFE_MAP_ID } from '../../packages/core/limits.mjs';
import { canonicalPageAddress } from '../../packages/core/capture.mjs';

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
const isSafeId = value => typeof value === 'string' && SAFE_MAP_ID.test(value);
const clone = value => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
const unique = list => [...new Set(list)];
const cleanText = value => typeof value === 'string' ? value.trim() : '';
const cleanLimit = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
const isHttpsUrl = value => canonicalPageAddress(value);
const isBoundedNumber = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isCaptureId = value => (typeof value === 'string' && value.length > 0 && value.length <= 100) || (typeof value === 'number' && Number.isFinite(value));

export const WORKSPACE_LIMITS = Object.freeze({ notes: 2000, groups: 4000, links: 6000 });
export function workspaceLimitMessage(kind) {
  if (kind === 'notes') return 'This map is at the 2,000-note limit. Remove a note before adding another.';
  if (kind === 'groups') return 'This map is at the 4,000-theme limit. Remove a theme before adding another.';
  if (kind === 'links') return 'This map is at the 6,000-link limit. Remove a link before adding another.';
  if (kind === 'hidden') return 'This map is at the 6,000-hidden-link limit. Show a link before removing another.';
  return 'This map has reached a size limit.';
}
export function workspaceSaveProblem(map) {
  if (!isRecord(map) || !Array.isArray(map.events) || !map.events.length || map.events.length > 2000) return 'This map has invalid or too many visits.';
  if (!Array.isArray(map.groups) || !map.groups.length || map.groups.length > WORKSPACE_LIMITS.groups) return 'This map has invalid or too many themes.';
  if (map.notes !== undefined && (!Array.isArray(map.notes) || map.notes.length > WORKSPACE_LIMITS.notes)) return 'This map has too many notes.';
  if (map.links !== undefined && (!Array.isArray(map.links) || map.links.length > WORKSPACE_LIMITS.links)) return 'This map has too many links.';
  if (map.steps !== undefined && (!Array.isArray(map.steps) || map.steps.length > 2000)) return 'This map has too many next steps.';
  if (map.sources !== undefined && (!Array.isArray(map.sources) || map.sources.length > Math.min(MAP_LIMITS.sources, map.events.length))) return 'This map has too many capture links.';
  const known = new Set();
  for (const e of map.events) if (isRecord(e) && e.failed !== true && typeof e.id === 'string' && (e.reopenUrl || e.url)) known.add(e.id);
  for (const g of map.groups) if (isRecord(g) && typeof g.id === 'string') known.add(g.id);
  if (Array.isArray(map.notes)) for (const n of map.notes) if (isRecord(n) && typeof n.id === 'string') known.add(n.id);
  const hidden = map.hidden === undefined ? [] : map.hidden;
  if (!Array.isArray(hidden) || hidden.length > MAP_LIMITS.hidden) return 'This map has too many hidden links.';
  const seenHidden = new Set();
  for (const key of hidden) {
    if (typeof key !== 'string' || key.length > MAP_LIMITS.hiddenKey) return 'This map has invalid hidden links.';
    const parts = key.split(':');
    if (parts.length !== 2 || parts[0] === parts[1] || !parts.every(id => known.has(id))) return 'This map has invalid hidden links.';
    const canonical = parts.slice().sort().join(':');
    if (seenHidden.has(canonical)) return 'This map has invalid hidden links.';
    seenHidden.add(canonical);
  }
  const expanded = map.expanded === undefined ? [] : map.expanded;
  if (!Array.isArray(expanded) || expanded.length > 1 || !expanded.every(id => typeof id === 'string' && known.has(id))) return 'This map has invalid expanded themes.';
  return '';
}
export function remapHiddenLinks(keys, mapId, known) {
  const valid = known instanceof Set ? id => known.has(id) : typeof known === 'function' ? known : () => false;
  const out = [], seen = new Set();
  for (const key of Array.isArray(keys) ? keys : []) {
    if (typeof key !== 'string') continue;
    const parts = key.split(':');
    if (parts.length !== 2) continue;
    const a = mapId(parts[0]), b = mapId(parts[1]);
    if (a === b || !valid(a) || !valid(b)) continue;
    const next = [a, b].sort().join(':');
    if (seen.has(next)) continue;
    seen.add(next); out.push(next);
    if (out.length >= MAP_LIMITS.hidden) break;
  }
  return out;
}
export function normalizeRevision(value) {
  return typeof value === 'string' && SAFE_MAP_ID.test(value) ? value : null;
}
export function groupQuestion(group) {
  if (!isRecord(group)) return { text: '', target: '', source: '' };
  const recap = isRecord(group.recap) && typeof group.recap.question === 'string' && group.recap.question.trim() ? group.recap.question : '';
  const next = isRecord(group.nextQuestion) && typeof group.nextQuestion.text === 'string' && group.nextQuestion.text.trim() ? group.nextQuestion.text : '';
  if (recap) return { text: recap, target: group.id ?? '', source: 'recap' };
  if (next) return { text: next, target: group.id ?? '', source: 'nextQuestion' };
  return { text: '', target: '', source: '' };
}

export function mapDisplayName(map) {
  if (!isRecord(map)) return '';
  if (typeof map.name === 'string' && map.name.trim()) return map.name;
  if (map.demo) return 'Sample day';
  const main = Array.isArray(map.groups) ? map.groups.find(g => g && g.id !== 'loose') : null;
  return cleanText(main?.titleOverride) || cleanText(main?.title) || 'Reading list';
}

export function searchTitle(entry, labelFn) {
  if (!isRecord(entry)) return '';
  if (cleanText(entry.titleOverride)) return cleanText(entry.titleOverride);
  if (entry.reopenUrl && typeof labelFn === 'function') {
    const label = cleanText(labelFn(entry));
    if (label) return label;
  }
  if (cleanText(entry.pageTitle)) return cleanText(entry.pageTitle);
  if (cleanText(entry.title)) return cleanText(entry.title);
  if (typeof labelFn === 'function') return cleanText(labelFn(entry));
  return '';
}

const unavailableInfo = () => ({ readable: false, title: 'Unavailable map', visits: 0, firstTime: null, pendingSteps: 0 });

// Normalize a stored entry once for library lists and workspace opening.
export function storedMapRecord(map) {
  const unavailable = { info: unavailableInfo(), view: null };
  let normalized;
  try { normalized = normalizeStoredMap(map); } catch { return unavailable; }
  const events = normalized.events;
  if (!events.some(e => e.failed !== true && !!(e.reopenUrl || e.url))) return unavailable;
  return {
    info: {
      readable: true,
      title: mapDisplayName(normalized) || 'Saved map',
      visits: events.length,
      firstTime: Math.min(...events.map(e => Number(e.time))),
      pendingSteps: normalized.steps.filter(s => !s.done).length,
    },
    view: normalized,
  };
}

// Safe summary for stored library entries. A record is readable only when
// the same normalization used by opening it succeeds and it has a usable page.
// Malformed records get a clear unavailable state instead.
export function storedMapInfo(map) {
  return storedMapRecord(map).info;
}

// Text fields included in workspace search beyond titles and addresses.
export function researchSearchFields(entry) {
  const fields = [];
  if (!isRecord(entry)) return fields;
  const add = value => { if (typeof value === 'string' && value.trim()) fields.push(value); };
  add(entry.goal);
  if (Array.isArray(entry.facts)) for (const fact of entry.facts) if (isRecord(fact)) add(fact.text);
  if (Array.isArray(entry.sections)) for (const section of entry.sections) {
    if (!isRecord(section)) continue;
    add(section.title);
    add(section.detail);
  }
  if (Array.isArray(entry.options)) for (const option of entry.options) if (isRecord(option)) add(option.title);
  if (isRecord(entry.nextQuestion)) add(entry.nextQuestion.text);
  if (isRecord(entry.recap)) {
    for (const key of ['goal', 'statusText', 'question', 'shift']) add(entry.recap[key]);
    if (Array.isArray(entry.recap.found)) for (const found of entry.recap.found) if (isRecord(found)) add(found.text);
    if (Array.isArray(entry.recap.connections)) for (const connection of entry.recap.connections) {
      add(typeof connection === 'string' ? connection : connection?.text);
    }
    if (Array.isArray(entry.recap.options)) for (const option of entry.recap.options) add(option);
  }
  return unique(fields);
}

// Validate and normalize a saved map before it reaches rendering code. Missing
// optional collections from older maps become empty collections. Old maps with
// overlapping groups are repaired so each visit has one owner; structural
// damage fails with a clear error.
export function normalizeStoredMap(raw) {
  const fail = message => { throw Error(message + ' Download a copy or start fresh.'); };
  if (!isRecord(raw)) fail('This saved map is not valid.');
  if (!Array.isArray(raw.events) || !raw.events.length) fail('This saved map has no visits.');
  if (raw.events.length > 2000) fail('This saved map has too many visits.');
  if (!Array.isArray(raw.groups) || !raw.groups.length) fail('This saved map has no themes.');
  if (raw.groups.length > 4000) fail('This saved map has too many themes.');

  const eventIds = new Set(), failedIds = new Set();
  const events = raw.events.map(event => {
    const time = typeof event?.time === 'number' ? event.time :
      typeof event?.time === 'string' && event.time.trim() ? Number(event.time) : NaN;
    if (!isRecord(event) || !isSafeId(event.id) || event.id === 'loose' || !Number.isInteger(time) || time <= 0 || time >= 8640000000000000) {
      fail('This saved map has invalid visit data.');
    }
    if (eventIds.has(event.id)) fail('This saved map repeats a visit id.');
    if (event.failed !== undefined && typeof event.failed !== 'boolean') fail('This saved map has invalid visit data.');
    eventIds.add(event.id);
    const failed = event.failed === true;
    if (failed) {
      if (!canonicalPageAddress(event.url, { failed: true }) || (event.reopenUrl !== undefined && event.reopenUrl !== null)) {
        fail('This saved map has invalid visit data.');
      }
      failedIds.add(event.id);
    } else {
      if ((event.url !== undefined && !isHttpsUrl(event.url)) ||
          (event.reopenUrl !== undefined && !isHttpsUrl(event.reopenUrl)) ||
          (!isHttpsUrl(event.url) && !isHttpsUrl(event.reopenUrl))) {
        fail('This saved map has invalid visit data.');
      }
    }
    const clean = { ...event, time };
    if (failed) {
      clean.failed = true;
      clean.reopenUrl = null;
    } else delete clean.failed;
    for (const [key, limit] of [['title', MAP_LIMITS.eventTitle], ['pageTitle', MAP_LIMITS.eventTitle],
      ['titleOverride', MAP_LIMITS.eventTitle], ['description', MAP_LIMITS.eventDescription],
      ['query', MAP_LIMITS.eventQuery], ['exactKind', MAP_LIMITS.eventExactKind]]) {
      if (typeof clean[key] === 'string') clean[key] = clean[key].slice(0, limit);
      else if (key in clean) delete clean[key];
    }
    if ('headings' in clean) {
      if (Array.isArray(clean.headings)) {
        const headings = clean.headings.filter(h => typeof h === 'string').map(h => h.slice(0, MAP_LIMITS.eventHeading)).slice(0, MAP_LIMITS.eventHeadings);
        if (headings.length) clean.headings = headings;
        else delete clean.headings;
      } else delete clean.headings;
    }
    if ('activeMs' in clean && !isBoundedNumber(clean.activeMs, 0, MAP_LIMITS.eventActiveMs)) delete clean.activeMs;
    if ('switches' in clean && (!Number.isInteger(clean.switches) || !isBoundedNumber(clean.switches, 0, MAP_LIMITS.eventSwitches))) delete clean.switches;
    if ('rich' in clean && typeof clean.rich !== 'boolean') delete clean.rich;
    if ('captureId' in clean && !isCaptureId(clean.captureId)) delete clean.captureId;
    if ('tabId' in clean && !isBoundedNumber(clean.tabId, 0, Number.MAX_SAFE_INTEGER)) delete clean.tabId;
    return clean;
  });
  events.sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const eventIdSet = new Set(events.map(event => event.id));
  const usableIds = new Set(events.filter(event => event.failed !== true).map(event => event.id));
  for (const event of events) {
    for (const key of ['linkParentId', 'sameTabParentId']) {
      if (event[key] !== undefined && (!isSafeId(event[key]) || event[key] === event.id || !eventIdSet.has(event[key]))) delete event[key];
    }
  }

  const seenGroups = new Set(), rawGroupIds = new Set(), groupIds = new Set(), claimed = new Set();
  const groupAlias = new Map(), owner = new Map(), groups = [];
  for (const group of raw.groups) {
    if (!isRecord(group) || !isSafeId(group.id) || !Array.isArray(group.ids) || !group.ids.every(id => typeof id === 'string')) {
      fail('This saved map has invalid theme data.');
    }
    if (seenGroups.has(group.id)) fail('This saved map repeats a theme id.');
    if (eventIds.has(group.id)) fail('This saved map repeats an item id.');
    seenGroups.add(group.id);
    rawGroupIds.add(group.id);
    for (const id of group.ids) {
      if (!eventIds.has(id)) fail('This saved map points to a missing visit.');
    }
    const uniqueIds = unique(group.ids);
    const ids = [];
    for (const id of uniqueIds) {
      if (failedIds.has(id) || claimed.has(id)) continue;
      claimed.add(id);
      ids.push(id);
    }
    if (!ids.length) {
      // A dropped theme keeps a link to the first theme that took its visits.
      const firstOwner = uniqueIds.map(id => owner.get(id)).find(Boolean);
      if (firstOwner) groupAlias.set(group.id, firstOwner);
      continue;
    }
    groupIds.add(group.id);
    for (const id of ids) owner.set(id, group.id);
    groups.push({
      ...group,
      title: typeof group.title === 'string' ? group.title.slice(0, MAP_LIMITS.groupTitle) : 'Untitled',
      ids,
    });
  }

  const rawNotes = raw.notes === undefined ? [] : raw.notes;
  if (!Array.isArray(rawNotes) || rawNotes.length > 2000) fail('This saved map has invalid notes.');
  const noteIds = new Set(), notes = [];
  for (const note of rawNotes) {
    if (!isRecord(note) || !isSafeId(note.id) || note.id === 'loose') fail('This saved map has invalid notes.');
    if (eventIds.has(note.id) || rawGroupIds.has(note.id) || noteIds.has(note.id)) fail('This saved map repeats an item id.');
    noteIds.add(note.id);
    const clean = {
      ...note,
      title: typeof note.title === 'string' ? note.title.slice(0, MAP_LIMITS.noteTitle) : '',
      kind: note.kind === 'word' ? 'word' : 'note',
    };
    if (typeof note.titleOverride === 'string') clean.titleOverride = note.titleOverride.slice(0, MAP_LIMITS.noteTitleOverride);
    else delete clean.titleOverride;
    notes.push(clean);
  }

  // Older maps can leave a usable page outside every theme. Add those pages to
  // the reading list so every saved page has one owner and backups restore.
  const unowned = [...eventIds].filter(id => !failedIds.has(id) && !claimed.has(id));
  if (unowned.length) {
    let loose = groups.find(g => g.id === 'loose');
    if (!loose) {
      let id = 'loose', n = 1;
      while (groupIds.has(id) || noteIds.has(id) || eventIds.has(id)) id = 'loose-' + (++n);
      loose = { id, title: 'Reading list', ids: [] };
      groupIds.add(id);
      groups.push(loose);
    }
    for (const id of unowned) {
      loose.ids.push(id);
      claimed.add(id);
    }
  }
  if (!groups.length) fail('This saved map has no themes.');

  const known = id => eventIds.has(id) || groupIds.has(id) || noteIds.has(id);
  // References to a dropped theme point to its first owner when possible.
  // Empty or unknown references return null or undefined for the caller.
  const resolveRef = id => {
    if (typeof id !== 'string') return undefined;
    if (noteIds.has(id)) return id;
    if (groupAlias.has(id)) return groupAlias.get(id);
    if (groupIds.has(id)) return id;
    if (rawGroupIds.has(id)) return null;
    if (eventIds.has(id)) return usableIds.has(id) ? id : null;
    return undefined;
  };
  const resolveGroupRef = id => {
    if (typeof id !== 'string') return null;
    if (groupAlias.has(id)) return groupAlias.get(id);
    if (rawGroupIds.has(id) && !groupIds.has(id)) return null;
    return groupIds.has(id) ? id : null;
  };
  const cleanRefs = (value, valid) => unique((Array.isArray(value) ? value : []).filter(id => typeof id === 'string' && valid(id)));
  const cleanMetadata = group => {
    const next = { ...group };
    if (Array.isArray(group.sources)) next.sources = cleanRefs(group.sources, id => usableIds.has(id));
    else delete next.sources;
    for (const [key, limit] of [['goal', MAP_LIMITS.groupGoal], ['reason', MAP_LIMITS.groupReason], ['titleOverride', MAP_LIMITS.groupTitleOverride]]) {
      if (key in next) {
        if (typeof next[key] === 'string') next[key] = next[key].slice(0, limit);
        else delete next[key];
      }
    }
    if (typeof next.kind === 'string') {
      if (!/^[a-z][a-z0-9-]*$/.test(next.kind) || next.kind.length > MAP_LIMITS.groupKind) delete next.kind;
    } else delete next.kind;
    if (Array.isArray(group.days)) next.days = group.days.filter(day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)).slice(0, MAP_LIMITS.days);
    else delete next.days;

    if ('facts' in group) {
      const facts = [];
      for (const f of Array.isArray(group.facts) ? group.facts : []) {
        if (!isRecord(f) || typeof f.text !== 'string') continue;
        const item = { ...f, text: f.text.slice(0, MAP_LIMITS.factText) };
        let rawRefs = false, empty = true;
        for (const key of ['ids', 'sourceIds']) {
          if (Array.isArray(f[key])) {
            if (f[key].length) rawRefs = true;
            item[key] = cleanRefs(f[key], id => usableIds.has(id));
            if (item[key].length) empty = false;
          } else delete item[key];
        }
        if (rawRefs && empty) continue;
        if (!Array.isArray(item.ids) && Array.isArray(item.sourceIds)) item.ids = [...item.sourceIds];
        if (!Array.isArray(item.ids)) item.ids = [];
        facts.push(item);
      }
      next.facts = facts.slice(0, MAP_LIMITS.facts);
    }

    if ('sections' in group) {
      const sections = [];
      for (const s of Array.isArray(group.sections) ? group.sections : []) {
        if (!isRecord(s) || typeof s.title !== 'string') continue;
        const item = { ...s, title: s.title.slice(0, MAP_LIMITS.sectionTitle) };
        if (typeof item.id === 'string') item.id = item.id.slice(0, MAP_LIMITS.sectionId);
        else delete item.id;
        let rawRefs = false, empty = true;
        for (const key of ['ids', 'sourceIds']) {
          if (Array.isArray(s[key])) {
            if (s[key].length) rawRefs = true;
            item[key] = cleanRefs(s[key], id => usableIds.has(id));
            if (item[key].length) empty = false;
          } else delete item[key];
        }
        if (rawRefs && empty) continue;
        if ('detail' in item) {
          if (typeof item.detail === 'string') item.detail = item.detail.slice(0, MAP_LIMITS.sectionDetail);
          else delete item.detail;
        }
        if (item.query !== undefined) {
          if (typeof item.query === 'string') item.query = item.query.slice(0, MAP_LIMITS.sectionQuery);
          else if (typeof item.query !== 'boolean') delete item.query;
        }
        if (!Array.isArray(item.ids) && Array.isArray(item.sourceIds)) item.ids = [...item.sourceIds];
        sections.push(item);
      }
      next.sections = sections.slice(0, MAP_LIMITS.sections);
    }

    if ('options' in group) {
      const options = [];
      for (const o of Array.isArray(group.options) ? group.options : []) {
        let item;
        if (Array.isArray(o) && o.length >= 2 && typeof o[0] === 'string' && typeof o[1] === 'string') {
          item = { id: o[0].slice(0, MAP_LIMITS.optionId), title: o[1].slice(0, MAP_LIMITS.optionTitle) };
        } else if (isRecord(o) && typeof o.id === 'string' && typeof o.title === 'string') {
          item = { ...o, id: o.id.slice(0, MAP_LIMITS.optionId), title: o.title.slice(0, MAP_LIMITS.optionTitle) };
        } else continue;
        let rawRefs = false, empty = true;
        for (const key of ['sourceIds', 'ids']) {
          if (Array.isArray(o[key])) {
            if (o[key].length) rawRefs = true;
            item[key] = cleanRefs(o[key], id => usableIds.has(id));
            if (item[key].length) empty = false;
          } else if (key in item) delete item[key];
        }
        if (rawRefs && empty) continue;
        options.push(item);
      }
      next.options = options.slice(0, MAP_LIMITS.options);
    }

    if ('nextQuestion' in group) {
      if (isRecord(group.nextQuestion) && typeof group.nextQuestion.text === 'string') {
        const q = { ...group.nextQuestion, text: group.nextQuestion.text.slice(0, MAP_LIMITS.nextQuestion) };
        q.ids = cleanRefs(q.ids, id => usableIds.has(id));
        if (Array.isArray(q.sourceIds)) q.sourceIds = cleanRefs(q.sourceIds, id => usableIds.has(id));
        else delete q.sourceIds;
        if (typeof q.from === 'string') q.from = q.from.slice(0, MAP_LIMITS.nextQuestionFrom);
        else delete q.from;
        next.nextQuestion = q;
      } else delete next.nextQuestion;
    }

    if ('recap' in group) {
      if (isRecord(group.recap)) {
        const r = { ...group.recap };
        for (const key of ['goal', 'status', 'statusText', 'question', 'shift']) {
          if (key in r) {
            if (typeof r[key] === 'string') r[key] = r[key].slice(0, key === 'status' ? MAP_LIMITS.recapStatus : MAP_LIMITS.recapText);
            else delete r[key];
          }
        }
        if ('found' in r) {
          r.found = (Array.isArray(r.found) ? r.found : []).flatMap(f => {
            if (!isRecord(f) || typeof f.text !== 'string' || typeof f.sourceId !== 'string' || !usableIds.has(f.sourceId)) return [];
            const item = { ...f, text: f.text.slice(0, MAP_LIMITS.recapText), sourceId: f.sourceId };
            for (const key of ['ids', 'sourceIds']) {
              if (Array.isArray(f[key])) item[key] = cleanRefs(f[key], id => usableIds.has(id));
              else if (key in item) delete item[key];
            }
            return [item];
          }).slice(0, MAP_LIMITS.recapFound);
        }
        if ('connections' in r) {
          r.connections = (Array.isArray(r.connections) ? r.connections : []).flatMap(c => {
            if (typeof c === 'string') return [c.slice(0, MAP_LIMITS.connectionText)];
            if (!isRecord(c) || typeof c.text !== 'string') return [];
            const item = { ...c, text: c.text.slice(0, MAP_LIMITS.connectionText) };
            if (typeof item.kind === 'string') item.kind = item.kind.slice(0, MAP_LIMITS.connectionKind);
            else if ('kind' in item) delete item.kind;
            if (typeof item.other === 'string') {
              const ref = resolveGroupRef(item.other);
              if (ref && ref !== group.id) item.other = ref;
              else delete item.other;
            } else if ('other' in item) delete item.other;
            for (const key of ['ids', 'sourceIds']) {
              if (Array.isArray(c[key])) item[key] = cleanRefs(c[key], id => usableIds.has(id));
              else if (key in item) delete item[key];
            }
            return [item];
          }).slice(0, MAP_LIMITS.recapConnections);
        }
        if ('options' in r) r.options = (Array.isArray(r.options) ? r.options : []).filter(x => typeof x === 'string').slice(0, MAP_LIMITS.options).map(x => x.slice(0, MAP_LIMITS.optionTitle));
        next.recap = r;
      } else delete next.recap;
    }
    return next;
  };

  const rawLinks = raw.links === undefined ? [] : raw.links;
  if (!Array.isArray(rawLinks) || rawLinks.length > 6000) fail('This saved map has invalid links.');
  const links = rawLinks.flatMap(link => {
    if (!isRecord(link) || typeof link.a !== 'string' || typeof link.b !== 'string') {
      fail('This saved map has invalid links.');
    }
    const a = resolveRef(link.a), b = resolveRef(link.b);
    if (a === null || b === null) return [];
    if (a === undefined || b === undefined) fail('This saved map has invalid links.');
    if (a === b) return [];
    if (link.ids !== undefined && !Array.isArray(link.ids)) fail('This saved map has invalid links.');
    const clean = { ...link, a, b };
    if (Array.isArray(link.ids)) clean.ids = cleanRefs(link.ids, id => usableIds.has(id)).slice(0, MAP_LIMITS.linkIds);
    clean.reason = typeof link.reason === 'string' ? link.reason.slice(0, MAP_LIMITS.linkReason) : '';
    if (typeof link.score !== 'number' || !Number.isFinite(link.score) || Math.abs(link.score) > 1000000) delete clean.score;
    return [clean];
  });

  const rawHidden = raw.hidden === undefined ? [] : raw.hidden;
  if (!Array.isArray(rawHidden) || rawHidden.length > 6000 || !rawHidden.every(key => typeof key === 'string')) fail('This saved map has invalid hidden links.');
  const cleanHidden = rawHidden.flatMap(key => {
    const parts = key.split(':');
    if (parts.length !== 2) return [];
    const refs = parts.map(resolveRef);
    if (refs.some(ref => !ref)) return [];
    if (refs[0] === refs[1]) return [];
    return [refs.slice().sort().join(':')];
  });

  const rawExpanded = raw.expanded === undefined ? [] : raw.expanded;
  if (!Array.isArray(rawExpanded) || rawExpanded.length > 4000 || !rawExpanded.every(id => typeof id === 'string')) fail('This saved map has invalid expanded themes.');
  const expanded = unique(rawExpanded.flatMap(id => {
    const ref = resolveRef(id);
    if (ref === undefined) fail('This saved map has invalid expanded themes.');
    return ref ? [ref] : [];
  })).slice(0, 1);

  const rawSteps = raw.steps === undefined ? [] : raw.steps;
  if (!Array.isArray(rawSteps) || rawSteps.length > 2000) fail('This saved map has invalid next steps.');
  const steps = [];
  for (const step of rawSteps) {
    if (!isRecord(step) || typeof step.target !== 'string' || typeof step.body !== 'string' || typeof step.done !== 'boolean') {
      fail('This saved map has invalid next steps.');
    }
    const body = step.body.trim().slice(0, MAP_LIMITS.stepBody);
    const target = resolveRef(step.target);
    if (body && target) steps.push({ target, body, done: step.done });
  }

  const positions = raw.positions === undefined ? {} : raw.positions;
  if (!isRecord(positions)) fail('This saved map has invalid layout data.');
  const cleanPositionEntries = [];
  for (const [id, point] of Object.entries(positions)) {
    const ref = resolveRef(id);
    if (!ref || !isRecord(point) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (Math.abs(point.x) > 1000000 || Math.abs(point.y) > 1000000) continue;
    cleanPositionEntries.push([ref, { x: point.x, y: point.y }]);
  }
  // Object.fromEntries creates own data properties, never prototype setters.
  const cleanPositions = Object.fromEntries(cleanPositionEntries);

  const sources = [];
  if (Array.isArray(raw.sources)) {
    for (const pair of raw.sources.slice(0, Math.min(MAP_LIMITS.sources, events.length))) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [captureId, address] = pair;
      if (!(captureId === undefined || captureId === null || isCaptureId(captureId)) || !isHttpsUrl(address)) continue;
      sources.push([captureId, address]);
    }
  }
  const normalized = {
    ...raw,
    events, groups: groups.map(cleanMetadata), notes, links,
    hidden: unique(cleanHidden),
    expanded,
    steps, positions: cleanPositions,
    name: typeof raw.name === 'string' ? raw.name.slice(0, MAP_LIMITS.name) : '',
    pasted: raw.pasted === true,
    sources,
  };
  if ('demo' in normalized && typeof normalized.demo !== 'boolean') delete normalized.demo;
  for (const key of ['writer', 'uid']) if (normalized[key] !== undefined && !isSafeId(normalized[key])) delete normalized[key];
  if (normalized.revision !== undefined && normalized.revision !== null && !isSafeId(normalized.revision)) delete normalized.revision;
  if (normalized.updated !== undefined && !isBoundedNumber(normalized.updated, 0, 8640000000000000)) delete normalized.updated;
  return normalized;
}

// Remove references to a removed page from every theme's research metadata.
// Empty sections, options, facts, and findings are dropped; goal text stays.
export function removeItemReferences(groups, id) {
  if (!Array.isArray(groups)) return groups;
  const dropRemoved = value => value.filter(v => v !== id);
  const cleanRecord = (record, keys) => {
    if (!isRecord(record)) return null;
    const next = { ...record };
    let had = false, empty = true;
    for (const key of keys) {
      if (Array.isArray(record[key])) {
        had = true;
        next[key] = unique(dropRemoved(record[key].filter(v => typeof v === 'string')));
        if (next[key].length) empty = false;
      } else if (key in next) delete next[key];
    }
    return had && empty ? null : next;
  };
  for (const g of groups) {
    if (!isRecord(g)) continue;
    if (Array.isArray(g.sources)) {
      g.sources = unique(dropRemoved(g.sources.filter(v => typeof v === 'string')));
      if (!g.sources.length) delete g.sources;
    }
    if (Array.isArray(g.facts)) {
      g.facts = g.facts.map(f => cleanRecord(f, ['ids', 'sourceIds'])).filter(Boolean);
      if (!g.facts.length) delete g.facts;
    }
    if (Array.isArray(g.sections)) {
      g.sections = g.sections.map(s => cleanRecord(s, ['ids', 'sourceIds'])).filter(Boolean);
      if (!g.sections.length) delete g.sections;
    }
    if (Array.isArray(g.options)) {
      g.options = g.options.map(o => {
        if (!isRecord(o)) return null;
        const next = cleanRecord(o, ['sourceIds', 'ids']);
        return next;
      }).filter(Boolean);
      if (!g.options.length) delete g.options;
    }
    if (isRecord(g.nextQuestion)) {
      const q = { ...g.nextQuestion };
      for (const key of ['ids', 'sourceIds']) {
        if (Array.isArray(q[key])) q[key] = unique(dropRemoved(q[key].filter(v => typeof v === 'string')));
        else delete q[key];
      }
      g.nextQuestion = q;
    }
    if (isRecord(g.recap)) {
      if (Array.isArray(g.recap.found)) {
        g.recap.found = g.recap.found.flatMap(f => {
          if (!isRecord(f) || f.sourceId === id) return [];
          const next = cleanRecord(f, ['ids', 'sourceIds']);
          return next ? [next] : [];
        });
        if (!g.recap.found.length) delete g.recap.found;
      }
      if (Array.isArray(g.recap.connections)) {
        g.recap.connections = g.recap.connections.flatMap(c => {
          if (typeof c === 'string') return [c];
          if (!isRecord(c) || c.other === id) return [];
          const next = { ...c };
          for (const key of ['ids', 'sourceIds']) {
            if (Array.isArray(c[key])) next[key] = unique(dropRemoved(c[key].filter(v => typeof v === 'string')));
            else if (key in next) delete next[key];
          }
          return [next];
        });
        if (!g.recap.connections.length) delete g.recap.connections;
      }
    }
  }
  return groups;
}

// Point every remaining theme's recap connections at a merged theme target.
// Connections that would point at the theme itself are removed.
export function remapThemeConnections(groups, fromId, toId) {
  if (!Array.isArray(groups) || typeof fromId !== 'string' || typeof toId !== 'string' || fromId === toId) return groups;
  for (const group of groups) {
    if (!isRecord(group) || !isRecord(group.recap) || !Array.isArray(group.recap.connections)) continue;
    group.recap.connections = group.recap.connections.flatMap(connection => {
      if (typeof connection === 'string' || !isRecord(connection) || connection.other !== fromId) return [connection];
      if (toId === group.id) return [];
      return [{ ...connection, other: toId }];
    });
    if (!group.recap.connections.length) delete group.recap.connections;
  }
  return groups;
}

// Removing a failed or blocked row never removes the last usable page.
export function isLastUsablePage(events, id) {
  if (!Array.isArray(events)) return false;
  const usable = event => isRecord(event) && event.failed !== true && !!(event.reopenUrl || event.url);
  const target = events.find(event => isRecord(event) && event.id === id);
  if (!usable(target)) return false;
  return events.filter(usable).length <= 1;
}

// Pure review-step plan shared with the DOM code. Blocked rows are never
// selectable; a complete restore is offered only when every usable page stays
// selected and the whole backup range is present.
export function reviewPlan(range, excluded, { backup = false, allInRange = true, isUsable = () => true } = {}) {
  const rows = Array.isArray(range) ? range : [];
  const usable = rows.filter(isUsable);
  const selected = usable.filter(e => !excluded?.has?.(e.id));
  const full = !!backup && !!allInRange && rows.length > 0;
  const restore = full && usable.length > 0 && selected.length === usable.length;
  return { full, usable: usable.length, selected: selected.length, restore, count: restore ? rows.length : selected.length };
}

function listIds(value, mapId) {
  return unique((Array.isArray(value) ? value : []).filter(id => typeof id === 'string').map(mapId));
}
function aliasListIds(record, mapId) {
  return listIds([
    ...(Array.isArray(record?.ids) ? record.ids : []),
    ...(Array.isArray(record?.sourceIds) ? record.sourceIds : []),
  ], mapId);
}

function mergeSections(lists, mapId) {
  const records = [];
  const index = new Map();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (!isRecord(raw)) continue;
    const ids = aliasListIds(raw, mapId);
    const key = raw.id ? 'id:' + raw.id : 'title:' + cleanText(raw.title).toLowerCase();
    if (index.has(key)) {
      const existing = records[index.get(key)];
      existing.ids = unique([...existing.ids, ...ids]);
      if ('sourceIds' in existing) existing.sourceIds = existing.ids;
      continue;
    }
    const section = clone(raw);
    section.ids = ids;
    if ('sourceIds' in raw) section.sourceIds = ids;
    index.set(key, records.length);
    records.push(section);
  }
  return records.slice(0, MAP_LIMITS.sections);
}

function mergeFacts(lists, mapId) {
  const records = [];
  const index = new Map();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (!isRecord(raw) || !cleanText(raw.text)) continue;
    const ids = aliasListIds(raw, mapId);
    const key = cleanText(raw.text).toLowerCase();
    if (index.has(key)) {
      const existing = records[index.get(key)];
      existing.ids = unique([...existing.ids, ...ids]);
      if ('sourceIds' in existing) existing.sourceIds = existing.ids;
      continue;
    }
    const fact = clone(raw);
    fact.text = raw.text;
    fact.ids = ids;
    if ('sourceIds' in raw) fact.sourceIds = ids;
    index.set(key, records.length);
    records.push(fact);
  }
  return records.slice(0, MAP_LIMITS.facts);
}

function mergeFound(lists, mapId) {
  const records = [];
  const seen = new Set();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (!isRecord(raw) || !cleanText(raw.text)) continue;
    const item = clone(raw);
    if (typeof item.sourceId === 'string') item.sourceId = mapId(item.sourceId);
    if (Array.isArray(item.sourceIds)) item.sourceIds = listIds(item.sourceIds, mapId);
    if (Array.isArray(item.ids)) item.ids = listIds(item.ids, mapId);
    const key = cleanText(item.text).toLowerCase() + '|' + (item.sourceId ?? '');
    if (seen.has(key)) continue;
    seen.add(key);
    records.push(item);
  }
  return records.slice(0, MAP_LIMITS.recapFound);
}

function mergeConnections(lists, mapId, selfId) {
  const records = [];
  const seen = new Set();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (typeof raw === 'string') {
      const text = cleanText(raw);
      if (!text || seen.has('s|' + text)) continue;
      seen.add('s|' + text);
      records.push({ text });
      continue;
    }
    if (!isRecord(raw)) continue;
    const item = clone(raw);
    if (typeof item.other === 'string') {
      item.other = mapId(item.other);
      if (item.other === selfId) continue;
    } else if ('other' in item) delete item.other;
    if (Array.isArray(item.ids)) item.ids = listIds(item.ids, mapId);
    if (Array.isArray(item.sourceIds)) item.sourceIds = listIds(item.sourceIds, mapId);
    const key = cleanText(item.text).toLowerCase() + '|' + (item.other ?? '');
    if (seen.has(key)) continue;
    seen.add(key);
    records.push(item);
  }
  return records.slice(0, MAP_LIMITS.recapConnections);
}

function mergeOptions(lists, mapId) {
  const records = [];
  const index = new Map();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (!isRecord(raw)) continue;
    const ids = aliasListIds(raw, mapId);
    const key = typeof raw.id === 'string' && raw.id ? 'id:' + raw.id : 'title:' + cleanText(raw.title).toLowerCase();
    if (index.has(key)) {
      const existing = records[index.get(key)];
      const merged = unique([...aliasListIds(existing, id => id), ...ids]);
      if ('ids' in existing) existing.ids = merged;
      if ('sourceIds' in existing) existing.sourceIds = merged;
      if (!cleanText(existing.title) && cleanText(raw.title)) existing.title = raw.title;
      continue;
    }
    const option = clone(raw);
    if ('ids' in raw) option.ids = ids;
    if ('sourceIds' in raw) option.sourceIds = ids;
    index.set(key, records.length);
    records.push(option);
  }
  return records.slice(0, MAP_LIMITS.options);
}

function combinedText(values, limit) {
  return unique(values.map(cleanText).filter(Boolean)).join(' · ').slice(0, limit);
}

// Merge two themes for the manual "Merge themes" action. All metadata from the
// right theme is kept and any reference to the right theme id points to left.
export function mergeThemeRecords(left, right, { titleOverride = '', goal = '', review = null } = {}) {
  if (!isRecord(left) || !isRecord(right)) throw Error('Choose two themes to merge.');
  const mapId = id => id === right.id ? left.id : id;
  const result = clone(left);
  const nextGoal = cleanText(goal) || cleanText(left.goal) || cleanText(right.goal);
  const nextTitle = cleanText(titleOverride) || cleanText(left.titleOverride) || cleanText(right.titleOverride) || cleanText(left.title);

  result.ids = unique([...(Array.isArray(left.ids) ? left.ids : []), ...(Array.isArray(right.ids) ? right.ids : [])]).map(mapId);
  if (nextTitle) result.titleOverride = nextTitle;
  if (nextGoal) result.goal = nextGoal;
  result.sources = listIds([
    ...(Array.isArray(left.sources) ? left.sources : []),
    ...(Array.isArray(right.sources) ? right.sources : []),
    ...(Array.isArray(review?.ids) ? review.ids : []),
  ], mapId);

  const facts = mergeFacts([left.facts, right.facts, review?.facts], mapId);
  result.facts = facts;
  const sections = mergeSections([left.sections, right.sections], mapId);
  result.sections = sections;

  const options = mergeOptions([left.options, right.options], mapId);
  if (options.length) result.options = options;
  else delete result.options;

  const questions = [left.nextQuestion, right.nextQuestion].filter(q => isRecord(q) && cleanText(q.text));
  if (questions.length) {
    const next = clone(questions[0]);
    next.text = combinedText(questions.map(q => q.text), 600);
    const eventIds = new Set([...(Array.isArray(left.ids) ? left.ids : []), ...(Array.isArray(right.ids) ? right.ids : [])]);
    next.ids = listIds(questions.flatMap(q => Array.isArray(q.ids) ? q.ids : []), mapId).filter(id => eventIds.has(id));
    if (questions.some(q => Array.isArray(q.sourceIds))) {
      next.sourceIds = listIds(questions.flatMap(q => Array.isArray(q.sourceIds) ? q.sourceIds : []), mapId).filter(id => eventIds.has(id));
    }
    result.nextQuestion = next;
  } else {
    delete result.nextQuestion;
  }

  const recaps = [left.recap, right.recap].filter(isRecord);
  if (recaps.length) {
    const recap = {};
    const oldGoals = unique(recaps.map(r => cleanText(r.goal)).filter(Boolean));
    const goalChanged = !!nextGoal && oldGoals.some(old => old !== nextGoal);
    const mergedGoal = nextGoal || oldGoals[0];
    if (mergedGoal) recap.goal = mergedGoal;
    const status = recaps.map(r => cleanText(r.status)).find(Boolean);
    if (goalChanged) recap.status = 'open';
    else if (status) recap.status = status;
    if (!goalChanged) {
      const statusText = recaps.map(r => cleanText(r.statusText)).find(Boolean);
      if (statusText) recap.statusText = statusText;
    }
    const question = combinedText(recaps.map(r => r.question), 1200);
    if (question) recap.question = question;
    const shift = recaps.map(r => cleanText(r.shift)).find(Boolean);
    if (shift) recap.shift = shift;
    const found = mergeFound(recaps.map(r => r.found), mapId);
    if (found.length) recap.found = found;
    const connections = mergeConnections(recaps.map(r => r.connections), mapId, left.id);
    if (connections.length) recap.connections = connections;
    const legacyOptions = unique(recaps.flatMap(r => Array.isArray(r.options) ? r.options : [])
      .filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean)
      .map(x => x.slice(0, MAP_LIMITS.optionTitle))).slice(0, MAP_LIMITS.options);
    if (legacyOptions.length) recap.options = legacyOptions;
    if (Object.keys(recap).length) result.recap = recap;
    else delete result.recap;
  } else {
    delete result.recap;
  }
  return result;
}
