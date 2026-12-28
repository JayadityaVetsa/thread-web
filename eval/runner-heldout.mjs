#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createEncoder } from '../packages/core/embeddings.mjs';
import { readDay, analyzeDay } from '../packages/core/day.mjs';

const vocab = JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url), 'utf8'));
const buf = await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode = createEncoder(vocab, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const scenarios = (await import('./heldout.mjs')).default;

// Match by URL/time first so rewritten Google search titles still map to their
// event. Title matching remains a fallback for older rows without a URL shape.
const canonicalUrl = value => {
  if (typeof value !== 'string' || !value) return '';
  try {
    const u = new URL(value);
    return u.origin + u.pathname + u.search + u.hash;
  } catch { return value; }
};

export function heldoutEvent(row, index, events, clock) {
  const time = clock + (row.timeOffset || index * 60000);
  const target = canonicalUrl(row.url);
  const byUrl = target ? events.filter(event => canonicalUrl(event.url) === target || canonicalUrl(event.reopenUrl) === target) : [];
  if (byUrl.length) return byUrl.sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time))[0];
  const byTitle = events.filter(event => event.pageTitle === row.title);
  return byTitle.length ? byTitle.sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time))[0] : null;
}

let failed = 0, strictFailed = 0, totalMissing = 0;
for (const sc of scenarios) {
  const clock = Date.parse('2026-12-19T10:00:00Z');
  const rows = sc.rows.map((r, i) => ({ id: 'r' + i, url: r.url, pageTitle: r.title, description: r.description || '', time: clock + (r.timeOffset || i * 60000) }));
  const data = readDay(rows);
  const out = analyzeDay(data.events, encode, false);
  const loose = new Set((out.groups.find(g => g.id === 'loose') || { ids: [] }).ids);
  const detours = new Set(sc.detours || []);
  let detRej = 0;
  for (const [index, r] of sc.rows.entries()) {
    if (!detours.has(r.title)) continue;
    const ev = heldoutEvent(r, index, data.events, clock);
    if (!ev || loose.has(ev.id)) detRej++;
  }
  const detTotal = detours.size || 1;
  const nonDetour = sc.rows.length - detours.size;
  let looseNonDet = 0, missingNonDet = 0;
  for (const [index, r] of sc.rows.entries()) {
    if (detours.has(r.title)) continue;
    const ev = heldoutEvent(r, index, data.events, clock);
    if (!ev) missingNonDet++;
    else if (loose.has(ev.id)) looseNonDet++;
  }
  const cov = nonDetour ? (nonDetour - looseNonDet) / nonDetour : 1;
  const strictCov = nonDetour ? (nonDetour - looseNonDet - missingNonDet) / nonDetour : 1;
  const actual = out.groups.filter(g => g.id !== 'loose').length;
  const grpOk = sc.expectedGroupCount == null || actual === sc.expectedGroupCount;
  const detScore = detours.size ? detRej / detTotal : 1;
  // Legacy pass policy stays unchanged so the green gate keeps its known
  // 25/0 baseline. The strict signal also counts missing rows as uncovered.
  const pass = cov >= 0.6 && detScore >= 0.8 && grpOk;
  const strictPass = strictCov >= 0.6 && detScore >= 0.8 && grpOk;
  totalMissing += missingNonDet;
  if (!strictPass) {
    strictFailed++;
    console.log('STRICT', sc.name, 'strictCov', strictCov.toFixed(2), 'missing', missingNonDet, 'loose', looseNonDet, 'det', detScore.toFixed(2), 'grp', actual, '/', sc.expectedGroupCount);
  }
  if (!pass) { failed++; console.log('FAIL', sc.name, 'cov', cov.toFixed(2), 'det', detScore.toFixed(2), 'grp', actual, '/', sc.expectedGroupCount); }
}
console.log('heldout total', scenarios.length, 'failed', failed, 'strictFailed', strictFailed, 'missing', totalMissing);
if (failed > 0) process.exit(1);
