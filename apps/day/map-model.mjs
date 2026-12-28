// Pure map helpers shared by the workspace and Node regression tests.
// Keep this module free of DOM and extension globals.

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
const clone = value => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
const unique = list => [...new Set(list)];
const cleanText = value => typeof value === 'string' ? value.trim() : '';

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

// Validate and normalize a saved map before it reaches rendering code. Missing
// optional collections from older maps become empty collections. Old maps with
// overlapping groups stay readable; structural damage fails with a clear error.
export function normalizeStoredMap(raw) {
  const fail = message => { throw Error(message + ' Download a copy or start fresh.'); };
  if (!isRecord(raw)) fail('This saved map is not valid.');
  if (!Array.isArray(raw.events) || !raw.events.length) fail('This saved map has no visits.');
  if (raw.events.length > 2000) fail('This saved map has too many visits.');
  if (!Array.isArray(raw.groups) || !raw.groups.length) fail('This saved map has no themes.');
  if (raw.groups.length > 4000) fail('This saved map has too many themes.');

  const eventIds = new Set();
  const events = raw.events.map(event => {
    const time = typeof event?.time === 'number' ? event.time :
      typeof event?.time === 'string' && event.time.trim() ? Number(event.time) : NaN;
    if (!isRecord(event) || typeof event.id !== 'string' || !event.id || event.id.length > 100 || !Number.isFinite(time)) {
      fail('This saved map has invalid visit data.');
    }
    if (eventIds.has(event.id)) fail('This saved map repeats a visit id.');
    eventIds.add(event.id);
    return { ...event, time };
  });

  const seenGroups = new Set(), groupIds = new Set(), groups = [];
  for (const group of raw.groups) {
    if (!isRecord(group) || typeof group.id !== 'string' || !group.id || group.id.length > 100 || !Array.isArray(group.ids) || !group.ids.every(id => typeof id === 'string')) {
      fail('This saved map has invalid theme data.');
    }
    if (seenGroups.has(group.id)) fail('This saved map repeats a theme id.');
    seenGroups.add(group.id);
    for (const id of group.ids) {
      if (!eventIds.has(id)) fail('This saved map points to a missing visit.');
    }
    const ids = unique(group.ids);
    if (!ids.length) continue;
    groupIds.add(group.id);
    groups.push({
      ...group,
      title: typeof group.title === 'string' ? group.title.slice(0, 300) : 'Untitled',
      ids,
    });
  }
  if (!groups.length) fail('This saved map has no themes.');

  const rawNotes = raw.notes === undefined ? [] : raw.notes;
  if (!Array.isArray(rawNotes) || rawNotes.length > 2000) fail('This saved map has invalid notes.');
  const noteIds = new Set(), notes = [];
  for (const note of rawNotes) {
    if (!isRecord(note) || typeof note.id !== 'string' || !note.id || note.id.length > 100) fail('This saved map has invalid notes.');
    if (eventIds.has(note.id) || groupIds.has(note.id) || noteIds.has(note.id)) fail('This saved map repeats an item id.');
    noteIds.add(note.id);
    const clean = {
      ...note,
      title: typeof note.title === 'string' ? note.title.slice(0, 600) : '',
      kind: note.kind === 'word' ? 'word' : 'note',
    };
    if (typeof note.titleOverride === 'string') clean.titleOverride = note.titleOverride.slice(0, 600);
    else delete clean.titleOverride;
    notes.push(clean);
  }

  const known = id => eventIds.has(id) || groupIds.has(id) || noteIds.has(id);
  const rawLinks = raw.links === undefined ? [] : raw.links;
  if (!Array.isArray(rawLinks) || rawLinks.length > 6000) fail('This saved map has invalid links.');
  const links = rawLinks.map(link => {
    if (!isRecord(link) || typeof link.a !== 'string' || typeof link.b !== 'string' || !known(link.a) || !known(link.b)) {
      fail('This saved map has invalid links.');
    }
    if (link.ids !== undefined && !Array.isArray(link.ids)) fail('This saved map has invalid links.');
    const clean = { ...link, a: link.a, b: link.b };
    if (Array.isArray(link.ids)) clean.ids = link.ids.filter(id => typeof id === 'string').slice(0, 2000);
    if (typeof link.reason !== 'string') delete clean.reason;
    if (typeof link.score !== 'number' || !Number.isFinite(link.score)) delete clean.score;
    return clean;
  });

  const rawHidden = raw.hidden === undefined ? [] : raw.hidden;
  if (!Array.isArray(rawHidden) || rawHidden.length > 6000 || !rawHidden.every(key => typeof key === 'string')) fail('This saved map has invalid hidden links.');
  const cleanHidden = rawHidden.flatMap(key => {
    const parts = key.split(':');
    return parts.length === 2 && parts.every(known) ? [parts.slice().sort().join(':')] : [];
  });

  const rawExpanded = raw.expanded === undefined ? [] : raw.expanded;
  if (!Array.isArray(rawExpanded) || rawExpanded.length > 4000 || !rawExpanded.every(id => typeof id === 'string' && known(id))) fail('This saved map has invalid expanded themes.');
  const expanded = unique(rawExpanded);

  const rawSteps = raw.steps === undefined ? [] : raw.steps;
  if (!Array.isArray(rawSteps) || rawSteps.length > 2000) fail('This saved map has invalid next steps.');
  const steps = [];
  for (const step of rawSteps) {
    if (!isRecord(step) || typeof step.target !== 'string' || typeof step.body !== 'string' || typeof step.done !== 'boolean') {
      fail('This saved map has invalid next steps.');
    }
    const body = step.body.trim().slice(0, 280);
    if (body && known(step.target)) steps.push({ target: step.target, body, done: step.done });
  }

  const positions = raw.positions === undefined ? {} : raw.positions;
  if (!isRecord(positions)) fail('This saved map has invalid layout data.');
  const cleanPositions = {};
  for (const [id, point] of Object.entries(positions)) {
    if (!known(id) || !isRecord(point) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (Math.abs(point.x) > 1000000 || Math.abs(point.y) > 1000000) continue;
    cleanPositions[id] = { x: point.x, y: point.y };
  }

  return {
    ...raw,
    events, groups, notes, links,
    hidden: unique(cleanHidden),
    expanded,
    steps, positions: cleanPositions,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 100) : '',
    pasted: raw.pasted === true,
    sources: Array.isArray(raw.sources) ? raw.sources : [],
  };
}

function listIds(value, mapId) {
  return unique((Array.isArray(value) ? value : []).filter(id => typeof id === 'string').map(mapId));
}

function mergeSections(lists, mapId) {
  const records = [];
  const index = new Map();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (!isRecord(raw)) continue;
    const source = raw.ids ?? raw.sourceIds ?? [];
    const ids = listIds(source, mapId);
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
  return records;
}

function mergeFacts(lists, mapId) {
  const records = [];
  const index = new Map();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (!isRecord(raw) || !cleanText(raw.text)) continue;
    const ids = listIds(raw.ids ?? raw.sourceIds ?? [], mapId);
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
  return records;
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
  return records;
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
    }
    if (Array.isArray(item.ids)) item.ids = listIds(item.ids, mapId);
    if (Array.isArray(item.sourceIds)) item.sourceIds = listIds(item.sourceIds, mapId);
    const key = cleanText(item.text).toLowerCase() + '|' + (item.other ?? '');
    if (seen.has(key)) continue;
    seen.add(key);
    records.push(item);
  }
  return records.slice(0, 20);
}

function mergeOptions(lists, mapId) {
  const records = [];
  const index = new Map();
  for (const raw of lists.flatMap(list => Array.isArray(list) ? list : [])) {
    if (!isRecord(raw)) continue;
    const ids = listIds(raw.sourceIds ?? raw.ids ?? [], mapId);
    const key = typeof raw.id === 'string' && raw.id ? 'id:' + raw.id : 'title:' + cleanText(raw.title).toLowerCase();
    if (index.has(key)) {
      const existing = records[index.get(key)];
      const merged = unique([...(existing.sourceIds ?? existing.ids ?? []), ...ids]);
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
  return records.slice(0, 50);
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
    next.ids = listIds(questions.flatMap(q => Array.isArray(q.ids) ? q.ids : []), mapId);
    if (questions.some(q => Array.isArray(q.sourceIds))) {
      next.sourceIds = listIds(questions.flatMap(q => Array.isArray(q.sourceIds) ? q.sourceIds : []), mapId);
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
    if (Object.keys(recap).length) result.recap = recap;
    else delete result.recap;
  } else {
    delete result.recap;
  }
  return result;
}
