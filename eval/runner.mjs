#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay} from '../packages/core/day.mjs';

const vocab = JSON.parse(await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/vocab.json', 'utf8'));
const buf = await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/weights.i8');
const encode = createEncoder(vocab, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

const scenarios = (await import('./scenarios.mjs')).default;

let failed = 0;
const results = [];
for (const sc of scenarios) {
  const clock = Date.parse('2026-12-19T10:00:00Z');
  const rows = sc.rows.map((r, i) => ({
    id: 'r' + i, url: r.url, pageTitle: r.title, description: r.description || '', time: clock + (r.timeOffset || i * 60000),
  }));
  let data;
  try { data = readDay(rows); } catch (e) { console.error(sc.name, 'readDay error', e.message); failed++; continue; }
  const out = analyzeDay(data.events, encode, false);
  const placement = new Map();
  for (const g of out.groups) for (const id of g.ids) placement.set(id, g.id);
  const looseGroup = out.groups.find(g => g.id === 'loose');
  const looseIds = new Set(looseGroup ? looseGroup.ids : []);

  const detours = new Set(sc.detours || []);
  const detourTotal = sc.rows.filter(r => detours.has(r.title)).length;
  let detourRejected = 0;
  for (const r of sc.rows) {
    if (!detours.has(r.title)) continue;
    const ev = data.events.find(e => e.pageTitle === r.title);
    if (ev && looseIds.has(ev.id)) detourRejected++;
  }
  const nonDetourTotal = sc.rows.length - detourTotal;
  let nonDetourLoose = 0;
  for (const r of sc.rows) {
    if (detours.has(r.title)) continue;
    const ev = data.events.find(e => e.pageTitle === r.title);
    if (ev && looseIds.has(ev.id)) nonDetourLoose++;
  }
  const coverage = nonDetourTotal ? (nonDetourTotal - nonDetourLoose) / nonDetourTotal : 1;
  const detourRej = detourTotal ? detourRejected / detourTotal : 1;
  const actualGroups = out.groups.filter(g => g.id !== 'loose').length;
  const groupCountOk = sc.expectedGroupCount == null || actualGroups === sc.expectedGroupCount;

  const pass = coverage >= 0.8 && detourRej >= 0.8 && groupCountOk;
  if (!pass) failed++;
  results.push({ name: sc.name, coverage, detourRej, actualGroups, expectedGroups: sc.expectedGroupCount, pass });
}

console.log(JSON.stringify({ total: scenarios.length, failed, results }, null, 2));
if (failed > 0) process.exit(1);