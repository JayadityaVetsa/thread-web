#!/usr/bin/env node
// Focused regressions for core data integrity, pivot speed, merge metadata,
// duplicate ids and Wikipedia topic joins. No browser or extensions needed.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay, insights} from '../packages/core/day.mjs';
import {mapFile, restoreMap} from '../packages/core/map-file.mjs';
import {clusterTopics, mergeFragmentProjects, _internals} from '../packages/core/cluster.mjs';
import {threadText} from '../packages/core/relate.mjs';

const vocab = JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url), 'utf8'));
const buf = await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode = createEncoder(vocab, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const clock = Date.parse('2026-12-19T10:00:00Z');
const M = 60000;
let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('ok -', name); }
  catch (error) { console.error('FAIL -', name); throw error; }
}

check('map backup round-trips rich research fields and interstitial rows', () => {
  const data = readDay([
    {id: 'r0', url: 'https://www.google.com/search?q=best+laptop', pageTitle: 'best laptop', time: clock},
    {id: 'r1', url: 'https://www.apple.com/macbook', pageTitle: 'MacBook Pro', time: clock + M,
      headings: ['MacBook Pro overview', 'Price'], activeMs: 42000, switches: 3},
    {id: 'r2', url: 'https://sqlite.org/isolation.html', pageTitle: 'Just a moment...', time: clock + 2 * M},
  ]);
  const out = analyzeDay(data.events, encode, false);
  const group = out.groups[0];
  group.titleOverride = 'Laptop shortlist';
  group.reason = 'Search plus saved results.';
  group.days = ['2026-12-19', '2026-12-20'];
  group.goal = 'Pick a laptop that travels well.';
  group.sources = [group.ids[0]];
  group.facts = [{text: 'MacBook Pro is light.', ids: [group.ids[1]]}];
  group.sections = [{id: 'prices', title: 'Prices', ids: [group.ids[1]], detail: 'Price details', query: 'price'}];
  group.nextQuestion = {text: 'Compare weights?', ids: [...group.ids], from: 'laptop:check'};
  group.recap = {
    goal: 'What laptop fits the trip?', status: 'open', statusText: 'Still comparing.',
    question: 'Which one is lighter?', shift: null,
    found: [{text: 'MacBook Pro is light.', sourceId: group.ids[1]}],
    connections: [{text: 'A saved page also appears elsewhere.', kind: 'shared'}],
  };
  group.options = [{id: 'mac', title: 'MacBook', sourceIds: [group.ids[1]]}];
  const note = {id: 'nA', kind: 'note', title: 'my note', titleOverride: 'Renamed note'};
  const renamedEvents = data.events.map((e, i) => i === 1 ? { ...e, titleOverride: 'Renamed page' } : e);
  const state = {
    ...out, events: renamedEvents, notes: [note],
    positions: {[group.id]: {x: 10, y: 20}, [note.id]: {x: 4, y: 5}},
    hidden: [], expanded: [group.id],
    links: [{a: group.id, b: note.id, user: true, reason: 'my link', ids: [group.ids[1]], score: 0.5}],
    name: 'Map name', pasted: false, steps: [{target: group.id, body: 'Do next', done: false}],
  };
  const file = mapFile(state);
  assert.equal(file.version, 2);
  assert.equal(file.events.length, 3);
  assert.equal(file.events[2].reopenUrl, null);
  assert.equal(file.events[2].failed, true);
  assert.equal(file.events[1].headings.length, 2);
  assert.equal(file.events[1].activeMs, 42000);

  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(reread.skipped, 0, 'backup rows must not be skipped by the privacy filter');
  assert.equal(reread.events.length, 3);
  assert.equal(reread.events[2].failed, true);
  assert.equal(reread.events[2].reopenUrl, null);
  assert.deepEqual(reread.events[1].headings, ['MacBook Pro overview', 'Price']);
  assert.equal(reread.events[1].activeMs, 42000);
  assert.equal(reread.events[1].switches, 3);

  const restored = restoreMap(JSON.parse(JSON.stringify(file)), reread.events);
  assert.equal(restored.events.length, 3);
  assert.equal(restored.events[0].query, 'best laptop');
  assert.equal(restored.events[0].pageTitle, 'best laptop');
  assert.equal(restored.events[1].titleOverride, 'Renamed page');
  assert.equal(restored.groups.length, 1);
  const [rg] = restored.groups;
  assert.equal(rg.title, group.title);
  assert.equal(rg.titleOverride, 'Laptop shortlist');
  assert.equal(rg.kind, 'research-memory');
  assert.equal(rg.reason, group.reason);
  assert.deepEqual(rg.days, group.days);
  assert.equal(rg.goal, group.goal);
  assert.deepEqual(rg.sources, [rg.ids[0]]);
  assert.deepEqual(rg.facts, [{text: 'MacBook Pro is light.', ids: [rg.ids[1]]}]);
  assert.deepEqual(rg.sections, [{id: 'prices', title: 'Prices', ids: [rg.ids[1]], detail: 'Price details', query: 'price'}]);
  assert.deepEqual(rg.nextQuestion, {text: 'Compare weights?', ids: rg.ids, from: 'laptop:check'});
  assert.equal(rg.recap.goal, 'What laptop fits the trip?');
  assert.equal(rg.recap.status, 'open');
  assert.equal(rg.recap.statusText, 'Still comparing.');
  assert.equal(rg.recap.question, 'Which one is lighter?');
  assert.deepEqual(rg.recap.found, [{text: 'MacBook Pro is light.', sourceId: rg.ids[1]}]);
  assert.deepEqual(rg.recap.connections, [{text: 'A saved page also appears elsewhere.', kind: 'shared'}]);
  assert.deepEqual(rg.options, [{id: 'mac', title: 'MacBook', sourceIds: [rg.ids[1]]}]);
  assert.equal(rg.ids.includes(reread.events[2].id), false);
  assert.equal(restored.notes.length, 1);
  assert.equal(restored.notes[0].title, 'my note');
  assert.equal(restored.notes[0].titleOverride, 'Renamed note');
  assert.deepEqual(Object.keys(restored.positions).sort(), [rg.id, restored.notes[0].id].sort());
  assert.equal(restored.positions[rg.id].x, 10);
  assert.equal(restored.steps[0].target, rg.id);
  assert.equal(restored.steps[0].body, 'Do next');
  assert.equal(restored.links[0].a, rg.id);
  assert.equal(restored.links[0].b, restored.notes[0].id);
  assert.deepEqual(restored.links[0].ids, [rg.ids[1]]);
  assert.equal(restored.name, 'Map name');

  // Version 1 backups still restore their simpler shape.
  const simpleData = readDay([
    {id: 'a0', url: 'https://www.google.com/search?q=quiet+keyboard', pageTitle: 'quiet keyboard', time: clock},
    {id: 'a1', url: 'https://example.org/products/keyboard', pageTitle: 'Keyboard review', time: clock + M},
  ]);
  const simple = analyzeDay(simpleData.events, encode, false);
  const legacy = {
    format: 'thread-map', version: 1,
    events: simpleData.events.map(({id, reopenUrl, pageTitle, time}) => ({id, url: reopenUrl, title: pageTitle, time})),
    groups: simple.groups.map(g => ({id: g.id, title: g.title, ids: g.ids})),
    notes: [], hidden: [], expanded: [], links: [], positions: {}, name: 'Legacy', steps: [], pasted: false,
  };
  const legacyRead = readDay(JSON.parse(JSON.stringify(legacy)), []);
  const legacyRestored = restoreMap(legacy, legacyRead.events);
  assert.equal(legacyRestored.groups.length, simple.groups.length);
  assert.equal(legacyRestored.groups[0].ids.length, simple.groups[0].ids.length);
  assert.equal(legacyRestored.name, 'Legacy');
});

check('malformed backups fail with friendly errors, not TypeError', () => {
  const data = readDay([
    {id: 'm0', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock},
    {id: 'm1', url: 'https://example.org/beta', pageTitle: 'Beta guide', time: clock + M},
  ]);
  const out = analyzeDay(data.events, encode, false);
  const file = mapFile({events: data.events, notes: [{id: 'n1', kind: 'note', title: 'note'}],
    positions: {}, hidden: [], expanded: [], links: [], name: 'Map', ...out});
  const fresh = readDay(JSON.parse(JSON.stringify(file)), []).events;
  const expectFriendly = (label, mutate) => {
    const bad = structuredClone(file);
    mutate(bad);
    assert.throws(() => restoreMap(bad, fresh), err => {
      assert.ok(err instanceof Error, label + ': expected Error');
      assert.match(err.message, /Thread map/, label + ': ' + err.message);
      assert.doesNotMatch(err.message, /Cannot read|TypeError/, label);
      return true;
    });
  };
  expectFriendly('null event', bad => { bad.events[0] = null; });
  expectFriendly('null position', bad => { bad.positions[bad.groups[0].id] = null; });
  expectFriendly('huge position', bad => { bad.positions[bad.groups[0].id] = {x: 5e6, y: 0}; });
  expectFriendly('future version', bad => { bad.version = 99; });
  expectFriendly('bad group id', bad => { bad.groups[0].id = 'bad:id'; });
  expectFriendly('null note', bad => { bad.notes = [null]; });
  expectFriendly('bad link reason', bad => { bad.links = [{a: bad.groups[0].id, b: 'n1', reason: 3}]; });
  // Events that do not match the backup rows are rejected.
  const wrong = fresh.map(e => ({...e, time: e.time + 999999}));
  assert.throws(() => restoreMap(file, wrong), /Thread map/);
  // A failed event cannot be assigned to a group.
  const withFailed = mapFile({events: readDay([
    {id: 'f0', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock},
    {id: 'f1', url: 'https://example.org/beta', pageTitle: 'Just a moment...', time: clock + M},
  ]).events, notes: [], positions: {}, hidden: [], expanded: [], links: [], name: 'Map', ...out});
  const freshFailed = readDay(withFailed, []).events;
  const badFailed = structuredClone(withFailed);
  badFailed.groups[0].ids.push(badFailed.events[1].id);
  assert.throws(() => restoreMap(badFailed, freshFailed), /Thread map/);
});

check('duplicate source ids never create self-parent links', () => {
  const data = readDay([
    {id: 'dup', url: 'https://example.org/one', pageTitle: 'One', time: clock},
    {id: 'dup', url: 'https://example.org/two', pageTitle: 'Two', time: clock + 1000, linkParentId: 'dup'},
    {id: 'dup', url: 'https://example.org/three', pageTitle: 'Three', time: clock + 2000, sameTabParentId: 'dup'},
    {id: 'self', url: 'https://example.org/four', pageTitle: 'Four', time: clock + 3000, linkParentId: 'self'},
  ]);
  const [a, b, c, d] = data.events;
  assert.equal(a.linkParentId, undefined);
  assert.equal(b.linkParentId, a.id);
  assert.equal(c.sameTabParentId, a.id);
  assert.equal(d.linkParentId, undefined);
  for (const e of data.events) {
    assert.notEqual(e.linkParentId, e.id);
    assert.notEqual(e.sameTabParentId, e.id);
  }
});

function brutePivots(events, limit = 200) {
  const out = [];
  const q = events.filter(e => e.query).sort((a, b) => a.time - b.time);
  for (let i = 0; i < q.length && out.length < limit; i++) for (let j = i + 1; j < q.length && out.length < limit; j++) {
    const a = threadText(q[i].query).words, b = threadText(q[j].query).words;
    const shared = [...a.keys()].filter(w => b.has(w) && w.length >= 3);
    const added = [...b.keys()].filter(w => !a.has(w) && w.length >= 3);
    if (shared.length < 2 || added.length < 1 || q[j].time - q[i].time < 60000) continue;
    out.push({from: q[i].query, to: q[j].query, shared, added});
  }
  return out;
}

check('insights pivots match the reference and stay fast at 1,200 searches', () => {
  const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'theta', 'iota', 'kappa', 'lambda', 'sqlite', 'locking', 'timeout', 'index'];
  const events = [];
  for (let i = 0; i < 70; i++) {
    const pick = [];
    for (let k = 0; k < 4; k++) pick.push(words[(i * 7 + k * 3 + i * k) % words.length]);
    events.push({id: 'q' + i, query: [...new Set(pick)].join(' '), time: clock + i * 37000, reopenUrl: 'https://x.test/' + i});
  }
  const groups = [{id: 'g0', title: 'x', ids: events.map(e => e.id)}];
  assert.deepEqual(insights(events, groups, []).pivots, brutePivots(events));

  const many = [];
  for (let i = 0; i < 1200; i++) {
    many.push({id: 's' + i, query: 'topic alpha beta ' + i + ' delta' + (i % 7), time: clock + i * 1000, reopenUrl: 'https://x.test/' + i});
  }
  const t0 = performance.now();
  const result = insights(many, [{id: 'g0', title: 'x', ids: many.map(e => e.id)}], []);
  const elapsed = performance.now() - t0;
  assert.equal(result.pivots.length, 200);
  assert.ok(elapsed < 2000, '1200-search insights took ' + Math.round(elapsed) + 'ms');
  const same = [];
  for (let i = 0; i < 1200; i++) same.push({id: 'u' + i, query: 'alpha beta', time: clock + i * 1000});
  const t1 = performance.now();
  const none = insights(same, [{id: 'g0', title: 'x', ids: same.map(e => e.id)}], []);
  assert.equal(none.pivots.length, 0);
  assert.ok(performance.now() - t1 < 2000);
  console.log('   pivot timings: varied', Math.round(elapsed) + 'ms, identical', Math.round(performance.now() - t1) + 'ms');
});

check('fragment merges keep metadata, sections, next questions and connections', () => {
  const known = new Map();
  const add = (id, title, time, url) => known.set(id, {id, url, reopenUrl: url, pageTitle: title, time, description: ''});
  add('a1', 'SQLite WAL mode', clock, 'https://sqlite.org/wal.html');
  add('a2', 'SQLite WAL file format', clock + 1000, 'https://sqlite.org/walformat.html');
  add('b1', 'SQLite WAL mode', clock + 2000, 'https://sqlite.org/wal.html');
  add('b2', 'SQLite WAL file format', clock + 3000, 'https://sqlite.org/walformat.html');
  const A = {
    id: 'research-a', kind: 'research-memory', title: 'Research A', searchCount: 0, sourceIds: ['a1', 'a2'],
    sections: [{id: 's1', title: 'WAL mode', sourceIds: ['a1']}],
    recap: {goal: 'Original goal', question: 'Why?', connections: [{kind: 'shared', other: 'research-b', text: 'Points to B', sourceIds: ['a1']}], found: []},
    nextQuestion: null,
  };
  const B = {
    id: 'research-b', kind: 'research-memory', title: 'Research B', searchCount: 0, sourceIds: ['b1', 'b2'],
    sections: [{id: 's2', title: 'WAL format', sourceIds: ['b1']}],
    recap: {goal: null, question: null, connections: [{kind: 'shared', other: 'research-a', text: 'Points back to A', sourceIds: ['b1']}], found: []},
    nextQuestion: {text: 'Follow up', sourceIds: ['b1']},
  };
  const C = {
    id: 'research-c', kind: 'research-memory', title: 'Other thread', searchCount: 1, sourceIds: ['c1'],
    recap: {goal: 'Other', question: null, connections: [{kind: 'answers', other: 'research-b', text: 'C to B', sourceIds: ['c1']}], found: []},
    nextQuestion: null,
  };
  const projects = [A, B, C];
  mergeFragmentProjects(projects, known, encode);
  assert.equal(projects.length, 2);
  const merged = projects.find(p => p.id === 'research-a');
  assert.ok(merged, 'richer research project A is kept');
  assert.equal(merged.kind, 'research-memory');
  assert.equal(merged.sourceIds.length, 4);
  assert.equal(merged.title, 'SQLite WAL');
  assert.deepEqual(merged.sections.map(s => s.id), ['s1', 's2']);
  assert.equal(merged.recap.goal, 'Original goal');
  assert.equal(merged.recap.connections.length, 0, 'self connection to the absorbed project is removed');
  assert.equal(merged.nextQuestion.text, 'Follow up');
  const observer = projects.find(p => p.id === 'research-c');
  assert.equal(observer.recap.connections[0].other, 'research-a', 'reference to absorbed project is remapped');

  const members = ['mit license', 'apache 2.0 choosealicense', 'apache license full text', 'mit license summary']
    .map((title, i) => {
      const row = {id: 't' + i, host: 'x.test', segments: [], key: 'x' + i, time: 0, day: ''};
      return {..._internals.build(row, {pageTitle: title}, encode), id: 't' + i};
    });
  const mixed = _internals.clusterName(members, encode);
  assert.equal(mixed, 'License');
});

check('Wikipedia pages join a strongly supported topic but unrelated pages stay out', () => {
  const mk = (id, host, path, title, time) => ({
    event: {id, url: 'https://' + host + path, reopenUrl: 'https://' + host + path, pageTitle: title, time, description: ''},
    row: {id, host, segments: path.split('/').filter(Boolean).map(s => s.replace(/[-_]/g, ' ')), time, day: '2026-12-19', key: 'https://' + host + path, phrase: title},
  });
  const items = [
    mk('w1', 'sqlite.org', '/wal.html', 'SQLite WAL mode', 1),
    mk('w2', 'sqlite.org', '/walformat.html', 'SQLite WAL file format', 2),
    mk('w3', 'en.wikipedia.org', '/wiki/SQLite_WAL', 'SQLite WAL — Wikipedia', 3),
    mk('w4', 'en.wikipedia.org', '/wiki/Sourdough', 'Sourdough', 4),
  ];
  const known = new Map(items.map(item => [item.row.id, item.event]));
  const clusters = clusterTopics(items.map(item => item.row), known, encode);
  assert.equal(clusters.length, 1);
  assert.deepEqual([...clusters[0].sourceIds].sort(), ['w1', 'w2', 'w3']);
  // Broad single-word Wikipedia overviews stay loose.
  const broad = [
    mk('x1', 'sqlite.org', '/wal.html', 'Write-Ahead Logging — SQLite', 1),
    mk('x2', 'sqlite.org', '/isolation.html', 'Isolation In SQLite', 2),
    mk('x3', 'en.wikipedia.org', '/wiki/SQLite', 'SQLite — Wikipedia', 3),
  ];
  const broadClusters = clusterTopics(broad.map(item => item.row), new Map(broad.map(item => [item.row.id, item.event])), encode);
  assert.equal(broadClusters.some(c => c.sourceIds.includes('x3')), false);
});

console.log('core regressions passed:', passed);
