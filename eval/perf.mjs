#!/usr/bin/env node
// Synthetic timing report. There is no pass/fail threshold; read the numbers.
import { readFile } from 'node:fs/promises';
import { createEncoder } from '../packages/core/embeddings.mjs';
import { readDay, analyzeDay } from '../packages/core/day.mjs';

const vocab = JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url), 'utf8'));
const buf = await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode = createEncoder(vocab, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

function measure(label, rows) {
  const t0 = performance.now();
  const data = readDay(rows);
  const t1 = performance.now();
  const out = analyzeDay(data.events, encode, false);
  const t2 = performance.now();
  console.log(`${label} readDay=${(t1 - t0).toFixed(1)}ms analyzeDay=${(t2 - t1).toFixed(1)}ms groups=${out.groups.length}`);
}

for (const N of [50, 100, 500, 1000, 2000]) {
  const clock = Date.parse('2026-12-19T10:00:00Z');
  const rows = [];
  for (let i = 0; i < N; i++) {
    rows.push({
      id: 'r' + i,
      url: `https://example.com/page/${i}`,
      pageTitle: `Topic ${i % 10} page ${i}`,
      description: `desc ${i}`,
      time: clock + i * 1000,
    });
  }
  measure(`N=${N}`, rows);
}

// Worst-case synthetic input: all pages share a small vocabulary, so many
// pairs have comparable terms. This exercises the research/clustering loops.
const worstN = 2000;
const clock = Date.parse('2026-12-19T10:00:00Z');
const shared = ['sqlite', 'locking', 'timeout', 'index', 'wal', 'journal', 'query', 'cache'];
const worstRows = [];
for (let i = 0; i < worstN; i++) {
  worstRows.push({
    id: 'w' + i,
    url: `https://example.com/page/${i}`,
    pageTitle: `${shared[i % shared.length]} ${shared[(i * 3 + 1) % shared.length]} notes`,
    description: `${shared[(i + 2) % shared.length]} ${shared[(i * 5 + 3) % shared.length]}`,
    time: clock + i * 1000,
  });
}
measure(`N=${worstN} shared-vocabulary`, worstRows);

// Search-heavy input: 2,000 distinct Google queries. This exercises the
// research tree and query grouping that small repeated-title sets miss.
const searchRows = [];
for (let i = 0; i < worstN; i++) {
  const query = `sqlite locking timeout page ${i}`;
  searchRows.push({
    id: 's' + i,
    url: 'https://www.google.com/search?q=' + encodeURIComponent(query),
    pageTitle: query,
    description: '',
    time: clock + i * 1000,
  });
}
measure(`N=${worstN} search-heavy`, searchRows);
