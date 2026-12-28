// Adversarial scorer control: deliberately broken outputs must be detected by
// the same scoring function the development benchmark uses.
import assert from 'node:assert/strict';
import { scoreScenario } from './runner.mjs';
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

// Two expected themes merged into one group.
const merged = scoreScenario(healthy, eventsFor(healthy), groupsFor(
  { id: 'g0', ids: ['v0', 'v1'] },
));
assert.equal(merged.falseMerge, 1);
assert.equal(merged.pass, false);
assert.equal(merged.strictPass, false);
assert.equal(merged.groupCount, 1);
assert.equal(merged.groupCountOk, false);

assert.ok(scenarios.length > 0, 'scenario list is loadable');
console.log('adversarial OK: real scorer detects missing, loose, contaminated, false-merge, and strict fragmented outputs. scenarios=', scenarios.length);
