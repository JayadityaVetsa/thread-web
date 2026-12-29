#!/usr/bin/env node
// Round-2 UI model and history-import regression checks. Node-only, no DOM.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapDisplayName, normalizeStoredMap, searchTitle, mergeThemeRecords, removeItemReferences, reviewPlan, storedMapInfo, storedMapRecord, researchSearchFields, remapThemeConnections, remapHiddenLinks, isLastUsablePage, WORKSPACE_LIMITS, workspaceLimitMessage, workspaceSaveProblem, groupQuestion, normalizeRevision } from '../apps/day/map-model.mjs';
import { MAP_LIMITS } from '../packages/core/limits.mjs';
import { chromeVisits } from '../apps/day/history.mjs';
import { validSavedMap } from '../apps/extension/store.mjs';
import { mapFile, restoreMap } from '../packages/core/map-file.mjs';
import { readDay } from '../packages/core/day.mjs';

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
      { id: 'v2', time: 30, url: 'https://example.org/c', reopenUrl: null, failed: true, pageTitle: 'Blocked' },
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
  const longTitle = 'T'.repeat(600);
  const longMap = normalizeStoredMap({ ...raw, groups: [{ id: 'g0', title: longTitle, ids: ['v0'] }] });
  assert.equal(longMap.groups[0].title.length, 600, 'theme titles up to 600 characters stay intact on load');
});

check('normalizeStoredMap repairs old overlap maps and rejects structural damage', () => {
  const overlap = {
    events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }, { id: 'v1', time: 2, reopenUrl: 'https://example.org/b' }],
    groups: [{ id: 'g0', title: 'First', ids: ['v0'] }, { id: 'g1', title: 'Second', ids: ['v0', 'v1', 'v1'] }],
  };
  const fixed = normalizeStoredMap(overlap);
  assert.deepEqual(fixed.groups[0].ids, ['v0']);
  assert.deepEqual(fixed.groups[1].ids, ['v1'], 'overlapping events keep only their first owner');
  const file = mapFile({ ...fixed, notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: '', pasted: false });
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(restoreMap(file, reread.events).groups.length, 2, 'repaired overlap map restores from backup');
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

check('normalizeStoredMap remaps references and repairs ownership gaps', () => {
  const raw = {
    events: [
      { id: 'v0', time: 1, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: 2, reopenUrl: 'https://example.org/b' },
      { id: 'v2', time: 3, reopenUrl: 'https://example.org/c' },
      { id: 'v3', time: 4, url: 'https://example.org/d', failed: true, reopenUrl: null },
    ],
    groups: [
      { id: 'g0', title: 'First', ids: ['v0', 'v1', 'v3'] },
      { id: 'g1', title: 'Second', ids: ['v0'] },
    ],
    links: [{ a: 'g0', b: 'g1' }, { a: 'g0', b: 'v1' }],
    hidden: ['g0:g1'],
    expanded: ['g1'],
    steps: [{ target: 'g1', body: 'Old step', done: false }],
    positions: { g1: { x: 1, y: 2 } },
    notes: [{ id: 'n0', title: 'Note' }],
  };
  const fixed = normalizeStoredMap(raw);
  assert.deepEqual(fixed.groups.map(g => [g.id, g.ids]), [['g0', ['v0', 'v1']], ['loose', ['v2']]], 'failed rows leave themes and unowned pages join the reading list');
  assert.deepEqual(fixed.links.map(l => [l.a, l.b]), [['g0', 'v1']], 'links that become self-links are removed');
  assert.deepEqual(fixed.hidden, []);
  assert.deepEqual(fixed.expanded, ['g0']);
  assert.deepEqual(fixed.steps.map(s => s.target), ['g0']);
  assert.deepEqual(fixed.positions, { g0: { x: 1, y: 2 } });
  const source = readDay([
    { id: 'v0', url: 'https://example.org/a', pageTitle: 'A', time: 1000 },
    { id: 'v1', url: 'https://example.org/b', pageTitle: 'B', time: 2000 },
    { id: 'v2', url: 'https://example.org/c', pageTitle: 'C', time: 3000 },
    { id: 'v3', url: 'https://example.org/d', pageTitle: 'Just a moment...', time: 4000 },
  ]);
  const live = normalizeStoredMap({ ...raw, events: source.events });
  assert.equal(live.events.find(e => e.id === 'v3').failed, true);
  assert.deepEqual(live.groups.map(g => [g.id, g.ids]), [['g0', ['v0', 'v1']], ['loose', ['v2']]]);
  const file = mapFile({ ...live, name: '', pasted: false });
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(restoreMap(file, reread.events).groups.length, 2, 'repaired map restores from backup');
  assert.equal(validSavedMap(live), true);
});

check('normalizeStoredMap trims legacy research lists to restore limits', () => {
  const raw = {
    events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }],
    groups: [{
      id: 'g0', title: 'Big', ids: ['v0'],
      facts: Array.from({ length: 60 }, (_, i) => ({ text: 'Fact ' + i, ids: ['v0'] })),
      sections: Array.from({ length: 120 }, (_, i) => ({ id: 's' + i, title: 'S ' + i, ids: ['v0'] })),
      options: Array.from({ length: 60 }, (_, i) => ({ id: 'o' + i, title: 'O ' + i, sourceIds: ['v0'] })),
      recap: {
        found: Array.from({ length: 60 }, (_, i) => ({ text: 'Found ' + i, sourceId: 'v0' })),
        connections: Array.from({ length: 25 }, (_, i) => ({ text: 'Link ' + i })),
      },
    }],
  };
  const fixed = normalizeStoredMap(raw);
  const g = fixed.groups[0];
  assert.equal(g.facts.length, 50);
  assert.equal(g.sections.length, 100);
  assert.equal(g.options.length, 50);
  assert.equal(g.recap.found.length, 50);
  assert.equal(g.recap.connections.length, 20);
  const file = mapFile({ ...fixed, notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: '', pasted: false });
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(restoreMap(file, reread.events).groups[0].sections.length, 100);
});

check('normalized legacy maps pass saved-map validation', () => {
  const now = 1767225600000;
  const map = normalizeStoredMap({
    events: [{ id: 'v0', time: String(now), reopenUrl: 'https://example.org/a' }, { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' }],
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
  assert.equal(map.groups.length, 2);
  assert.equal(map.groups[0].title, 'Untitled');
  assert.deepEqual(map.groups[1].ids, ['v1'], 'a page without a theme joins the reading list');
  assert.equal(map.notes[1].kind, 'note');
  assert.deepEqual(map.steps, [{ target: 'v0', body: 'Read this', done: false }]);
  assert.equal(map.positions.v0, undefined);
  assert.equal(map.name.length, 100);
  assert.equal(validSavedMap(map), true);
});

check('normalizeStoredMap aligns failed flags and link scores with save and restore', () => {
  const now = 1767225600000;
  for (const failed of ['false', 'true', 1, 0, null, {}, []]) {
    assert.throws(() => normalizeStoredMap({
      events: [
        { id: 'v0', time: now, reopenUrl: 'https://example.org/a' },
        { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b', failed },
      ],
      groups: [{ id: 'g0', title: 'Theme', ids: ['v0'] }],
    }), /invalid visit data/, 'non-boolean failed flag rejected for ' + JSON.stringify(failed));
  }
  const failedMap = normalizeStoredMap({
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: now + 1, url: 'https://example.org/b', reopenUrl: null, failed: true },
    ],
    groups: [{ id: 'g0', title: 'Theme', ids: ['v0'] }],
  });
  assert.equal(failedMap.events[1].failed, true);
  assert.equal(validSavedMap(failedMap), true);
  const scores = [
    [1, 1], [-1000000, -1000000], [1000000, 1000000],
    [1000000.5, undefined], [-2000000, undefined], [NaN, undefined], [Infinity, undefined], ['0.5', undefined], [null, undefined],
  ];
  for (const [score, expected] of scores) {
    const map = normalizeStoredMap({
      events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }],
      groups: [{ id: 'g0', title: 'Theme', ids: ['v0'] }],
      links: [{ a: 'g0', b: 'v0', score }],
    });
    assert.equal(map.links[0].score, expected, 'normalized score for ' + String(score));
    assert.equal(validSavedMap(map), true, 'normalized score validates for ' + String(score));
    assert.equal(roundTripMap(map).links[0].score, expected, 'normalized score restores for ' + String(score));
  }
});

check('normalizeStoredMap requires backup-restorable HTTPS events', () => {
  const now = 1767225600000;
  const group = [{ id: 'g0', title: 'Theme', ids: ['v0'] }];
  const usable = { id: 'v0', time: now, reopenUrl: 'https://example.org/a' };
  const invalidEvents = [
    ['missing usable URL', [{ id: 'v0', time: now }]],
    ['missing second URL', [usable, { id: 'v1', time: now + 1 }]],
    ['HTTP URL', [{ id: 'v0', time: now, url: 'http://example.org/a' }]],
    ['mixed HTTP url', [{ ...usable, url: 'http://example.org/a' }]],
    ['mixed HTTP reopenUrl', [{ id: 'v0', time: now, url: 'https://example.org/a', reopenUrl: 'http://example.org/a' }]],
    ['non-URL protocol', [{ id: 'v0', time: now, reopenUrl: 'javascript:alert(1)' }]],
    ['too long URL', [{ id: 'v0', time: now, reopenUrl: 'https://example.org/' + 'a'.repeat(4000) }]],
    ['trailing space URL', [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a ' }]],
    ['leading space URL', [{ id: 'v0', time: now, reopenUrl: ' https://example.org/a' }]],
    ['uppercase scheme URL', [{ id: 'v0', time: now, reopenUrl: 'HTTPS://example.org/a' }]],
    ['newline URL', [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a\n' }]],
    ['failed missing URL', [usable, { id: 'v1', time: now + 1, failed: true, reopenUrl: null }]],
    ['failed with reopenUrl', [usable, { id: 'v1', time: now + 1, failed: true, url: 'https://example.org/b', reopenUrl: 'https://example.org/b' }]],
  ];
  for (const [label, events] of invalidEvents) {
    assert.throws(() => normalizeStoredMap({ events, groups: group }), /invalid visit data/, label);
  }
  const reopenOnly = normalizeStoredMap({ events: [usable], groups: group });
  assert.equal(reopenOnly.events[0].reopenUrl, usable.reopenUrl);
  assert.equal(validSavedMap(reopenOnly), true);
  assert.equal(roundTripMap(reopenOnly).groups.length, 1);
  const urlOnly = normalizeStoredMap({ events: [{ id: 'v0', time: now, url: 'https://example.org/a' }], groups: group });
  assert.equal(urlOnly.events[0].url, 'https://example.org/a');
  assert.equal(storedMapInfo(urlOnly).readable, true);
  assert.equal(isLastUsablePage(urlOnly.events, 'v0'), true, 'url-only usable page gets the last-page guard');
  assert.equal(isLastUsablePage([urlOnly.events[0], { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' }], 'v0'), false);
  assert.equal(validSavedMap(urlOnly), true);
  assert.equal(roundTripMap(urlOnly).groups.length, 1);
  for (const failed of [
    { id: 'v1', time: now + 1, failed: true, url: 'https://example.org/b' },
    { id: 'v1', time: now + 1, failed: true, url: 'https://example.org/b', reopenUrl: null },
  ]) {
    const map = normalizeStoredMap({ events: [usable, failed], groups: group });
    assert.equal(map.events[1].failed, true);
    assert.equal(map.events[1].reopenUrl, null, 'failed row keeps the readDay backup shape');
    assert.equal(validSavedMap(map), true);
    assert.equal(roundTripMap(map).groups.length, 1);
  }
});

check('normalizeStoredMap sanitizes nested metadata and link reasons', () => {
  const now = 1767225600000;
  const raw = {
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }, { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' }],
    groups: [{
      id: 'g0', title: 'Theme', ids: ['v0'],
      facts: 'bad', sections: ['bad'], options: ['bad'], nextQuestion: 'bad', recap: { found: 'bad', connections: 'bad', options: 'bad' },
      sources: [1, 'missing', 'v1'],
    }, {
      id: 'g1', title: 'Other', ids: ['v1'],
      facts: [{ text: 'Fact', ids: ['v0', 'missing'] }],
      sections: [{ title: 'Section', ids: ['v1'] }, { title: 'Bad', ids: ['missing'] }],
      options: [['o1', 'Option'], { id: 'o2', title: 'Choice', sourceIds: ['v0', 'missing'] }],
      nextQuestion: { text: 'Question?', ids: ['v0', 'missing'] },
      recap: {
        found: [{ text: 'Finding', sourceId: 'v0' }, { text: 'Stale', sourceId: 'missing' }],
        connections: ['Plain', { text: 'Link', other: 'missing' }, null],
        goal: 123,
      },
    }],
    links: [{ a: 'g0', b: 'v1' }, { a: 'g0', b: 'v0', reason: 'valid' }],
  };
  const map = normalizeStoredMap(raw);
  assert.deepEqual(map.groups[0].facts, []);
  assert.deepEqual(map.groups[0].sections, []);
  assert.deepEqual(map.groups[0].options, []);
  assert.equal(map.groups[0].nextQuestion, undefined);
  assert.deepEqual(map.groups[0].recap, { found: [], connections: [], options: [] });
  assert.deepEqual(map.groups[0].sources, ['v1']);
  assert.deepEqual(map.groups.map(g => g.ids), [['v0'], ['v1']]);
  const g1 = map.groups.find(g => g.id === 'g1');
  assert.ok(g1);
  assert.deepEqual(g1.facts, [{ text: 'Fact', ids: ['v0'] }]);
  assert.deepEqual(g1.sections, [{ title: 'Section', ids: ['v1'] }]);
  assert.deepEqual(g1.options, [{ id: 'o1', title: 'Option' }, { id: 'o2', title: 'Choice', sourceIds: ['v0'] }]);
  assert.deepEqual(g1.nextQuestion, { text: 'Question?', ids: ['v0'] });
  assert.deepEqual(g1.recap.found, [{ text: 'Finding', sourceId: 'v0' }]);
  assert.deepEqual(g1.recap.connections, ['Plain', { text: 'Link' }]);
  assert.equal(g1.recap.goal, undefined);
  assert.equal(map.links[0].reason, '');
  assert.equal(map.links[1].reason, 'valid');
  assert.equal(validSavedMap(map), true);
  const file = mapFile({ ...map, notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: '', pasted: false });
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(restoreMap(file, reread.events).groups.length, 2, 'sanitized nested metadata restores');
});

check('removeItemReferences cleans every research reference and keeps the goal', () => {
  const now = 1767225600000;
  const map = normalizeStoredMap({
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a', pageTitle: 'A' },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b', pageTitle: 'B' },
      { id: 'v2', time: now + 2, reopenUrl: 'https://example.org/c', pageTitle: 'C' },
    ],
    groups: [{
      id: 'g0', title: 'Theme', ids: ['v0', 'v1'], goal: 'Keep this goal', sources: ['v0', 'v1'],
      facts: [{ text: 'Fact A', ids: ['v0'] }, { text: 'Fact B', ids: ['v1'] }],
      sections: [{ id: 's0', title: 'Only A', ids: ['v0'] }, { id: 's1', title: 'B', ids: ['v1'] }],
      options: [{ id: 'o0', title: 'Only A', sourceIds: ['v0'] }, { id: 'o1', title: 'B', sourceIds: ['v1'] }],
      nextQuestion: { text: 'Which one?', ids: ['v0', 'v1'], sourceIds: ['v0'] },
      recap: {
        goal: 'Recap goal',
        found: [{ text: 'Found A', sourceId: 'v0' }, { text: 'Found B', sourceId: 'v1' }],
        connections: [{ text: 'To other theme', other: 'g1', sourceIds: ['v0'] }, 'Plain'],
      },
    }, { id: 'g1', title: 'Other theme', ids: ['v2'] }],
  });
  removeItemReferences(map.groups, 'v0');
  const g = map.groups[0];
  assert.equal(g.goal, 'Keep this goal');
  assert.deepEqual(g.sources, ['v1']);
  assert.deepEqual(g.facts, [{ text: 'Fact B', ids: ['v1'] }]);
  assert.deepEqual(g.sections, [{ id: 's1', title: 'B', ids: ['v1'] }]);
  assert.deepEqual(g.options, [{ id: 'o1', title: 'B', sourceIds: ['v1'] }]);
  assert.deepEqual(g.nextQuestion, { text: 'Which one?', ids: ['v1'], sourceIds: [] });
  assert.deepEqual(g.recap.found, [{ text: 'Found B', sourceId: 'v1' }]);
  assert.deepEqual(g.recap.connections, [{ text: 'To other theme', other: 'g1', sourceIds: [] }, 'Plain']);
  const removed = { ...map, events: map.events.filter(e => e.id !== 'v0'), groups: [{ ...g, ids: ['v1'] }, ...map.groups.slice(1)] };
  const file = mapFile({ ...removed, notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: '', pasted: false });
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  assert.equal(restored.groups[0].goal, 'Keep this goal');
  assert.deepEqual(restored.groups[0].sections[0].ids, restored.groups[0].ids);
});

check('reviewPlan never counts blocked rows and only restores complete selections', () => {
  const rows = [{ id: 'v0' }, { id: 'v1' }, { id: 'v2', failed: true }];
  const isUsable = e => !e.failed;
  const all = reviewPlan(rows, new Set(), { backup: true, allInRange: true, isUsable });
  assert.deepEqual(all, { full: true, usable: 2, selected: 2, restore: true, count: 3 });
  const partial = reviewPlan(rows, new Set(['v0']), { backup: true, allInRange: true, isUsable });
  assert.deepEqual(partial, { full: true, usable: 2, selected: 1, restore: false, count: 1 });
  const filtered = reviewPlan(rows, new Set(), { backup: true, allInRange: false, isUsable });
  assert.equal(filtered.restore, false);
  assert.equal(filtered.count, 2);
  const blockedOnly = reviewPlan([{ id: 'v2', failed: true }], new Set(), { backup: true, allInRange: true, isUsable });
  assert.deepEqual(blockedOnly, { full: true, usable: 0, selected: 0, restore: false, count: 0 });
  const addPages = reviewPlan(rows, new Set(), { backup: false, allInRange: true, isUsable });
  assert.deepEqual(addPages, { full: false, usable: 2, selected: 2, restore: false, count: 2 });
});

check('workspace source keeps save warning, link cleanup, and all-failed guard', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.match(html, /id="saveWarning"[^>]*role="alert"/);
  assert.match(html, /data-op="retrySave"/);
  assert.match(script, /showSaveProblem\(/);
  assert.match(script, /case 'retrySave'/);
  assert.match(script, /has no usable pages/);
  assert.match(script, /reviewPlan\(/);
  assert.match(script, /removeItemReferences\(state\.groups,id\)/);
  assert.match(script, /if\(linkFrom&&!\['select','link','from','close'\]\.includes\(op\)\)linkFrom=''/);
  assert.match(script, /if\(!save\(\)\)\{\s*state=last;\s*if\(stale\)return false;\s*throw Error\(lastSaveError/);
  assert.equal(script.includes("state=last;clearSaveProblem();throw Error('This map is too large"), false);
  assert.match(script, /destructive\?null:dialog\.querySelector\('\.primary'\)/);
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
      options: ['Battery A', 'Shared option', 'x'.repeat(400)],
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
      options: ['Battery B', 'Shared option', ''],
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
  assert.deepEqual(merged.recap.options, ['Battery A', 'Shared option', 'x'.repeat(MAP_LIMITS.optionTitle), 'Battery B'], 'legacy recap options merge, dedupe and clamp');
  assert.match(merged.nextQuestion.text, /Next A/);
  assert.match(merged.nextQuestion.text, /Next B/);
  assert.deepEqual(merged.nextQuestion.ids, ['p1', 'p3'], 'merged questions keep only event references');
  assert.deepEqual(merged.options.map(o => o.id), ['o1', 'o2']);
  assert.deepEqual(merged.options[0].sourceIds, ['p1', 'p2']);
  const capMerge = mergeThemeRecords(
    { id: 'a', title: 'A', ids: ['v0'], recap: { options: Array.from({ length: 40 }, (_, i) => 'A' + i) } },
    { id: 'b', title: 'B', ids: ['v1'], recap: { options: Array.from({ length: 40 }, (_, i) => 'B' + i) } },
  );
  assert.equal(capMerge.recap.options.length, MAP_LIMITS.options, 'merged recap options respect the option limit');

  const heavyLeft = { id: 'h1', title: 'Heavy A', ids: ['v0'],
    facts: Array.from({ length: 40 }, (_, i) => ({ text: 'Fact A' + i, ids: ['v0'] })),
    sections: Array.from({ length: 70 }, (_, i) => ({ id: 'a' + i, title: 'Section A' + i, ids: ['v0'] })),
    recap: { found: Array.from({ length: 40 }, (_, i) => ({ text: 'Found A' + i, sourceId: 'v0' })) } };
  const heavyRight = { id: 'h2', title: 'Heavy B', ids: ['v1'],
    facts: Array.from({ length: 40 }, (_, i) => ({ text: 'Fact B' + i, ids: ['v1'] })),
    sections: Array.from({ length: 70 }, (_, i) => ({ id: 'b' + i, title: 'Section B' + i, ids: ['v1'] })),
    recap: { found: Array.from({ length: 40 }, (_, i) => ({ text: 'Found B' + i, sourceId: 'v1' })) } };
  const heavy = mergeThemeRecords(heavyLeft, heavyRight);
  assert.equal(heavy.sections.length, 100, 'merged themes respect the section limit');
  assert.equal(heavy.facts.length, 50, 'merged themes respect the fact limit');
  assert.equal(heavy.recap.found.length, 50, 'merged themes respect the finding limit');
  const heavyEvents = readDay([
    { id: 'a1', url: 'https://example.org/a', pageTitle: 'A', time: 1 },
    { id: 'b1', url: 'https://example.org/b', pageTitle: 'B', time: 2 },
  ]).events;
  const heavyFile = mapFile({ events: heavyEvents, groups: [heavy], notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: 'Heavy', pasted: false });
  assert.equal(restoreMap(heavyFile, readDay(JSON.parse(JSON.stringify(heavyFile)), []).events).groups[0].sections.length, 100, 'merged heavy map restores from backup');
});

function roundTripMap(map) {
  const full = { notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: '', pasted: false, ...map };
  const file = mapFile(full);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  return restoreMap(file, reread.events);
}

check('normalizeStoredMap clamps nested text, rejects unsafe ids, and restores', () => {
  const data = readDay([
    { id: 'v0', url: 'https://example.org/a', pageTitle: 'A', time: 1000 },
    { id: 'v1', url: 'https://example.org/b', pageTitle: 'B', time: 2000 },
  ]);
  const long = 'x'.repeat(2500);
  const raw = {
    events: data.events,
    groups: [{
      id: 'g0', ids: ['v0'], title: long, titleOverride: long, kind: 'k'.repeat(60), reason: long, goal: long,
      sources: ['v0'], days: ['2026-12-19'],
      facts: [{ text: long, ids: ['v0', 'missing'] }, null, { text: 'No source' }],
      sections: [{ id: long, title: long, detail: long, query: long, sourceIds: ['v0'] }, null],
      options: [{ id: long, title: long, sourceIds: ['v0'] }, null, ['id2', 't'.repeat(500)]],
      nextQuestion: { text: long, ids: ['v0'], from: long },
      recap: {
        goal: long, status: 's'.repeat(80), statusText: long, question: long, shift: long,
        found: [{ text: long, sourceId: 'v0' }, { text: 'Gone', sourceId: 'missing' }],
        connections: [long, { text: long, kind: long, other: 'loose', sourceIds: ['v0'] }, { text: 'To page', other: 'v0', sourceIds: ['v0'] }, null],
        options: [long, 3],
      },
    }],
    notes: [{ id: 'n0', title: long, titleOverride: long }],
    links: [{ a: 'g0', b: 'v0', reason: long, ids: ['v0', 'missing'] }],
    steps: [{ target: 'g0', body: long, done: false }],
    hidden: ['g0:v0'], expanded: ['g0'], positions: { g0: { x: 1, y: 2 } }, name: long,
  };
  const fixed = normalizeStoredMap(raw);
  const g = fixed.groups[0];
  assert.equal(g.title.length, MAP_LIMITS.groupTitle);
  assert.equal(g.titleOverride.length, MAP_LIMITS.groupTitleOverride);
  assert.equal(g.kind, undefined);
  assert.equal(g.reason.length, MAP_LIMITS.groupReason);
  assert.equal(g.goal.length, MAP_LIMITS.groupGoal);
  assert.deepEqual(g.days, ['2026-12-19']);
  assert.deepEqual(g.sources, ['v0']);
  assert.equal(g.facts.length, 2);
  assert.equal(g.facts[0].text.length, MAP_LIMITS.factText);
  assert.deepEqual(g.facts[0].ids, ['v0']);
  assert.deepEqual(g.facts[1], { text: 'No source', ids: [] });
  assert.equal(g.sections.length, 1);
  assert.equal(g.sections[0].id.length, MAP_LIMITS.sectionId);
  assert.equal(g.sections[0].title.length, MAP_LIMITS.sectionTitle);
  assert.equal(g.sections[0].detail.length, MAP_LIMITS.sectionDetail);
  assert.equal(g.sections[0].query.length, MAP_LIMITS.sectionQuery);
  assert.deepEqual(g.sections[0].ids, ['v0']);
  assert.equal(g.options.length, 2);
  assert.equal(g.options[0].id.length, MAP_LIMITS.optionId);
  assert.equal(g.options[0].title.length, MAP_LIMITS.optionTitle);
  assert.equal(g.options[1].title.length, MAP_LIMITS.optionTitle);
  assert.equal(g.nextQuestion.text.length, MAP_LIMITS.nextQuestion);
  assert.equal(g.nextQuestion.from.length, MAP_LIMITS.nextQuestionFrom);
  assert.equal(g.recap.goal.length, MAP_LIMITS.recapText);
  assert.equal(g.recap.statusText.length, MAP_LIMITS.recapText);
  assert.equal(g.recap.question.length, MAP_LIMITS.recapText);
  assert.equal(g.recap.shift.length, MAP_LIMITS.recapText);
  assert.equal(g.recap.status.length, MAP_LIMITS.recapStatus);
  assert.equal(g.recap.found.length, 1);
  assert.equal(g.recap.found[0].text.length, MAP_LIMITS.recapText);
  assert.equal(g.recap.connections.length, 3);
  assert.equal(g.recap.connections[0].length, MAP_LIMITS.connectionText);
  assert.equal(g.recap.connections[1].text.length, MAP_LIMITS.connectionText);
  assert.equal(g.recap.connections[1].kind.length, MAP_LIMITS.connectionKind);
  assert.equal(g.recap.connections[1].other, 'loose');
  assert.equal(g.recap.connections[2].other, undefined);
  assert.equal(g.recap.options.length, 1);
  assert.equal(g.recap.options[0].length, MAP_LIMITS.optionTitle);
  assert.equal(fixed.notes[0].title.length, MAP_LIMITS.noteTitle);
  assert.equal(fixed.notes[0].titleOverride.length, MAP_LIMITS.noteTitleOverride);
  assert.equal(fixed.links[0].reason.length, MAP_LIMITS.linkReason);
  assert.deepEqual(fixed.links[0].ids, ['v0']);
  assert.equal(fixed.steps[0].body.length, MAP_LIMITS.stepBody);
  assert.equal(fixed.name.length, MAP_LIMITS.name);
  assert.equal(validSavedMap(fixed), true);
  const restored = roundTripMap(fixed);
  assert.equal(restored.groups.length, 2);
  assert.equal(restored.groups[0].title.length, MAP_LIMITS.groupTitle);

  const fieldCases = [
    ['group kind', { groups: [{ id: 'g0', ids: ['v0'], kind: 'k'.repeat(60) }] }],
    ['group goal', { groups: [{ id: 'g0', ids: ['v0'], goal: 'g'.repeat(2500) }] }],
    ['group reason', { groups: [{ id: 'g0', ids: ['v0'], reason: 'r'.repeat(2000) }] }],
    ['fact', { groups: [{ id: 'g0', ids: ['v0'], facts: [{ text: long, ids: ['v0'] }] }] }],
    ['section', { groups: [{ id: 'g0', ids: ['v0'], sections: [{ title: long, detail: long, ids: ['v0'] }] }] }],
    ['option', { groups: [{ id: 'g0', ids: ['v0'], options: [{ id: long, title: long, sourceIds: ['v0'] }] }] }],
    ['question', { groups: [{ id: 'g0', ids: ['v0'], nextQuestion: { text: long, ids: ['v0'], from: long } }] }],
    ['recap found', { groups: [{ id: 'g0', ids: ['v0'], recap: { found: [{ text: long, sourceId: 'v0' }] } }] }],
    ['connection', { groups: [{ id: 'g0', ids: ['v0'], recap: { connections: [{ text: long, kind: long }] } }] }],
    ['link', { links: [{ a: 'g0', b: 'v0', reason: long }] }],
    ['step', { steps: [{ target: 'g0', body: long, done: false }] }],
    ['name', { name: long }],
    ['note', { notes: [{ id: 'n0', title: long, titleOverride: long }] }],
  ];
  for (const [label, patch] of fieldCases) {
    const map = normalizeStoredMap({ events: data.events, groups: [{ id: 'g0', ids: ['v0'] }], ...patch });
    assert.doesNotThrow(() => roundTripMap(map), label + ' map restores from backup');
  }
  assert.throws(() => normalizeStoredMap({ events: [{ id: 'bad id!', time: 1 }], groups: [{ id: 'g0', ids: ['bad id!'] }] }), /invalid visit data/);
  assert.throws(() => normalizeStoredMap({ events: data.events, groups: [{ id: 'v0', ids: ['v0'] }] }), /repeats an item id/);
});

check('merging themes remaps other theme connections and restores', () => {
  const left = { id: 'g1', title: 'Laptops', ids: ['v0'], recap: { goal: 'Pick laptop', connections: [{ text: 'To right theme', other: 'g2' }] } };
  const right = { id: 'g2', title: 'Keyboards', ids: ['v1'] };
  const third = { id: 'g3', title: 'Travel', ids: ['v2'], recap: { goal: 'Plan trip', connections: [{ text: 'To keyboards', other: 'g2' }, { text: 'To laptops', other: 'g1' }, 'Plain'], found: [] } };
  const groups = [mergeThemeRecords(left, right, { titleOverride: 'Laptop and keyboard', goal: 'Choose both' }), third];
  remapThemeConnections(groups, 'g2', 'g1');
  assert.deepEqual(groups.find(g => g.id === 'g3').recap.connections.map(c => typeof c === 'string' ? c : c.other), ['g1', 'g1', 'Plain']);
  const selfGroup = { id: 'g1', recap: { connections: [{ text: 'Self link', other: 'g2' }, { text: 'Other', other: 'g3' }] } };
  remapThemeConnections([selfGroup], 'g2', 'g1');
  assert.deepEqual(selfGroup.recap.connections.map(c => c.text), ['Other']);
  const data = readDay([
    { id: 'v0', url: 'https://example.org/a', pageTitle: 'A', time: 1000 },
    { id: 'v1', url: 'https://example.org/b', pageTitle: 'B', time: 2000 },
    { id: 'v2', url: 'https://example.org/c', pageTitle: 'C', time: 3000 },
  ]);
  const fixed = normalizeStoredMap({ events: data.events, groups });
  const restored = roundTripMap(fixed);
  assert.equal(restored.groups.length, 2, 'three-theme merge map restores from backup');
  const restoredThird = restored.groups.find(g => g.title === 'Travel');
  assert.deepEqual(restoredThird.recap.connections.map(c => typeof c === 'string' ? c : (c.other ?? c.text)), ['g0', 'g0', 'Plain'], 'restored connections point at the merged theme');
});

check('last usable page guard protects maps with failed rows', () => {
  const usable = [
    { id: 'v0', time: 1, reopenUrl: 'https://example.org/a' },
    { id: 'v1', time: 2, reopenUrl: 'https://example.org/b' },
  ];
  const failed = { id: 'v2', time: 3, failed: true, reopenUrl: null };
  assert.equal(isLastUsablePage(usable, 'v0'), false);
  assert.equal(isLastUsablePage([usable[0], failed], 'v0'), true);
  assert.equal(isLastUsablePage([usable[0], usable[1], failed], 'v0'), false);
  assert.equal(isLastUsablePage([usable[0], failed], 'v2'), false, 'removing a failed row is safe');
  assert.equal(isLastUsablePage(null, 'v0'), false);
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes("if(isLastUsablePage(state.events,id))return act('erase');"));
  assert.equal(script.includes("if(state.events.length===1)return act('erase');"), false);
});

check('research options, facts, connections, search, rename, and previews are wired', () => {
  const fields = researchSearchFields({
    facts: [{ text: 'Battery lasts' }], sections: [{ title: 'Switch', detail: 'Quiet linears' }],
    options: [{ title: 'Keychron K2' }], nextQuestion: { text: 'Which is quieter?' },
    recap: { goal: 'Choose', statusText: 'Narrowed', question: 'Open question', shift: 'Shifted',
      found: [{ text: 'Found clue' }], connections: [{ text: 'Connection clue' }, 'String clue'], options: ['Extra option'] },
  });
  for (const text of ['Battery lasts', 'Switch', 'Quiet linears', 'Keychron K2', 'Which is quieter?', 'Choose', 'Narrowed', 'Open question', 'Shifted', 'Found clue', 'Connection clue', 'String clue', 'Extra option']) {
    assert.ok(fields.includes(text), 'search field includes ' + text);
  }
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('<h3>Options compared</h3>'));
  assert.ok(script.includes("const legacyOptions=Array.isArray(recap?.options)?recap.options.filter(o=>typeof o==='string'):[];"));
  assert.ok(script.includes("...extraOptions.map(title=>'<div class=\"optionRow\"><strong>'+esc(title)+'</strong></div>')"));
  assert.ok(script.includes('<h3>Key facts</h3>'));
  assert.ok(script.includes('>SOURCES</div>'));
  assert.ok(script.includes('researchHTML+optionsHTML+recapHTML'));
  assert.ok(script.includes("const other=isRecordValue(c)&&typeof c.other==='string'&&node(c.other)?c.other:'';"));
  assert.ok(script.includes('researchSearchFields(n).join(\' \')'));
  assert.ok(script.includes("case 'questionStep':stepEditor(id,'',groupQuestion(group(id)).text);break;"));
  assert.ok(script.includes("const question=groupQuestion(g);"));
  assert.ok(script.includes("question.source==='recap'"));
  assert.equal(script.includes('g.nextQuestion?.text||g.recap?.question'), false, 'Resume uses the shared question precedence helper');
  assert.ok(script.includes("btn('link','Link','link',id)+mini('rename','Edit','edit',id)"));
  assert.equal(script.includes("(e?'':mini('rename','Edit','edit',id))" ), false);
  assert.equal(searchTitle({ id: 'v0', title: 'old', titleOverride: 'New page' }, () => undefined), 'New page');
  assert.ok(script.includes("preview({events:r.value.events.filter(e=>e.reopenUrl&&!e.failed)},r.value.excludedHosts,true,true,false,'',rich)"));
  assert.ok(script.includes("preview(data,policy.hosts,false,true,false,'',data.format==='thread-map'?true:policy.rich)"));
  assert.ok(script.includes('const first=all?dates[0]:dates.at(-1)'));
});

check('malformed library and home entries get a safe unavailable state', () => {
  const good = {
    events: [{ id: 'v0', time: 1000, reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', ids: ['v0'] }],
    steps: [{ target: 'g0', body: 'Next', done: false }, { target: 'g0', body: 'Finished', done: true }],
  };
  assert.deepEqual(storedMapInfo(good), { readable: true, title: 'Untitled', visits: 1, firstTime: 1000, pendingSteps: 1 });
  const overlap = {
    events: [
      { id: 'v0', time: 1, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: 2, reopenUrl: 'https://example.org/b' },
    ],
    groups: [{ id: 'g0', title: 'First', ids: ['v0'] }, { id: 'g1', title: 'Second', ids: ['v0', 'v1'] }],
  };
  assert.equal(storedMapInfo(overlap).readable, true, 'repairable overlap maps remain readable');
  assert.equal(storedMapInfo(overlap).visits, 2);
  for (const bad of [null, [], { events: 'bad', groups: [{ id: 'g0', ids: ['v0'] }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0' }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: [] }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['v0'] }] },
    { events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }, { id: 'v0', time: 2, reopenUrl: 'https://example.org/b' }], groups: [{ id: 'g0', ids: ['v0'] }] },
    { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', ids: ['v0'] }] },
    { events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }, { id: 'v1', time: 2, failed: true, reopenUrl: null }], groups: [{ id: 'g0', ids: ['v0'] }] },
    { events: [{ id: 'bad id!', time: 1, reopenUrl: 'https://example.org/a' }], groups: [{ id: 'g0', ids: ['bad id!'] }] },
    { events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }], groups: [{ id: 'g0', ids: ['missing'] }] },
    { events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }], groups: [{ id: 'v0', ids: ['v0'] }] },
    { events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }], groups: [{ id: 'g0', ids: ['v0'] }], notes: [{ id: 'v0', title: 'Collision' }] },
    { events: [{ id: 'v0', time: 1, reopenUrl: 'https://example.org/a' }], groups: [{ id: 'g0', ids: ['v0'] }], steps: [{ target: 'g0', body: 'Next', done: 'yes' }] }]) {
    const info = storedMapInfo(bad);
    assert.equal(info.readable, false);
    assert.equal(info.title, 'Unavailable map');
  }
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('Unavailable saved map. Remove it to tidy My maps.'));
  assert.ok(script.includes('const openSteps=m=>Array.isArray(m?.steps)'));
  assert.ok(script.includes("storedMapInfo(m):null]).filter(([,info])=>info?.readable)"));
  assert.ok(script.includes('const entries=maps.map(m=>({m,...storedMapRecord(m)}));'));
  assert.equal(script.includes("try { view=normalizeStoredMap(m); } catch { return ''; }"), false, 'library opens normalize each map once');
});

check('library and home use normalized pending steps', () => {
  const map = {
    uid: 'u1',
    events: [{ id: 'v0', time: 1000, reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', title: 'Theme', ids: ['v0'] }],
    steps: [
      { target: 'gone', body: 'Stale dangling step', done: false },
      { target: 'g0', body: 'Fresh next step', done: false },
      { target: 'g0', body: 'Finished step', done: true },
    ],
  };
  const info = storedMapInfo(map);
  assert.equal(info.readable, true);
  assert.equal(info.pendingSteps, 1, 'stored summary counts only normalized pending steps');
  const view = normalizeStoredMap(map);
  assert.deepEqual(view.steps.map(s => [s.target, s.body, s.done]), [['g0', 'Fresh next step', false], ['g0', 'Finished step', true]], 'normalization drops only the dangling step');
  assert.deepEqual(view.steps.filter(s => !s.done).map(s => s.body), ['Fresh next step']);
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('const [recent,info]=recentEntry,steps=info.pendingSteps;'));
  assert.ok(script.includes('const entries=maps.map(m=>({m,...storedMapRecord(m)}));'));
  assert.ok(script.includes('const title=mapName(view),steps=openSteps(view);'));
  assert.ok(script.includes('const hit=q&&!title.toLowerCase().includes(q)?findInMap(view,q,1)[0]:null;'));
  const record = storedMapRecord(map);
  assert.equal(record.info.pendingSteps, 1);
  assert.equal(record.view.steps.length, 2);
  assert.equal(storedMapRecord(null).view, null);
});

check('round 5 map IDs and layout lookups stay safe', () => {
  const now = 1000;
  const event = { id: 'v0', time: now, reopenUrl: 'https://example.org/a' };
  for (const id of ['constructor', '__proto__', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']) {
    const map = { events: [event], groups: [{ id, title: 'Bad', ids: ['v0'] }] };
    assert.throws(() => normalizeStoredMap(map), /Download a copy or start fresh/, 'normalizer rejects ' + id);
    assert.equal(storedMapInfo(map).readable, false, 'library hides ' + id);
    assert.equal(validSavedMap(map), false, 'save validator rejects ' + id);
  }
  assert.throws(() => normalizeStoredMap({ events: [{ ...event, id: 'constructor' }], groups: [{ id: 'g0', title: 'Bad', ids: ['constructor'] }] }), /invalid visit data/);
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('const pinnedPoint=id=>isRecordValue(state?.positions)&&Object.hasOwn(state.positions,id)?state.positions[id]:undefined;'));
  assert.equal((script.match(/state\.positions\[/g) || []).length <= 8, true, 'position reads go through safe lookups');
  const model = readFileSync(new URL('../apps/day/map-model.mjs', import.meta.url), 'utf8');
  assert.ok(model.includes('Object.fromEntries(cleanPositionEntries)'));
});

check('round 5 layout, map switching, focus, and locate persistence are wired', () => {
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('if(a.pinned&&b.pinned)continue;'), 'pinned overlap stays fixed');
  assert.ok(script.includes("if(!ext){try{await discard(state.uid)}catch{/* Library cleanup is best effort; the map is already saved. */}}"));
  assert.ok(script.includes('dialog.close();main.scrollTop=0;'));
  assert.ok(script.includes("const where=el.closest('#views')?'#views':el.closest('#actions')?'#actions':el.closest('main')?'main':null;"));
  assert.ok(script.includes('const active=document.activeElement,before=controlKey(active);'));
  assert.ok(script.includes('previous=structuredClone(state);state.expanded=[owner.id];save();'));
  assert.ok(script.includes("const owner=el.closest('article.task')?.querySelector('[data-op=\"locate\"]')?.dataset.id??'';"));
  assert.ok(script.includes("if(target&&target.closest('details:not([open])'))target=null;"));
  assert.ok(script.includes("else if(before.where==='#actions')($('#actions [data-op=\"menu\"]')||$('#actions button'))?.focus({preventScroll:true});"));
  assert.ok(script.includes("href=\"'+esc(eventUrl(e))+'\">"));
});

check('round 5 modal validation, stale errors, duplicates, touch, and titles are fixed', () => {
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.ok(script.includes('function requireField(id,message){'));
  for (const snippet of [
    "requireField('text','Enter some text.')",
    "requireField('mergeName','Enter a theme name.')",
    "requireField('goal','Enter a goal.')",
    "requireField('newTheme','Enter a theme name.')",
    "requireField('mapName','Enter a map name.')",
  ]) assert.ok(script.includes(snippet), snippet);
  assert.ok(script.includes("if(typeof el.setCustomValidity==='function'){el.setCustomValidity('');el.removeAttribute('aria-invalid')}"));
  assert.ok(script.includes('const token=dialogToken;'));
  assert.ok(script.includes("if(!dialog.open||dialogToken!==token)return;\n     throw error;"));
  assert.ok(script.includes("if(!dialog.open||dialogToken!==token)return;fail(err instanceof SyntaxError"));
  assert.ok(script.includes('const seen=new Set(target&&state?state.events.map(eventUrl):[]);'));
  assert.ok(script.includes('const url=eventUrl(e);'));
  assert.ok(script.includes("if(drag?.p&&drag.moved){previous=structuredClone(state);state.positions[drag.p.id]={x:drag.p.x,y:drag.p.y};save();views();}"));
  assert.ok(script.includes('const wasPinching=!!pinch;'));
  assert.ok(script.includes('drag={id:pointerId,el:null,p:null,x:point.x,y:point.y,sx:x,sy:y};'));
  const map = normalizeStoredMap({
    events: [
      { id: 'v0', time: 20, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: 10, url: 'https://example.org/b', reopenUrl: null, failed: true },
    ],
    groups: [{ id: 'g0', title: 'Dropped', ids: ['v1'] }, { id: 'g1', title: 'Real', ids: ['v0'] }],
  });
  assert.equal(storedMapInfo(map).title, 'Real', 'summary title comes from normalized groups');
  assert.equal(storedMapInfo(map).firstTime, 10, 'summary shows the earliest normalized visit');
});

check('round 5 hash navigation reuses the workspace flow', () => {
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('async function handleHash(){'));
  assert.ok(script.includes("if(hash!=='#captured'&&hash!=='#sample')return false;"));
  assert.ok(script.includes("history.replaceState(null,'',location.pathname+location.search)"));
  assert.ok(script.includes("window.addEventListener('hashchange',()=>{handleHash()});"));
  assert.ok(script.includes('await handleHash();'));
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

  const failedRead = fakeChrome({
    request: async () => true,
    remove: async () => false,
    contains: async () => true,
  });
  failedRead.history.search = async () => { throw Error('History is unavailable.'); };
  const originalWarn2 = console.warn;
  console.warn = () => {};
  try {
    await assert.rejects(() => chromeVisits(failedRead, 0, 100), /History is unavailable\..*still has history access/);
  } finally { console.warn = originalWarn2; }

  const domFailed = fakeChrome({
    request: async () => true,
    remove: async () => false,
    contains: async () => true,
  });
  domFailed.history.search = async () => { throw new DOMException('History blocked.', 'NotAllowedError'); };
  const originalWarn3 = console.warn;
  console.warn = () => {};
  try {
    await assert.rejects(() => chromeVisits(domFailed, 0, 100), /History blocked\..*still has history access/);
  } finally { console.warn = originalWarn3; }
});

check('normalized maps stay save-valid for legacy event fields and top-level data', () => {
  const now = 1767225600000;
  const raw = {
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a', pageTitle: 'T'.repeat(1000), title: 't'.repeat(1000),
        titleOverride: 'o'.repeat(1000), description: 'D'.repeat(1000), query: 'Q'.repeat(1000), exactKind: 'k'.repeat(100),
        headings: ['h'.repeat(500), 7, ...Array.from({ length: 12 }, (_, i) => 'H' + i)], activeMs: -1, switches: 2.5, rich: 'yes',
        captureId: 'c'.repeat(200), tabId: Infinity, linkParentId: 'missing', sameTabParentId: 'v0' },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' },
    ],
    groups: [{ id: 'g0', title: 'A', ids: ['v0', 'v1'] }],
    sources: Array.from({ length: 10 }, () => ['x', 'https://example.org/x']),
    demo: 'yes', writer: 'bad id!', uid: 'bad id!', revision: 123, updated: 'bad',
  };
  const map = normalizeStoredMap(raw);
  assert.equal(validSavedMap(map), true, 'normalized legacy event fields pass save validation');
  assert.equal(map.events[0].pageTitle.length, MAP_LIMITS.eventTitle);
  assert.equal(map.events[0].description.length, MAP_LIMITS.eventDescription);
  assert.equal(map.events[0].headings.length, MAP_LIMITS.eventHeadings);
  assert.equal(map.events[0].headings[0].length, MAP_LIMITS.eventHeading);
  assert.equal('activeMs' in map.events[0], false);
  assert.equal('switches' in map.events[0], false);
  assert.equal('rich' in map.events[0], false);
  assert.equal('captureId' in map.events[0], false);
  assert.equal('tabId' in map.events[0], false);
  assert.equal('linkParentId' in map.events[0], false);
  assert.equal('sameTabParentId' in map.events[0], false);
  assert.equal(map.sources.length, 2);
  assert.equal('demo' in map, false);
  assert.equal('writer' in map, false);
  assert.equal('uid' in map, false);
  assert.equal('revision' in map, false);
  assert.equal('updated' in map, false);
  const saved = normalizeStoredMap(JSON.parse(JSON.stringify(map)));
  assert.equal(validSavedMap(saved), true);
});

check('round 6 normalization enforces URL, time, ID, alias, and expansion contracts', () => {
  const now = 1767225600000;
  const one = url => ({
    events: [{ id: 'v0', time: now, reopenUrl: url }],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
  });
  for (const bad of [
    'https://user:pass@example.org/a',
    'https://user@example.org/a',
    'https://example.org/%zz',
    'https://example.org/a%00b',
    'https://example.org/a%2Fb',
    'https://pay.google.com/gp/w/home',
    'HTTPS://example.org/a',
  ]) assert.throws(() => normalizeStoredMap(one(bad)), /invalid visit data/, bad);
  assert.equal(validSavedMap(one('https://example.org/a')), true);
  for (const time of [-1, 0, 8640000000000000, 1.5, 'bad', NaN, Infinity]) {
    assert.throws(() => normalizeStoredMap({
      events: [{ id: 'v0', time, reopenUrl: 'https://example.org/a' }],
      groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
    }), /invalid visit data/, String(time));
  }
  const stringTime = normalizeStoredMap({
    events: [{ id: 'v0', time: String(now), reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
  });
  assert.equal(stringTime.events[0].time, now);
  const looseEvent = { id: 'loose', time: now, reopenUrl: 'https://example.org/a' };
  const looseMap = { events: [looseEvent], groups: [{ id: 'g0', title: 'A', ids: ['loose'] }] };
  assert.throws(() => normalizeStoredMap(looseMap), /invalid visit data/);
  assert.equal(validSavedMap(looseMap), false);
  assert.throws(() => normalizeStoredMap({
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' },
    ],
    groups: [{ id: 'g0', title: 'Kept', ids: ['v0'] }, { id: 'g1', title: 'Dropped', ids: ['v0'] }],
    notes: [{ id: 'g1', title: 'Dropped alias collision' }],
  }), /repeats an item id/);
  const expanded = normalizeStoredMap({
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' },
    ],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }, { id: 'g1', title: 'B', ids: ['v1'] }],
    expanded: ['g1', 'g0'],
  });
  assert.deepEqual(expanded.expanded, ['g1'], 'stored maps expand at most one branch');
  const noteMap = normalizeStoredMap({
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
    notes: [{ id: 'n0', title: 'Note' }],
    positions: { n0: { x: 4, y: 5 } },
    steps: [{ target: 'n0', body: 'Use note', done: false }],
  });
  assert.deepEqual(noteMap.positions, { n0: { x: 4, y: 5 } });
  assert.deepEqual(noteMap.steps.map(s => s.target), ['n0']);
});

check('round 6 workspace erase, stale guards, and save failure handling are wired', () => {
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.ok(script.includes('async function deleteExtensionMap(expected){'));
  assert.ok(script.includes("const response=await chrome.runtime.sendMessage({type:'day:delete',expected});"));
  assert.equal(script.includes('chrome.storage.local.remove'), false, 'erase uses the serialized message');
  assert.ok(script.includes("if(/changed in another tab/i.test(response?.error||'')){outdated();return false}"));
  assert.ok(script.includes('if(!await deleteExtensionMap(revision))return;'));
  const clearAt = script.indexOf(" case 'clear':{");
  const deleteAt = script.indexOf('deleteExtensionMap(revision)', clearAt);
  const nullAt = script.indexOf('state=null', clearAt);
  assert.ok(clearAt > 0 && deleteAt > clearAt && nullAt > deleteAt, 'erase waits for the guarded delete before clearing state');
  assert.ok(script.includes('const token=dialogToken,wasOpen=dialog.open;'));
  assert.ok(script.includes('if(stale||dialogToken!==token||(wasOpen&&!dialog.open))return false;'));
  assert.ok(script.includes('if(stale||dialogToken!==token||(wasOpen&&!dialog.open))return;'));
  assert.ok(script.includes('if(err?.canceled||stale)return;'));
  assert.ok(script.includes("function fail(err,{title='Something went wrong',openFile=false}={}){\n if(stale)return;"));
  assert.ok(script.includes('function markSaveFailed(message){'));
  assert.ok(script.includes('try{latest=localStorage.getItem(key)}catch{return true}'));
  assert.ok(script.includes('try{localStorage.removeItem(key)}catch{}'));
  assert.ok(script.includes("if(!save()){\n   state=last;\n   if(stale)return false;\n   throw Error(lastSaveError||'This map could not be saved. Select fewer visits or free browser storage.');\n }"));
  assert.ok(script.includes('const full=error?.name===\'QuotaExceededError\'||/quota/i.test(error?.message||\'\');'));
  assert.ok(script.includes("window.addEventListener('beforeunload',e=>{\n if(state&&(saveFailed||pendingSaves>0)){e.preventDefault();e.returnValue='';}\n});"));
});

check('round 6 layout, merge, input, search, focus, and touch guards are wired', () => {
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  for (const snippet of [
    'LAYOUT_LARGE_NODES=320;',
    'if(nodes.length>LAYOUT_LARGE_NODES){',
    'function separate(nodes){\n   if(nodes.length>LAYOUT_LARGE_NODES)return;',
    'const nodes=[],springs=[],gold=2.399963,expandedId=state.expanded[0];',
    'const useGrid=denseLayout(),gridCols=Math.ceil(Math.sqrt(Math.max(1,state.groups.length+state.notes.length)));',
    'const denseLayout=()=>state.groups.length+state.notes.length>LAYOUT_LARGE_NODES;',
    'if(!useGrid)forcePlace(nodes,springs);',
    "denseLayout()?'Dense map. Open List for all pages.':'Drag to explore'",
    'const mergeTargets=id=>state.groups.filter(g=>g.id!==id&&g.id!==\'loose\');',
    "g&&g.id!=='loose'&&mergeTargets(id).length?mini('merge','Merge themes','merge',id):''",
    "case 'merge':{const targets=mergeTargets(id);if(targets.length)modal('Combine with',targets.map",
    "results.querySelector('.entry button[data-op=\"openMatch\"],.entry button[data-op=\"recall\"],.entry button[data-op=\"close\"]')?.click();",
    "if(e.key!=='Enter'||e.isComposing)return;",
    "if(!needle)return [];",
    "if(!q){$('#matches').innerHTML='<p>Type a title, address, theme or note to find a page.</p>';return}",
    "const targetNode=$('[data-node=\"'+last+'\"],.item[data-id=\"'+last+'\"]');",
    "else if(before.where==='#actions')($('#actions [data-op=\"menu\"]')||$('#actions button'))?.focus({preventScroll:true});",
    "else if(before.where==='#views')($('#views [data-op=\"'+view+'\"]')||$('#views button'))?.focus({preventScroll:true});",
    "else{const heading=panel.querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}}",
    "else ($('.canvas')||$('#views [data-op=\"'+view+'\"]')||main.querySelector('button'))?.focus({preventScroll:true});",
    "if(id){linkFrom=id;linkOrigin=id;focus='';panel.hidden=true;toast('Choose another item to connect. Esc cancels.')}",
    "const last=focus||linkOrigin;focus='';linkFrom='';linkOrigin='';panel.hidden=true;",
    "const origin=linkOrigin;linkFrom='';linkOrigin='';",
    "function resetPinch(){",
    "if(touchPointers.size>=2)resetPinch();",
    "if(touchPointers.size===2){\n     resetPinch();",
  ]) assert.ok(script.includes(snippet), snippet);
  assert.ok((script.match(/if\(e\.isComposing\)return;/g) || []).length >= 2, 'IME compose Enter is ignored in map-name and note handlers');
  assert.ok(script.includes("if(e.key==='Enter'&&e.target.id==='find'&&!e.isComposing)"), 'Find ignores composing Enter');
  assert.ok(script.includes("if(e.key!=='Enter'||e.isComposing)return;"), 'My maps ignores composing Enter');
  assert.ok((script.match(/const token=dialogToken,wasOpen=dialog.open;/g) || []).length >= 5, 'all async dialog actions capture a token');
  assert.ok((script.match(/if\(g\.id!==expandedId\)continue;/g) || []).length === 2, 'layout renders only one expanded branch');
  assert.ok((script.match(/if\(useGrid\)continue;/g) || []).length === 2, 'dense grid skips expanded-branch collision and children');
  const undoAt = script.indexOf(" case 'undo':if(previous){");
  const undoClearAt = script.indexOf('linkOrigin=\'\';', undoAt);
  assert.ok(undoAt > 0 && undoClearAt > undoAt, 'undo clears link origin');
});

check('round 7 normalization rejects loose notes, sorts events, and drops failed references', () => {
  const now = 1767225600000;
  const raw = {
    events: [
      { id: 'v0', time: now + 300, reopenUrl: 'https://example.org/a' },
      { id: 'f1', time: now + 100, url: 'https://example.org/c', reopenUrl: null, failed: true },
      { id: 'v1', time: now + 200, reopenUrl: 'https://example.org/b' },
    ],
    groups: [{
      id: 'g0', title: 'Theme', ids: ['v0', 'f1', 'v1'], sources: ['v0', 'f1'],
      facts: [{ text: 'Fact A', ids: ['v0'] }, { text: 'Only failed', ids: ['f1'] }],
      sections: [{ id: 's0', title: 'A', ids: ['v0'] }, { id: 's1', title: 'Gone', ids: ['f1'] }],
      options: [{ id: 'o0', title: 'A', sourceIds: ['v0'] }, { id: 'o1', title: 'Gone', sourceIds: ['f1'] }],
      nextQuestion: { text: 'Which?', ids: ['v1', 'f1'], sourceIds: ['v0', 'f1'] },
      recap: { found: [{ text: 'A', sourceId: 'v0' }, { text: 'Gone', sourceId: 'f1' }], connections: [{ text: 'To A', sourceIds: ['v0', 'f1'] }] },
    }],
    links: [{ a: 'g0', b: 'v1', ids: ['v0', 'f1'] }, { a: 'g0', b: 'f1' }],
    hidden: ['g0:v0', 'g0:f1'],
    steps: [{ target: 'v0', body: 'Keep', done: false }, { target: 'f1', body: 'Drop', done: false }],
    expanded: ['f1', 'g0'],
    positions: { g0: { x: 1, y: 2 }, f1: { x: 4, y: 5 } },
    notes: [{ id: 'n0', title: 'Note' }],
  };
  const map = normalizeStoredMap(raw);
  assert.deepEqual(map.events.map(e => e.id), ['f1', 'v1', 'v0'], 'events normalize chronologically');
  const g = map.groups[0];
  assert.deepEqual(g.ids, ['v0', 'v1'], 'failed rows leave themes');
  assert.deepEqual(g.sources, ['v0']);
  assert.deepEqual(g.facts, [{ text: 'Fact A', ids: ['v0'] }]);
  assert.deepEqual(g.sections, [{ id: 's0', title: 'A', ids: ['v0'] }]);
  assert.deepEqual(g.options, [{ id: 'o0', title: 'A', sourceIds: ['v0'] }]);
  assert.deepEqual(g.nextQuestion, { text: 'Which?', ids: ['v1'], sourceIds: ['v0'] });
  assert.deepEqual(g.recap.found, [{ text: 'A', sourceId: 'v0' }]);
  assert.deepEqual(g.recap.connections, [{ text: 'To A', sourceIds: ['v0'] }]);
  assert.deepEqual(map.links.map(l => [l.a, l.b, l.ids]), [['g0', 'v1', ['v0']]]);
  assert.deepEqual(map.hidden, ['g0:v0']);
  assert.deepEqual(map.steps, [{ target: 'v0', body: 'Keep', done: false }]);
  assert.deepEqual(map.expanded, ['g0']);
  assert.deepEqual(Object.keys(map.positions), ['g0']);
  assert.equal(validSavedMap(map), true);
  assert.throws(() => normalizeStoredMap({
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
    notes: [{ id: 'loose', title: 'Reserved' }],
  }), /invalid notes/, 'note id loose is reserved for the reading-list bucket');
  const tied = normalizeStoredMap({
    events: [
      { id: 'v2', time: now, reopenUrl: 'https://example.org/b' },
      { id: 'v1', time: now, reopenUrl: 'https://example.org/a' },
    ],
    groups: [{ id: 'g0', title: 'A', ids: ['v2', 'v1'] }],
  });
  assert.deepEqual(tied.events.map(e => e.id), ['v1', 'v2'], 'equal times sort stably by id');
});

check('round 7 workspace limits and save guard helpers are enforced', () => {
  assert.deepEqual(WORKSPACE_LIMITS, { notes: 2000, groups: 4000, links: 6000 });
  assert.match(workspaceLimitMessage('notes'), /2,000-note/);
  assert.match(workspaceLimitMessage('groups'), /4,000-theme/);
  assert.match(workspaceLimitMessage('links'), /6,000-link/);
  const now = 1767225600000;
  const valid = {
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
    notes: [], links: [], steps: [], sources: [],
  };
  assert.equal(workspaceSaveProblem(valid), '');
  assert.match(workspaceSaveProblem({ ...valid, notes: Array.from({ length: 2001 }, () => ({})) }), /too many notes/);
  assert.match(workspaceSaveProblem({ ...valid, groups: Array.from({ length: 4001 }, () => ({})) }), /too many themes/);
  assert.match(workspaceSaveProblem({ ...valid, links: Array.from({ length: 6001 }, () => ({})) }), /too many links/);
  assert.match(workspaceSaveProblem({ ...valid, events: Array.from({ length: 2001 }, () => ({})) }), /too many visits/);
  assert.match(workspaceSaveProblem({ ...valid, steps: Array.from({ length: 2001 }, () => ({})) }), /too many next steps/);
  assert.match(workspaceSaveProblem({ ...valid, sources: Array.from({ length: MAP_LIMITS.sources + 1 }, () => []) }), /too many capture links/);
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  for (const snippet of [
    'function limitReached(kind,fieldId){',
    "if(state.notes.length>=WORKSPACE_LIMITS.notes){limitReached('notes','text');return}",
    "if(id&&state.links.length>=WORKSPACE_LIMITS.links){limitReached('links','text');return}",
    "if(state.links.length>=WORKSPACE_LIMITS.links){toast(workspaceLimitMessage('links'),false,8000);return}",
    "if(!id&&state.groups.length>=WORKSPACE_LIMITS.groups){limitReached('groups','newTheme');return}",
    'const problem=workspaceSaveProblem(state);',
    "return markSaveFailed(problem+' Your map is not saved. Download a copy before leaving.');",
  ]) assert.ok(script.includes(snippet), snippet);
});

check('round 7 erase tolerates unavailable IndexedDB and clears the active saved map', () => {
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  const clearAt = script.indexOf(" case 'clear':{");
  const block = script.slice(clearAt, script.indexOf('function fail(err', clearAt));
  assert.equal(block.includes('if(!ext&&uid)await discard(uid);'), false, 'erase no longer awaits discard unguarded');
  assert.ok(block.includes("try{localStorage.removeItem(key)}catch{}"), 'erase removes the web map regardless of library cleanup');
  assert.ok(block.includes("if(uid){try{await discard(uid)}catch{/* Library cleanup is best effort; the map is already erased. */}}"), 'erase ignores IndexedDB cleanup failures');
  assert.ok(block.indexOf('localStorage.removeItem(key)') < block.indexOf('discard(uid)'), 'active map removal happens before optional library cleanup');
  assert.ok(block.includes("if(!await deleteExtensionMap(revision))return;"), 'extension erase keeps its serialized delete path');
});

check('round 7 dense map hint, fit zoom, and locate/expand guidance are wired', () => {
  const css = readFileSync(new URL('../apps/day/day.css', import.meta.url), 'utf8');
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  assert.ok(css.includes('.panTip{display:block'), 'desktop dense hint is visible');
  assert.equal(css.includes('.panTip{display:none}'), false);
  for (const snippet of [
    'const dense=denseLayout(),compact=innerWidth<680,minZoom=dense?.18:compact?.4:.5;',
    "if($('.panTip')&&!dense)$('.panTip').hidden=(width+280)*zoom<=availW&&(height+105)*zoom<=availH;",
    "const dense=!!owner&&denseLayout();",
    "else if(dense&&!point)toast('Dense map shows themes only. Open List to find this page.');",
    "if(state.expanded.includes(id)&&denseLayout())toast('Dense map shows themes only. Open List to see pages in this theme.');",
  ]) assert.ok(script.includes(snippet), snippet);
});

check('round 7 shared question helper, revision normalization, and restore metadata are wired', () => {
  const both = { id: 'g0', recap: { question: 'Visible recap?' }, nextQuestion: { text: 'Hidden next?', ids: ['v0'] } };
  assert.deepEqual(groupQuestion(both), { text: 'Visible recap?', target: 'g0', source: 'recap' });
  assert.deepEqual(groupQuestion({ id: 'g1', nextQuestion: { text: 'Only next?', ids: ['v0'] } }), { text: 'Only next?', target: 'g1', source: 'nextQuestion' });
  assert.deepEqual(groupQuestion({ id: 'g2', recap: { question: '   ' }, nextQuestion: { text: 'Fallback?' } }), { text: 'Fallback?', target: 'g2', source: 'nextQuestion' });
  assert.deepEqual(groupQuestion({ id: 'g3' }), { text: '', target: '', source: '' });
  assert.equal(normalizeRevision('good-rev1'), 'good-rev1');
  for (const bad of ['bad id!', '', 1, {}, null, undefined]) assert.equal(normalizeRevision(bad), null);
  const now = 1767225600000;
  const map = normalizeStoredMap({
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
    sources: [['cap-1', 'https://example.org/a']], demo: true, revision: 'rev-1',
  });
  assert.deepEqual(map.sources, [['cap-1', 'https://example.org/a']]);
  assert.equal(map.demo, true);
  assert.equal(map.revision, 'rev-1');
  const invalidRevision = normalizeStoredMap({
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }],
    revision: { bad: true },
  });
  assert.equal('revision' in invalidRevision, false);
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  for (const snippet of [
    "const question=groupQuestion(g);",
    "if(question.text&&question.target)suggest(question.target,'Open question · '+title(g));",
    "case 'questionStep':stepEditor(id,'',groupQuestion(group(id)).text);break;",
    "question.source==='recap'?",
    "question.source==='nextQuestion'?",
    "const restoredSources=restore&&Array.isArray(result.sources)?result.sources:null;",
    "const restoredDemo=restore&&typeof result.demo==='boolean'?result.demo:null;",
    "sources:restoredSources??(captured?eligible.map(e=>[e.captureId,e.reopenUrl]):[]),demo:restoredDemo??demo",
    'revision=normalizeRevision(rawState?.revision);',
    'if(state){revision=normalizeRevision(state.revision);captured=!!state.sources?.length;}',
    'const times=state.events.map(e=>e.time),from=fmt(Math.min(...times)),to=fmt(Math.max(...times));',
    'for(const e of [...state.events].sort((a,b)=>a.time-b.time).reverse())if(!e.query&&eventUsable(e))suggest(e.id,\'Recent source · \'+fmt(e.time));',
  ]) assert.ok(script.includes(snippet), snippet);
  assert.equal(script.includes('revision=rawState?.revision??null'), false, 'boot does not keep a raw invalid revision');
  assert.equal(script.includes('const from=fmt(state.events[0].time),to=fmt(state.events.at(-1).time);'), false, 'heading range is chronological');
});

check('round 8 restoreMap rejects malformed fresh events and round-trips aliases and tabId', () => {
  const now = 1767225600000;
  const raw = normalizeStoredMap({
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a', pageTitle: 'A', tabId: 7 },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b', pageTitle: 'B' },
    ],
    groups: [{
      id: 'g0', title: 'Theme', ids: ['v0', 'v1'],
      facts: [
        { text: 'Both aliases', ids: ['v0'], sourceIds: ['v1'] },
        { text: 'Empty ids with source', ids: [], sourceIds: ['v0'] },
        { text: 'Empty both aliases', ids: [], sourceIds: [] },
        { text: 'No source' },
      ],
      sections: [
        { id: 's0', title: 'Ids only', ids: ['v0'] },
        { id: 's1', title: 'Source only', sourceIds: ['v1'] },
        { id: 's2', title: 'No refs' },
        { id: 's3', title: 'Empty refs', ids: [] },
      ],
      options: [
        { id: 'o1', title: 'Ids option', ids: ['v0'] },
        { id: 'o2', title: 'Source option', sourceIds: ['v1'] },
        { id: 'o3', title: 'Both options', ids: ['v0'], sourceIds: ['v1'] },
        { id: 'o4', title: 'Empty option refs', ids: [], sourceIds: [] },
      ],
      recap: { connections: [{ text: 'Alias connection', ids: ['v0'], sourceIds: ['v1'] }] },
      nextQuestion: { text: 'Which one?', sourceIds: ['v1'] },
    }],
  });
  assert.equal(validSavedMap(raw), true, 'alias fixture is save-valid');
  const file = mapFile(raw);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  assert.equal(validSavedMap(restored), true, 'restored alias map stays save-valid');
  const g = restored.groups[0];
  const fact = text => g.facts.find(f => f.text === text);
  assert.deepEqual(fact('Both aliases'), { text: 'Both aliases', ids: ['v0'], sourceIds: ['v1'] });
  assert.deepEqual(fact('Empty ids with source'), { text: 'Empty ids with source', ids: [], sourceIds: ['v0'] });
  assert.deepEqual(fact('Empty both aliases'), { text: 'Empty both aliases', ids: [], sourceIds: [] });
  assert.deepEqual(fact('No source'), { text: 'No source', ids: [] });
  const section = title => g.sections.find(s => s.title === title);
  assert.deepEqual(section('Ids only'), { id: 's0', title: 'Ids only', ids: ['v0'] });
  assert.deepEqual(section('Source only'), { id: 's1', title: 'Source only', ids: ['v1'], sourceIds: ['v1'] });
  assert.deepEqual(section('No refs'), { id: 's2', title: 'No refs' });
  assert.deepEqual(section('Empty refs'), { id: 's3', title: 'Empty refs', ids: [] });
  const option = id => g.options.find(o => o.id === id);
  assert.deepEqual(option('o1'), { id: 'o1', title: 'Ids option', ids: ['v0'] });
  assert.deepEqual(option('o2'), { id: 'o2', title: 'Source option', sourceIds: ['v1'] });
  assert.deepEqual(option('o3'), { id: 'o3', title: 'Both options', ids: ['v0'], sourceIds: ['v1'] });
  assert.deepEqual(option('o4'), { id: 'o4', title: 'Empty option refs', ids: [], sourceIds: [] });
  assert.deepEqual(g.recap.connections, [{ text: 'Alias connection', ids: ['v0'], sourceIds: ['v1'] }], 'connection aliases stay separate');
  assert.deepEqual(g.nextQuestion, { text: 'Which one?', ids: [], sourceIds: ['v1'] });
  assert.equal(restored.events.find(e => e.id === 'v0').tabId, 7, 'tabId survives the backup round-trip');
  const again = normalizeStoredMap(JSON.parse(JSON.stringify(restored)));
  assert.equal(validSavedMap(again), true, 'restored aliases normalize again');
  assert.deepEqual(again.groups[0].sections.map(s => s.title), ['Ids only', 'Source only', 'No refs', 'Empty refs']);
  assert.equal(again.groups[0].facts.find(f => f.text === 'No source').ids.length, 0, 'a source-free fact stays after re-normalizing');
  assert.equal(again.groups[0].facts.find(f => f.text === 'Empty both aliases').sourceIds.length, 0, 'empty alias lists stay empty');
  assert.deepEqual(again.groups[0].facts, g.facts, 'fact aliases are idempotent after restore');
  assert.deepEqual(again.groups[0].sections, g.sections, 'section aliases are idempotent after restore');
  assert.deepEqual(again.groups[0].options, g.options, 'option aliases are idempotent after restore');
  assert.deepEqual(again.groups[0].recap.connections, g.recap.connections, 'connection aliases are idempotent after restore');
  assert.deepEqual(again.groups[0].nextQuestion, g.nextQuestion, 'next-question aliases are idempotent after restore');
  const merged = mergeThemeRecords({ id: 'g0', title: 'A', ids: ['v0'], facts: [{ text: 'Fact', ids: [], sourceIds: ['v0'] }], sections: [{ title: 'Section', sourceIds: ['v0'] }], options: [{ id: 'o', title: 'Option', ids: ['v0'], sourceIds: [] }] }, { id: 'g1', title: 'B', ids: ['v1'] });
  assert.deepEqual(merged.facts[0].ids, ['v0'], 'merges read both fact ref aliases');
  assert.deepEqual(merged.sections[0].ids, ['v0'], 'merges read both section ref aliases');
  assert.deepEqual(merged.options[0].ids, ['v0'], 'merges read both option ref aliases');
  const one = normalizeStoredMap({ events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a' }], groups: [{ id: 'g0', title: 'One', ids: ['v0'] }] });
  const oneFile = mapFile(one);
  for (const bad of [[null], [undefined], [1], ['x']]) {
    assert.throws(() => restoreMap(oneFile, bad), /Invalid or incomplete Thread map/, 'malformed fresh event ' + String(bad[0]));
  }
});

check('round 8 restoreMap accepts minimal valid maps and rejects invalid event time types', () => {
  const now = 1767225600000;
  const minimal = {
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a', pageTitle: 'A' }],
    groups: [{ id: 'g0', title: 'Theme', ids: ['v0'] }],
  };
  assert.equal(validSavedMap(minimal), true, 'minimal map is save-valid');
  const file = JSON.parse(JSON.stringify(mapFile(minimal)));
  assert.equal('notes' in file, false);
  assert.equal('links' in file, false);
  assert.equal('hidden' in file, false);
  const restored = restoreMap(file, readDay(file, []).events);
  assert.equal(validSavedMap(restored), true, 'minimal map restores to a save-valid map');
  for (const key of ['notes', 'links', 'hidden', 'steps', 'expanded']) {
    assert.deepEqual(restored[key], [], 'minimal map gets an empty ' + key + ' list');
  }
  const one = normalizeStoredMap(minimal);
  const oneFile = mapFile(one);
  const reread = readDay(JSON.parse(JSON.stringify(oneFile)), []);
  for (const badTime of [String(now), null, undefined, now + 0.5, 0, -1, 8640000000000000, NaN]) {
    const fresh = reread.events.map(e => ({ ...e, time: badTime }));
    const badFile = structuredClone(oneFile);
    badFile.events[0].time = badTime;
    assert.throws(() => restoreMap(oneFile, fresh), /Invalid or incomplete Thread map/, 'fresh time ' + String(badTime));
    assert.throws(() => restoreMap(badFile, reread.events), /Invalid or incomplete Thread map/, 'backup time ' + String(badTime));
    assert.throws(() => restoreMap(badFile, fresh), /Invalid or incomplete Thread map/, 'matching bad times ' + String(badTime));
  }
});

check('round 8 connection targets stay existing non-self themes in normalize, validation, and restore', () => {
  const now = 1767225600000;
  const raw = {
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' },
      { id: 'v2', time: now + 2, url: 'https://example.org/c', reopenUrl: null, failed: true },
    ],
    groups: [{
      id: 'g0', title: 'A', ids: ['v0'],
      recap: { connections: [
        { text: 'To B', other: 'g1' },
        { text: 'To self', other: 'g0' },
        { text: 'To page', other: 'v1' },
        { text: 'To note', other: 'n0' },
        { text: 'To failed', other: 'v2' },
        { text: 'To missing', other: 'missing' },
      ] },
    }, { id: 'g1', title: 'B', ids: ['v1'] }],
    notes: [{ id: 'n0', title: 'Note' }],
  };
  const map = normalizeStoredMap(raw);
  const connections = map.groups.find(g => g.id === 'g0').recap.connections;
  assert.deepEqual(connections.map(c => [c.text, c.other]), [
    ['To B', 'g1'],
    ['To self', undefined],
    ['To page', undefined],
    ['To note', undefined],
    ['To failed', undefined],
    ['To missing', undefined],
  ], 'only the existing non-self theme target stays');
  assert.equal(validSavedMap(map), true);
  const restored = roundTripMap(map);
  const sourceGroup = restored.groups.find(g => g.title === 'A');
  const targetGroup = restored.groups.find(g => g.title === 'B');
  assert.deepEqual(sourceGroup.recap.connections.map(c => [c.text, c.other]), [
    ['To B', targetGroup.id],
    ['To self', undefined],
    ['To page', undefined],
    ['To note', undefined],
    ['To failed', undefined],
    ['To missing', undefined],
  ], 'restored connections keep only the theme target');
  const file = mapFile(map);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  for (const other of ['v1', 'v0', 'n0', 'v2', 'g0', 'missing']) {
    const bad = structuredClone(file);
    bad.groups.find(g => g.id === 'g0').recap.connections = [{ text: 'Bad target', other }];
    assert.throws(() => restoreMap(bad, reread.events), /Invalid or incomplete Thread map/, 'restore rejects ' + other);
  }
  for (const other of ['g0', 'v0', 'n0']) {
    const badMap = structuredClone(map);
    badMap.groups.find(g => g.id === 'g0').recap.connections = [{ text: 'Bad target', other }];
    assert.equal(validSavedMap(badMap), false, 'save validation rejects ' + other);
  }
});

check('round 8 usable interstitial-looking titles restore from their own backup', () => {
  const now = 1767225600000;
  const raw = normalizeStoredMap({
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a', pageTitle: 'Access denied' },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b', pageTitle: 'Normal page' },
    ],
    groups: [{ id: 'g0', title: 'Theme', ids: ['v0', 'v1'] }],
  });
  assert.equal(validSavedMap(raw), true);
  const file = mapFile(raw);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.notEqual(reread.events.find(e => e.reopenUrl.endsWith('/a')).failed, true, 'explicit usable row stays usable');
  const restored = restoreMap(file, reread.events);
  assert.deepEqual(restored.groups.map(g => g.ids.length), [2], 'both pages stay grouped');
  const single = normalizeStoredMap({
    events: [{ id: 'v0', time: now, reopenUrl: 'https://example.org/a', pageTitle: 'Access denied' }],
    groups: [{ id: 'g0', title: 'Theme', ids: ['v0'] }],
  });
  const singleFile = mapFile(single);
  const singleReread = readDay(JSON.parse(JSON.stringify(singleFile)), []);
  assert.equal(restoreMap(singleFile, singleReread.events).groups.length, 1, 'single page with a challenge-like title restores');
});

check('round 8 hidden links, expanded targets, and restore dedupe stay valid', () => {
  const now = 1767225600000;
  const base = {
    events: [
      { id: 'v0', time: now, reopenUrl: 'https://example.org/a' },
      { id: 'v1', time: now + 1, reopenUrl: 'https://example.org/b' },
      { id: 'v2', time: now + 2, url: 'https://example.org/c', reopenUrl: null, failed: true },
    ],
    groups: [{ id: 'g0', title: 'A', ids: ['v0'] }, { id: 'g1', title: 'B', ids: ['v1'] }],
    notes: [{ id: 'n0', title: 'Note' }], links: [], steps: [], sources: [],
  };
  assert.equal(workspaceSaveProblem({ ...base, hidden: [], expanded: [] }), '');
  assert.equal(workspaceSaveProblem({ ...base, hidden: ['g0:v0'], expanded: ['g0'] }), '');
  assert.equal(workspaceSaveProblem({ ...base, hidden: [], expanded: ['n0'] }), '', 'a note can be expanded while it exists');
  for (const hidden of [['g0:g0'], ['g0:v0', 'v0:g0'], ['g0:v0', 'g0:v0'], ['g0:missing'], ['g0:v2'], 'bad', ['bad']]) {
    assert.match(workspaceSaveProblem({ ...base, hidden, expanded: [] }), /hidden links/, 'hidden guard rejects ' + JSON.stringify(hidden));
  }
  assert.match(workspaceSaveProblem({ ...base, hidden: Array.from({ length: MAP_LIMITS.hidden + 1 }, () => 'g0:v0'), expanded: [] }), /too many hidden links/);
  for (const expanded of [['missing'], ['v2'], ['g0', 'v0'], 'g0']) {
    assert.match(workspaceSaveProblem({ ...base, hidden: [], expanded }), /expanded themes/, 'expanded guard rejects ' + JSON.stringify(expanded));
  }
  const mapped = id => id === 'g1' ? 'g0' : id;
  assert.deepEqual(remapHiddenLinks(['g1:g0', 'g1:g1', 'g1:g2', 'g0:g2', 'g0:missing', 'g0:g2'], mapped, new Set(['g0', 'g2'])), ['g0:g2']);
  const map = normalizeStoredMap({ events: base.events.filter(e => !e.failed), groups: [{ id: 'g0', title: 'A', ids: ['v0'] }, { id: 'g1', title: 'B', ids: ['v1'] }] });
  const full = { notes: [], links: [], expanded: [], positions: {}, steps: [], name: '', pasted: false, ...map, hidden: Array.from({ length: MAP_LIMITS.hidden }, () => 'g0:g1') };
  const file = mapFile(full);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  assert.deepEqual(restored.hidden, ['g0:g1'], 'restoreMap dedupes hidden links');
  assert.equal(validSavedMap(restored), true);
  const nextHidden = [...restored.hidden, 'g0:v1'];
  assert.equal(validSavedMap({ ...restored, hidden: nextHidden }), true, 'another dismissal after restore stays valid');
});

check('round 8 workspace guards merge hidden keys, clear removed expanded notes, protect drafts, and move expanded children', () => {
  const script = readFileSync(new URL('../apps/day/day.mjs', import.meta.url), 'utf8');
  const model = readFileSync(new URL('../apps/day/map-model.mjs', import.meta.url), 'utf8');
  for (const snippet of [
    'state.hidden=remapHiddenLinks(state.hidden,mapped,knownIds);',
    'state.expanded=state.expanded.filter(k=>k!==id);delete state.positions[id]',
    "if(state.hidden.length>=MAP_LIMITS.hidden){toast(workspaceLimitMessage('hidden'),false,8000);break}",
    'if(loading||dialog.open){',
    'pendingHash=hash;',
    "toast('Finish the open dialog before importing saved visits.');",
    'if(pendingHash&&location.hash===pendingHash&&!loading&&!dialog.open&&!stale){',
    'const next=pendingHash;',
    'handleHash().catch(()=>{});',
    'function branchChildren(p){',
    'function branchElement(entry){',
    'if(p)drag.children=branchChildren(p).map(',
    'const shiftX=p.x-sx,shiftY=p.y-sy;',
    'child.entry.x=child.x+shiftX;child.entry.y=child.y+shiftY;',
    'for(const refresh of redrawEdges.get(child.entry.id)??[])refresh();',
    "data-more-id=\"'+esc(id.slice(5))+'\"",
  ]) assert.ok(script.includes(snippet), snippet);
  assert.ok(script.includes('const knownIds=new Set([...state.events.filter(eventUsable).map(e=>e.id),...state.groups.map(g=>g.id),...(state.notes??[]).map(n=>n.id)]);'));
  assert.ok(model.includes("if (!Array.isArray(hidden) || hidden.length > MAP_LIMITS.hidden) return 'This map has too many hidden links.';"));
  assert.ok(model.includes('export function remapHiddenLinks(keys, mapId, known) {'));
  assert.ok(model.includes('ref && ref !== group.id'));
});

if (failed) {
  console.error('ui regressions failed:', failed);
  process.exit(1);
}
console.log('ui regressions passed');
