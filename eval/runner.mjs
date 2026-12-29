#!/usr/bin/env node
// Portable evaluation runner. No machine-specific paths.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, join, resolve} from 'node:path';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay} from '../packages/core/day.mjs';

// Score one scenario against the actual analyzed groups. Exported so the
// adversarial test can exercise the same scoring code as the benchmark.
// `pass` keeps the documented baseline policy. `fragmented`, `groupCountOk`,
// and `strictPass` expose extra quality signals without changing the baseline.
export function scenarioEventTime(row, index, clock = 0) {
  return clock + (row?.timeOffset ?? index * 60000);
}

const canonicalUrl = value => {
  if (typeof value !== 'string' || !value) return '';
  try {
    const u = new URL(value);
    return u.origin + u.pathname + u.search + u.hash;
  } catch { return value; }
};
function rowEvent(row, events, used) {
  const target = canonicalUrl(row.url);
  let candidates = target ? events.filter(e => canonicalUrl(e.url) === target || canonicalUrl(e.reopenUrl) === target) : [];
  if (!candidates.length) candidates = events.filter(e => e.pageTitle === row.title);
  return candidates.find(e => !used.has(e.id)) ?? null;
}

export function groupingInvariantProblems(events, groups) {
  const problems = [];
  const eventList = Array.isArray(events) ? events : [];
  const groupList = Array.isArray(groups) ? groups : [];
  if (!Array.isArray(events)) problems.push('events must be a list');
  if (!Array.isArray(groups)) problems.push('groups must be a list');
  const eventIds = new Set();
  const usableIds = new Set();
  for (const event of eventList) {
    if (!event || typeof event !== 'object' || typeof event.id !== 'string' || !event.id) {
      problems.push('event needs a string id');
      continue;
    }
    if (eventIds.has(event.id)) problems.push(`duplicate event id: ${event.id}`);
    eventIds.add(event.id);
    // Failed backup rows stay in the event list but are intentionally outside
    // groups, matching analyzeDay and the saved-map contract.
    if (event.failed !== true) usableIds.add(event.id);
  }
  const groupIds = new Set();
  const owner = new Map();
  for (const [index, group] of groupList.entries()) {
    if (!group || typeof group !== 'object' || Array.isArray(group)) {
      problems.push(`group ${index} must be an object`);
      continue;
    }
    const label = typeof group.id === 'string' && group.id ? group.id : `#${index}`;
    if (typeof group.id !== 'string' || !group.id) problems.push(`group ${index} needs a string id`);
    else if (groupIds.has(group.id)) problems.push(`duplicate group id: ${group.id}`);
    else groupIds.add(group.id);
    if (!Array.isArray(group.ids)) {
      problems.push(`group ${label} needs an ids list`);
      continue;
    }
    const seen = new Set();
    for (const id of group.ids) {
      if (typeof id !== 'string' || !eventIds.has(id)) {
        problems.push(`dangling event id in group ${label}: ${String(id)}`);
        continue;
      }
      if (!usableIds.has(id)) {
        problems.push(`failed event ${id} cannot be owned by group ${label}`);
        continue;
      }
      if (seen.has(id)) problems.push(`event ${id} repeated in group ${label}`);
      seen.add(id);
      if (owner.has(id)) problems.push(`event ${id} owned by multiple groups: ${owner.get(id)} and ${label}`);
      else owner.set(id, label);
    }
  }
  for (const id of usableIds) {
    if (!owner.has(id)) problems.push(`event ${id} is not owned by any group`);
  }
  return problems;
}

export function scoreScenario(sc, events, groups) {
  const eventList = Array.isArray(events) ? events : [];
  const groupList = Array.isArray(groups) ? groups : [];
  const invariantProblems = groupingInvariantProblems(events, groups);
  const invariantsOk = invariantProblems.length === 0;
  const placement = new Map(); // eventId -> group id (or 'loose')
  for (const g of groupList) for (const id of Array.isArray(g?.ids) ? g.ids : []) placement.set(id, g.id);
  const used = new Set();
  const matched = sc.rows.map(row => {
    const event = rowEvent(row, eventList, used);
    if (event) used.add(event.id);
    return event;
  });

  // Track missing pages (expected relevant but not in events)
  const missing = [];
  const looseRelevant = [];
  const contaminated = []; // detour in group
  let tp = 0, fp = 0, fn = 0;

  for (let i = 0; i < sc.rows.length; i++) {
    const r = sc.rows[i];
    const ev = matched[i];
    const expectedGroup = r.expectedGroup; // string label or null (detour) or 'loose'
    const isDetour = r.detour === true || expectedGroup === null;
    if (!ev) {
      if (!isDetour) { missing.push(r.title); fn++; }
      continue;
    }
    const gid = placement.get(ev.id);
    const inGroup = gid && gid !== 'loose';
    if (isDetour) {
      if (inGroup) { contaminated.push(r.title); fp++; }
    } else {
      if (!inGroup) { looseRelevant.push(r.title); fn++; }
      else tp++;
    }
  }

  // Fragmentation & false merge: group pages by expectedGroup
  const byExpected = new Map();
  for (let i = 0; i < sc.rows.length; i++) {
    const r = sc.rows[i];
    if (r.expectedGroup == null || r.detour) continue;
    const ev = matched[i];
    if (!ev) continue;
    const gid = placement.get(ev.id);
    if (!gid || gid === 'loose') continue;
    if (!byExpected.has(r.expectedGroup)) byExpected.set(r.expectedGroup, new Set());
    byExpected.get(r.expectedGroup).add(gid);
  }
  let fragmented = 0;
  for (const [eg, gids] of byExpected) if (gids.size > 1) fragmented++;

  // false merge: same group contains different expectedGroups
  const groupToExpected = new Map();
  let falseMerge = 0;
  for (let i = 0; i < sc.rows.length; i++) {
    const r = sc.rows[i];
    if (r.expectedGroup == null || r.detour) continue;
    const ev = matched[i];
    if (!ev) continue;
    const gid = placement.get(ev.id);
    if (!gid || gid === 'loose') continue;
    if (!groupToExpected.has(gid)) groupToExpected.set(gid, new Set());
    groupToExpected.get(gid).add(r.expectedGroup);
  }
  for (const [gid, egs] of groupToExpected) if (egs.size > 1) falseMerge++;

  const precision = (tp + fp) ? tp / (tp + fp) : 1;
  const recall = (tp + fn) ? tp / (tp + fn) : 1;
  const f1 = (precision + recall) ? 2 * precision * recall / (precision + recall) : 1;

  // Expected group counts count themes, not the synthetic loose bucket.
  const groupCount = groupList.filter(g => g?.id !== 'loose').length;
  const expectedGroupCount = sc.expectedGroupCount ?? null;
  const groupCountOk = expectedGroupCount == null || groupCount === expectedGroupCount;
  const pass = invariantsOk && missing.length === 0 && looseRelevant.length === 0 && contaminated.length === 0 && falseMerge === 0;
  const strictPass = invariantsOk && pass && fragmented === 0 && groupCountOk;

  return {
    tp, fp, fn, missing: missing.length, looseRelevant: looseRelevant.length,
    contaminated: contaminated.length, fragmented, falseMerge,
    precision, recall, f1,
    invariantOk: invariantsOk, invariantProblems, pass,
    groupCount, expectedGroupCount, groupCountOk, strictPass,
    missingTitles: missing, looseTitles: looseRelevant, contaminatedTitles: contaminated,
  };
}

async function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(here, '..');
  const modelDir = join(root, 'models', 'potion');
  const vocab = JSON.parse(await readFile(join(modelDir, 'vocab.json'), 'utf8'));
  const buf = await readFile(join(modelDir, 'weights.i8'));
  const encode = createEncoder(vocab, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

  const scenarios = (await import('./scenarios.mjs')).default;

  let failed = 0;
  const results = [];
  for (const sc of scenarios) {
    const clock = Date.parse('2026-12-19T10:00:00Z');
    const rows = sc.rows.map((r, i) => ({
      id: 'r' + i, url: r.url, pageTitle: r.title, description: r.description || '', time: scenarioEventTime(r, i, clock),
    }));
    let data;
    try { data = readDay(rows); } catch (e) { console.error(sc.name, 'readDay error', e.message); failed++; results.push({name:sc.name,error:e.message}); continue; }
    const out = analyzeDay(data.events, encode, false);
    const scored = scoreScenario(sc, data.events, out.groups);
    if (!scored.pass) failed++;
    results.push({ name: sc.name, ...scored });
  }

  const summary = { total: scenarios.length, failed, results };
  console.log(JSON.stringify(summary, null, 2));
  if (failed > 0) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
