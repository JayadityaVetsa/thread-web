#!/usr/bin/env node
// Round-2 UI model and history-import regression checks. Node-only, no DOM.
import assert from 'node:assert/strict';
import { mapDisplayName, normalizeStoredMap, searchTitle, mergeThemeRecords } from '../apps/day/map-model.mjs';
import { chromeVisits } from '../apps/day/history.mjs';
import { validSavedMap } from '../apps/extension/store.mjs';

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log('ok -', name);
  } catch (error) {
    failed++;
    console.error('FAIL', name, '-', error.message);
  }
}
async function checkAsync(name, fn) {
  try {
    await fn();
    console.log('ok -', name);
  } catch (error) {
    failed++;
    console.error('FAIL', name, '-', error.message);
  }
}

check('map display name honors theme rename and demo names', () => {
  assert.equal(mapDisplayName({ name: 'Saved name', groups: [{ id: 'g0', title: 'Theme' }] }), 'Saved name');
  assert.equal(mapDisplayName({ demo: true, groups: [{ id: 'loose', title: 'Reading list' }] }), 'Sample day');
  assert.equal(mapDisplayName({ groups: [{ id: 'g0', title: 'Old title', titleOverride: 'New title' }, { id: 'g1', title: 'Other' }] }), 'New title');
  assert.equal(mapDisplayName({ groups: [{ id: 'loose', title: 'Reading list' }] }), 'Reading list');
});

check('search title uses visible label for blocked rows and renamed pages', () => {
  assert.equal(searchTitle({ id: 'v0', reopenUrl: null, title: 'three', pageTitle: 'Blocked page' }, e => e.pageTitle || e.title), 'Blocked page');
  assert.equal(searchTitle({ id: 'v1', title: 'slug', pageTitle: 'Real title', reopenUrl: 'https://example.org/a' }, () => 'Real title'), 'Real title');
  assert.equal(searchTitle({ id: 'g0', title: 'Theme', titleOverride: 'My theme' }, () => undefined), 'My theme');
  assert.equal(searchTitle({ id: 'n0', title: 'Note' }, () => undefined), 'Note');
});

check('normalizeStoredMap repairs old optional fields and keeps failed rows readable', () => {
  const raw = {
    uid: 'u1', name: 'Legacy', updated: 5, demo: true,
    events: [
      { id: 'v0', time: 10, reopenUrl: 'https://example.org/a', pageTitle: 'A' },
      { id: 'v1', time: 20, reopenUrl: 'https://example.org/b', pageTitle: 'B' },
      { id: 'v2', time: 30, reopenUrl: null, failed: true, pageTitle: 'Blocked' },
    ],
    groups: [{ id: 'loose', title: 'Reading list', ids: ['v0', 'v1'] }],
    positions: { loose: { x: 4, y: 8 }, v0: { x: 'bad', y: 1 }, missing: { x: 1, y: 2 } },
  };
  const map = normalizeStoredMap(raw);
  assert.deepEqual(map.notes, []);
  assert.deepEqual(map.links, []);
  assert.deepEqual(map.hidden, []);
  assert.deepEqual(map.expanded, []);
  assert.deepEqual(map.steps, []);
  assert.deepEqual(map.positions, { loose: { x: 4, y: 8 } });
  assert.equal(map.demo, true);
  assert.equal(map.name, 'Legacy');
  assert.equal(map.events.length, 3);
  assert.equal(map.events[2].failed, true);
});

check('normalizeStoredMap tolerates old overlap maps but rejects structural damage', () => {
  const overlap = {
    events: [{ id: 'v0', time: 1 }, { id: 'v1', time: 2 }],
    groups: [{ id: 'g0', ids: ['v0'] }, { id: 'g1', ids: ['v0', 'v1', 'v1'] }],
  };
  const fixed = normalizeStoredMap(overlap);
  assert.deepEqual(fixed.groups[1].ids, ['v0', 'v1']);
  const bad = [
    null,
    [],
    { events: [], groups: [{ id: 'g0', ids: [] }] },
    { events: [{ id: 'v0', time: 1 }], groups: [] },
    { events: [{ id: 'v0', time: 1 }, { id: 'v0', time: 2 }], groups: [{ id: 'g0', ids: ['v0'] }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['missing'] }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['v0'] }], notes: [null] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['v0'] }], links: [{ a: 'v0', b: 'missing' }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['v0'] }], steps: [{ target: 'v0', body: 'Next', done: 'yes' }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['v0'] }], expanded: ['missing'] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['v0'] }], positions: [] },
  ];
  for (const value of bad) assert.throws(() => normalizeStoredMap(value), /Download a copy or start fresh/);
});

check('normalized legacy maps pass saved-map validation', () => {
  const now = 1767225600000;
  const map = normalizeStoredMap({
    events: [{ id: 'v0', time: String(now) }, { id: 'v1', time: now + 1 }],
    groups: [{ id: 'g0', ids: ['v0'] }, { id: 'g1', title: 'Empty', ids: [] }],
    notes: [{ id: 'n0' }, { id: 'n1', title: 'Note', kind: 'other' }],
    links: [{ a: 'v0', b: 'n1', reason: 3, score: 'bad' }],
    steps: [
      { target: 'v0', body: '  Read this  ', done: false },
      { target: 'gone', body: 'Old step', done: false },
      { target: 'v0', body: '   ', done: false },
    ],
    expanded: ['g0'],
    positions: { g0: { x: 1, y: 2 }, v0: { x: 2e6, y: 0 } },
    name: 'x'.repeat(150),
  });
  assert.equal(map.events[0].time, now);
  assert.equal(map.groups.length, 1);
  assert.equal(map.groups[0].title, 'Untitled');
  assert.equal(map.notes[1].kind, 'note');
  assert.deepEqual(map.steps, [{ target: 'v0', body: 'Read this', done: false }]);
  assert.equal(map.positions.v0, undefined);
  assert.equal(map.name.length, 100);
  assert.equal(validSavedMap(map), true);
});

check('mergeThemeRecords keeps sections, facts, recap, questions and options from both themes', () => {
  const left = {
    id: 'g1', title: 'Laptops', ids: ['p1', 'p2'], goal: 'Old goal A', sources: ['p1'],
    facts: [{ text: 'Fact A', ids: ['p1'] }],
    sections: [{ id: 's1', title: 'Battery', ids: ['p1'] }],
    recap: {
      goal: 'Old goal A', status: 'answered', statusText: 'Finished look', question: 'Which battery?',
      found: [{ text: 'Found A', sourceId: 'p1' }],
      connections: [{ text: 'Link to B', other: 'g2' }, { text: 'Kept link', other: 'g3' }],
    },
    nextQuestion: { text: 'Next A', ids: ['g2', 'p1'] },
    options: [{ id: 'o1', title: 'Option A', sourceIds: ['p1'] }],
  };
  const right = {
    id: 'g2', title: 'Keyboards', ids: ['p3'], goal: 'Old goal B', sources: ['p3'],
    facts: [{ text: 'Fact B', ids: ['p3'] }],
    sections: [{ id: 's2', title: 'Switches', sourceIds: ['p3'] }],
    recap: {
      goal: 'Old goal B', statusText: 'Later status', question: 'Which switch?',
      found: [{ text: 'Found B', sourceId: 'p3' }],
      connections: [{ text: 'Link back to A', other: 'g1' }],
    },
    nextQuestion: { text: 'Next B', ids: ['p3'] },
    options: [{ id: 'o2', title: 'Option B', sourceIds: ['p3'] }, { id: 'o1', title: 'Option A2', sourceIds: ['p2'] }],
  };
  const leftBefore = structuredClone(left), rightBefore = structuredClone(right);
  const merged = mergeThemeRecords(left, right, {
    titleOverride: 'Laptop and keyboard picks', goal: 'Pick one laptop and one keyboard',
    review: { ids: ['p2', 'p3'], facts: [{ text: 'Shared fact', ids: ['p2'] }] },
  });
  assert.deepEqual(left, leftBefore, 'left input is not mutated');
  assert.deepEqual(right, rightBefore, 'right input is not mutated');
  assert.deepEqual(merged.ids, ['p1', 'p2', 'p3']);
  assert.equal(merged.titleOverride, 'Laptop and keyboard picks');
  assert.equal(merged.goal, 'Pick one laptop and one keyboard');
  assert.deepEqual(merged.sources, ['p1', 'p3', 'p2']);
  assert.deepEqual(merged.facts.map(f => f.text), ['Fact A', 'Fact B', 'Shared fact']);
  assert.deepEqual(merged.sections.map(s => [s.title, s.ids]), [['Battery', ['p1']], ['Switches', ['p3']]]);
  assert.equal(merged.sections[1].sourceIds[0], 'p3');
  assert.match(merged.recap.goal, /Pick one laptop/);
  assert.equal(merged.recap.status, 'open');
  assert.equal(merged.recap.statusText, undefined, 'old status text is cleared when goal changes');
  assert.match(merged.recap.question, /Which battery\?/);
  assert.match(merged.recap.question, /Which switch\?/);
  assert.deepEqual(merged.recap.found.map(f => [f.text, f.sourceId]), [['Found A', 'p1'], ['Found B', 'p3']]);
  assert.deepEqual(merged.recap.connections.map(c => c.text), ['Kept link'], 'self connections are removed');
  assert.match(merged.nextQuestion.text, /Next A/);
  assert.match(merged.nextQuestion.text, /Next B/);
  assert.deepEqual(merged.nextQuestion.ids, ['g1', 'p1', 'p3']);
  assert.deepEqual(merged.options.map(o => o.id), ['o1', 'o2']);
  assert.deepEqual(merged.options[0].sourceIds, ['p1', 'p2']);
});

function fakeChrome(permissions, visits = [{ url: 'https://example.org/a', title: 'A' }]) {
  return {
    permissions,
    history: {
      search: async () => visits,
      getVisits: async () => [{ visitTime: 15, visitId: 2, isLocal: true, transition: 'link', referringVisitId: 1 }, { visitTime: 5, visitId: 1, isLocal: true }],
    },
  };
}

await checkAsync('chromeVisits returns rows and a warning only when history access remains', async () => {
  let requested = false;
  const clean = fakeChrome({
    request: async () => { requested = true; return true; },
    remove: async () => true,
    contains: async () => false,
  });
  const result = await chromeVisits(clean, 0, 100);
  assert.equal(requested, true);
  assert.equal(result.warning, '');
  assert.deepEqual(result.rows.map(r => r.time), [5, 15]);
  assert.equal(result.rows[1].linkParentId, 1);

  const remains = fakeChrome({
    request: async () => true,
    remove: async () => false,
    contains: async () => true,
  });
  const warned = await chromeVisits(remains, 0, 100);
  assert.equal(warned.rows.length, 2);
  assert.match(warned.warning, /still has history access/);

  const throws = fakeChrome({
    request: async () => true,
    remove: async () => { throw Error('blocked'); },
    contains: async () => true,
  });
  const originalWarn = console.warn;
  console.warn = () => {};
  let warnedThrow;
  try { warnedThrow = await chromeVisits(throws, 0, 100); }
  finally { console.warn = originalWarn; }
  assert.match(warnedThrow.warning, /still has history access/);

  await assert.rejects(() => chromeVisits(fakeChrome({ request: async () => false }), 0, 100), /declined/);
  await assert.rejects(() => chromeVisits(fakeChrome({ request: async () => true }), 10, 10), /date range/);
});

if (failed) {
  console.error('ui regressions failed:', failed);
  process.exit(1);
}
console.log('ui regressions passed');
