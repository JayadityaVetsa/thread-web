// Adversarial scorer control: deliberately broken outputs must be detected by
// the same scoring function the development benchmark uses.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { scoreScenario } from './runner.mjs';
import { createEncoder } from '../packages/core/embeddings.mjs';
import { readDay, analyzeDay } from '../packages/core/day.mjs';
const { default: scenarios } = await import('./scenarios.mjs');

const eventsFor = sc => sc.rows.map((r, i) => ({ id: 'v' + i, pageTitle: r.title }));
const groupsFor = (...groups) => groups;

// A healthy two-theme map passes both the baseline and strict checks.
const healthy = {
  name: 'healthy',
  expectedGroupCount: 2,
  rows: [
    { title: 'Alpha guide', expectedGroup: 'alpha' },
    { title: 'Beta guide', expectedGroup: 'beta' },
  ],
};
const healthyResult = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0'] }, { id: 'g1', ids: ['v1'] },
));
assert.equal(healthyResult.pass, true);
assert.equal(healthyResult.strictPass, true);
assert.equal(healthyResult.fragmented, 0);
assert.equal(healthyResult.groupCount, 2);
assert.equal(healthyResult.groupCountOk, true);

// The loose bucket is not a theme, and a detour left in loose is not contamination.
const withLoose = {
  name: 'loose-detour',
  expectedGroupCount: 2,
  rows: [
    { title: 'Alpha guide', expectedGroup: 'alpha' },
    { title: 'Beta guide', expectedGroup: 'beta' },
    { title: 'Detour page', detour: true, expectedGroup: null },
  ],
};
const looseResult = scoreScenario(withLoose, eventsFor(withLoose), groupsFor(
  { id: 'g0', ids: ['v0'] }, { id: 'g1', ids: ['v1'] }, { id: 'loose', ids: ['v2'] },
));
assert.equal(looseResult.pass, true);
assert.equal(looseResult.groupCount, 2);
assert.equal(looseResult.groupCountOk, true);
assert.equal(looseResult.contaminated, 0);

// All pages missing.
const missing = scoreScenario(healthy, [], []);
assert.equal(missing.missing, 2);
assert.equal(missing.pass, false);
assert.equal(missing.strictPass, false);

// Relevant pages left in loose.
const looseRelevant = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'loose', ids: ['v0', 'v1'] },
));
assert.equal(looseRelevant.looseRelevant, 2);
assert.equal(looseRelevant.pass, false);
assert.equal(looseRelevant.strictPass, false);

// A detour page pulled into a real theme.
const contaminatedScenario = {
  name: 'contaminated',
  expectedGroupCount: 1,
  rows: [
    { title: 'Alpha guide', expectedGroup: 'alpha' },
    { title: 'Detour page', detour: true, expectedGroup: null },
  ],
};
const contaminated = scoreScenario(contaminatedScenario, eventsFor(contaminatedScenario), groupsFor(
  { id: 'g0', ids: ['v0', 'v1'] },
));
assert.equal(contaminated.contaminated, 1);
assert.equal(contaminated.pass, false);
assert.equal(contaminated.strictPass, false);

// One expected theme split across two groups. The documented baseline pass
// policy does not score fragmentation yet; the strict signal must still catch it.
const splitScenario = {
  name: 'split-theme',
  expectedGroupCount: 2,
  rows: [
    { title: 'Alpha guide', expectedGroup: 'alpha' },
    { title: 'Alpha notes', expectedGroup: 'alpha' },
  ],
};
const split = scoreScenario(splitScenario, eventsFor(splitScenario), groupsFor(
  { id: 'g0', ids: ['v0'] }, { id: 'g1', ids: ['v1'] },
));
assert.equal(split.fragmented, 1);
assert.equal(split.pass, true, 'legacy baseline pass rule is unchanged');
assert.equal(split.strictPass, false, 'strict signal rejects split themes');

// A wrong expected group count alone keeps the legacy pass rule but fails strict.
const wrongCount = scoreScenario({ ...healthy, name: 'wrong-count', expectedGroupCount: 3 }, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0'] }, { id: 'g1', ids: ['v1'] },
));
assert.equal(wrongCount.invariantOk, true);
assert.equal(wrongCount.pass, true, 'legacy pass rule ignores group-count drift');
assert.equal(wrongCount.groupCount, 2);
assert.equal(wrongCount.groupCountOk, false);
assert.equal(wrongCount.strictPass, false, 'strict signal rejects a wrong expected group count alone');

// Two expected themes merged into one group.
const merged = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0', 'v1'] },
));
assert.equal(merged.falseMerge, 1);
assert.equal(merged.pass, false);
assert.equal(merged.strictPass, false);
assert.equal(merged.groupCount, 1);
assert.equal(merged.groupCountOk, false);

// Ownership invariants: one event cannot be owned twice, an id must exist, and
// group ids must be unique. These outputs must fail even if rows look covered.
const duplicateOwnership = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0', 'v1'] },
  { id: 'g1', ids: ['v1'] },
));
assert.equal(duplicateOwnership.invariantOk, false);
assert.ok(duplicateOwnership.invariantProblems.length > 0, 'duplicate event ownership is reported');
assert.equal(duplicateOwnership.pass, false);
assert.equal(duplicateOwnership.strictPass, false);

const dangling = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0', 'ghost'] },
  { id: 'g1', ids: ['v1'] },
));
assert.equal(dangling.invariantOk, false);
assert.ok(dangling.invariantProblems.some(problem => /dangling/.test(problem)));
assert.equal(dangling.pass, false);
assert.equal(dangling.strictPass, false);

const duplicateGroup = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0'] },
  { id: 'g0', ids: ['v1'] },
));
assert.equal(duplicateGroup.invariantOk, false);
assert.ok(duplicateGroup.invariantProblems.some(problem => /duplicate group id/.test(problem)));
assert.equal(duplicateGroup.pass, false);
assert.equal(duplicateGroup.strictPass, false);

const unowned = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0'] },
));
assert.equal(unowned.invariantOk, false);
assert.ok(unowned.invariantProblems.some(problem => /not owned/.test(problem)));
assert.equal(unowned.pass, false);
assert.equal(unowned.strictPass, false);

// Valid failed backup rows stay ungrouped, like analyzeDay and saved maps.
const failedBackup = scoreScenario(healthy, [...eventsFor(healthy), { id: 'f0', failed: true }], groupsFor(
  { id: 'g0', ids: ['v0'] }, { id: 'g1', ids: ['v1'] },
));
assert.equal(failedBackup.invariantOk, true, 'unowned failed backup row is allowed');
assert.equal(failedBackup.pass, true);
assert.equal(failedBackup.strictPass, true);
const failedOwned = scoreScenario(healthy, [...eventsFor(healthy), { id: 'f0', failed: true }], groupsFor(
  { id: 'g0', ids: ['v0', 'f0'] }, { id: 'g1', ids: ['v1'] },
));
assert.equal(failedOwned.invariantOk, false, 'failed events cannot be claimed by a group');
assert.ok(failedOwned.invariantProblems.some(problem => /failed event f0/.test(problem)));

// Exercise the real analyzeDay output plus a failed backup row.
const vocab = JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url), 'utf8'));
const weights = await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode = createEncoder(vocab, weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength));
const clock = Date.parse('2026-12-19T10:00:00Z');
const day = readDay([
  { id: 'r0', url: 'https://sqlite.org/wal.html', pageTitle: 'SQLite write-ahead log', description: 'SQLite WAL transactions and locking', time: clock },
  { id: 'r1', url: 'https://sqlite.org/isolation.html', pageTitle: 'SQLite transaction isolation', description: 'SQLite transaction isolation and locks', time: clock + 60000 },
]);
const analysis = analyzeDay(day.events, encode, false);
const analyzedGroups = analysis.groups;
const backupEvents = [...day.events, { id: 'f0', time: clock + 120000, failed: true, url: 'https://example.org/blocked', reopenUrl: null, pageTitle: 'Blocked page' }];
const analyzedRows = day.events.map(event => {
  const group = analyzedGroups.find(g => g.id !== 'loose' && Array.isArray(g.ids) && g.ids.includes(event.id));
  return group
    ? { title: event.pageTitle, url: event.url, expectedGroup: group.id }
    : { title: event.pageTitle, url: event.url, detour: true, expectedGroup: null };
});
const analyzedScenario = {
  name: 'failed-backup-analyze-day',
  expectedGroupCount: analyzedGroups.filter(g => g.id !== 'loose').length,
  rows: analyzedRows,
};
const analyzedResult = scoreScenario(analyzedScenario, backupEvents, analyzedGroups);
assert.equal(analyzedResult.invariantOk, true, 'analyzeDay output with failed backup row satisfies ownership invariants');
assert.equal(analyzedResult.pass, true, 'analyzeDay output with failed backup row passes legacy scoring');
assert.equal(analyzedResult.strictPass, true, 'analyzeDay output with failed backup row passes strict scoring');

assert.ok(scenarios.length > 0, 'scenario list is loadable');
console.log('adversarial OK: real scorer detects missing, loose, contaminated, false-merge, strict fragmented, and ownership-invariant outputs. scenarios=', scenarios.length);
