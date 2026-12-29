#!/usr/bin/env node
// Focused regressions for core data integrity, pivot speed, merge metadata,
// duplicate ids and Wikipedia topic joins. No browser or extensions needed.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay, remapConnections, insights, relatedPages} from '../packages/core/day.mjs';
import {sanitizeProjectUrl, researchAddress, normalizeHost, isGoogleSearchHost, withheldRule} from '../packages/core/capture.mjs';
import {mapFile, restoreMap, linksFromText} from '../packages/core/map-file.mjs';
import {MAP_LIMITS} from '../packages/core/limits.mjs';
import {clusterTopics, mergeFragmentProjects, _internals} from '../packages/core/cluster.mjs';
import {threadText} from '../packages/core/relate.mjs';
import {mergeReview} from '../packages/core/merge.mjs';
import {readableAddress} from '../packages/core/journeys.mjs';
import {normalizeStoredMap} from '../apps/day/map-model.mjs';
import {validSavedMap} from '../apps/extension/store.mjs';
import {scoreScenario} from './runner.mjs';
import scenarios from './scenarios.mjs';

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
  const renamedEvents = data.events.map((e, i) => i === 1 ? { ...e, titleOverride: 'Renamed page', captureId: 'cap-123' } : e);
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
  assert.equal(file.events[1].captureId, 'cap-123');

  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(reread.skipped, 0, 'backup rows must not be skipped by the privacy filter');
  assert.equal(reread.events.length, 3);
  assert.equal(reread.events[2].failed, true);
  assert.equal(reread.events[2].reopenUrl, null);
  assert.deepEqual(reread.events[1].headings, ['MacBook Pro overview', 'Price']);
  assert.equal(reread.events[1].activeMs, 42000);
  assert.equal(reread.events[1].switches, 3);
  assert.equal(reread.events[1].captureId, 'cap-123');

  const restored = restoreMap(JSON.parse(JSON.stringify(file)), reread.events);
  assert.equal(restored.events.length, 3);
  assert.equal(restored.events[0].query, 'best laptop');
  assert.equal(restored.events[0].pageTitle, 'best laptop');
  assert.equal(restored.events[1].titleOverride, 'Renamed page');
  assert.equal(restored.events[1].captureId, 'cap-123');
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

function assertOutputLimits(out) {
  for (const g of out.groups) {
    assert.ok(g.title.length <= MAP_LIMITS.groupTitle, 'group title cap');
    if (g.kind !== undefined) assert.ok(g.kind.length <= MAP_LIMITS.groupKind && /^[a-z][a-z0-9-]*$/.test(g.kind), 'group kind cap');
    if (g.reason !== undefined) assert.ok(g.reason.length <= MAP_LIMITS.groupReason, 'group reason cap');
    if (g.goal !== undefined) assert.ok(g.goal.length <= MAP_LIMITS.groupGoal, 'group goal cap');
    if (g.days !== undefined) assert.ok(g.days.length <= MAP_LIMITS.days && g.days.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d)), 'group days cap');
    if (g.facts !== undefined) {
      assert.ok(g.facts.length <= MAP_LIMITS.facts, 'facts cap');
      for (const f of g.facts) assert.ok(f.text.length <= MAP_LIMITS.factText, 'fact text cap');
    }
    if (g.sections !== undefined) {
      assert.ok(g.sections.length <= MAP_LIMITS.sections, 'sections cap');
      for (const s of g.sections) {
        assert.ok(s.id.length <= MAP_LIMITS.sectionId, 'section id cap');
        assert.ok(s.title.length <= MAP_LIMITS.sectionTitle, 'section title cap');
        if (s.detail !== undefined) assert.ok(s.detail.length <= MAP_LIMITS.sectionDetail, 'section detail cap');
        if (typeof s.query === 'string') assert.ok(s.query.length <= MAP_LIMITS.sectionQuery, 'section query cap');
      }
    }
    if (g.options !== undefined) {
      assert.ok(g.options.length <= MAP_LIMITS.options, 'options cap');
      for (const o of g.options) {
        assert.ok(o.id.length <= MAP_LIMITS.optionId, 'option id cap');
        assert.ok(o.title.length <= MAP_LIMITS.optionTitle, 'option title cap');
      }
    }
    if (g.nextQuestion !== undefined) {
      assert.ok(g.nextQuestion.text.length <= MAP_LIMITS.nextQuestion, 'next question cap');
      if (g.nextQuestion.from !== undefined) assert.ok(g.nextQuestion.from.length <= MAP_LIMITS.nextQuestionFrom, 'next question from cap');
    }
    if (g.recap !== undefined) {
      for (const key of ['goal', 'statusText', 'question', 'shift']) {
        if (g.recap[key] !== undefined) assert.ok(g.recap[key].length <= MAP_LIMITS.recapText, 'recap text cap');
      }
      if (g.recap.status !== undefined) assert.ok(g.recap.status.length <= MAP_LIMITS.recapStatus, 'recap status cap');
      if (g.recap.found !== undefined) {
        assert.ok(g.recap.found.length <= MAP_LIMITS.recapFound, 'recap found cap');
        for (const f of g.recap.found) assert.ok(f.text.length <= MAP_LIMITS.recapText, 'recap found text cap');
      }
      if (g.recap.connections !== undefined) {
        assert.ok(g.recap.connections.length <= MAP_LIMITS.recapConnections, 'connection cap');
        for (const c of g.recap.connections) {
          if (typeof c === 'string') assert.ok(c.length <= MAP_LIMITS.connectionText, 'connection text cap');
          else {
            assert.ok(c.text.length <= MAP_LIMITS.connectionText, 'connection text cap');
            if (c.kind !== undefined) assert.ok(c.kind.length <= MAP_LIMITS.connectionKind, 'connection kind cap');
          }
        }
      }
      if (g.recap.options !== undefined) {
        assert.ok(g.recap.options.length <= MAP_LIMITS.options && g.recap.options.every(o => typeof o === 'string' && o.length <= MAP_LIMITS.optionTitle), 'recap options cap');
      }
    }
  }
  for (const l of out.links) {
    assert.ok(l.reason.length <= MAP_LIMITS.linkReason, 'link reason cap');
    assert.ok(l.ids.length <= MAP_LIMITS.linkIds, 'link ids cap');
    assert.ok(l.score === undefined || (Number.isFinite(l.score) && Math.abs(l.score) <= 1000000), 'link score cap');
  }
}

function assertPartitionAndRestore(events, out, pasted = false) {
  const byId = new Map(events.map(e => [e.id, e]));
  const seen = new Map(), groupIds = new Set();
  for (const g of out.groups) {
    assert.ok(g.ids.length > 0, 'empty group ' + g.id);
    assert.ok(!groupIds.has(g.id), 'duplicate group id ' + g.id);
    groupIds.add(g.id);
    assert.equal(new Set(g.ids).size, g.ids.length, 'duplicate member in ' + g.id);
    for (const id of g.ids) {
      assert.ok(byId.has(id), 'unknown event ' + id);
      assert.equal(!!byId.get(id).failed, false, 'failed event in group ' + id);
      assert.equal(seen.has(id), false, 'event ' + id + ' appears in multiple groups');
      seen.set(id, g.id);
    }
  }
  for (const e of events) if (!e.failed) assert.ok(seen.has(e.id), 'ungrouped event ' + e.id);
  assert.equal(seen.size, events.filter(e => !e.failed).length);
  const state = {events, ...out, notes: [], links: [], hidden: [], expanded: [], positions: {}, name: 'Round trip', steps: [], pasted};
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  assert.equal(restored.groups.length, out.groups.length);
  return {file, restored};
}

check('analyzeDay output is a partition and restores from its own backup', () => {
  const overlapRows = [
    {id: 'o0', url: 'https://example.org/keyboard-sqlite', pageTitle: 'SQLite keyboard', time: clock},
    {id: 'o1', url: 'https://example.org/other-page', pageTitle: 'SQLite transactions locking', time: clock + M},
    {id: 'o2', url: 'https://example.org/third-page', pageTitle: 'Keyboard switches', time: clock + 2 * M},
  ];
  const overlap = readDay(overlapRows).events;
  const overlapOut = analyzeDay(overlap, encode, false);
  assertPartitionAndRestore(overlap, overlapOut);
  assert.equal(overlapOut.groups.filter(g => g.ids.includes('v0')).length, 1, 'overlapping rule claim is placed once');

  const dupRows = [
    {id: 'd0', url: 'https://example.org/notes/alpha-gardening', pageTitle: 'X', time: clock},
    {id: 'd1', url: 'https://example.org/notes/alpha-gardening', pageTitle: 'X', time: clock + M},
  ];
  const dup = readDay(dupRows).events;
  const dupOut = analyzeDay(dup, encode, false);
  assert.ok(dupOut.groups.some(g => g.id === 'loose' && g.ids.length === 2), 'duplicate loose visits stay in the map');
  assertPartitionAndRestore(dup, dupOut);

  const titles = ['SQLite keyboard', 'SQLite transactions locking', 'Keyboard switches', 'Quiet mechanical keyboard',
    'MacBook Pro review', 'Travel laptop guide', 'Sourdough bread recipe', 'NASA James Webb telescope',
    'Hiking trails in Utah', 'Write-Ahead Logging — SQLite', 'Python sqlite3 docs', 'Best laptop 2026',
    'Keyboard comparison', 'Alpha guide', 'Beta notes', 'X', 'Y'];
  const safeUrls = ['https://example.org/keyboard', 'https://example.org/sqlite', 'https://sqlite.org/wal.html',
    'https://docs.python.org/3/library/sqlite3.html', 'https://example.org/a', 'https://example.org/b',
    'https://example.org/notes/alpha-gardening', 'https://www.apple.com/macbook', 'https://example.org/keyboard'];
  let seed = 0x5eed1234;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let c = 0; c < 100; c++) {
    try {
      const count = 2 + Math.floor(rand() * 5), rows = [];
      for (let i = 0; i < count; i++) {
        const title = titles[Math.floor(rand() * titles.length)];
        const query = i > 0 && rand() < 0.18;
        const url = query
          ? 'https://www.google.com/search?q=' + encodeURIComponent(title.toLowerCase().replace(/[^a-z0-9]+/g, '+'))
          : safeUrls[Math.floor(rand() * safeUrls.length)];
        rows.push({id: 'r' + c + '-' + i, url, pageTitle: title, time: clock + c * 86400000 + i * 60000});
      }
      const data = readDay(rows);
      const pasted = rand() < 0.3;
      const out = analyzeDay(data.events, encode, pasted);
      assertOutputLimits(out);
      assertPartitionAndRestore(data.events, out, pasted);
    } catch (error) {
      error.message = 'fuzz case ' + c + ': ' + error.message;
      throw error;
    }
  }
});

check('fragment merges keep recap fields and options from both sides', () => {
  const known = new Map();
  const add = (id, title, time, url) => known.set(id, {id, url, reopenUrl: url, pageTitle: title, time, description: ''});
  add('ma1', 'SQLite WAL mode', clock, 'https://sqlite.org/wal.html');
  add('ma2', 'SQLite WAL file format', clock + 1000, 'https://sqlite.org/walformat.html');
  add('mb1', 'SQLite WAL mode', clock + 2000, 'https://sqlite.org/wal.html');
  add('mb2', 'SQLite WAL file format', clock + 3000, 'https://sqlite.org/walformat.html');
  const A = {
    id: 'research-a', kind: 'research-memory', title: 'Research A', searchCount: 0, sourceIds: ['ma1', 'ma2'],
    goal: 'Top goal A', sources: ['ma1'], facts: [{text: 'Fact A', ids: ['ma1']}],
    sections: [{id: 'sa', title: 'A section', sourceIds: ['ma1']}],
    recap: {goal: 'Goal A', status: 'open', statusText: 'Status A', question: null, shift: null,
      found: [{text: 'Found A1', sourceId: 'ma1'}, {text: 'Found A2', sourceId: 'ma2'}], connections: [], options: ['Option A']},
    options: [{id: 'mac', title: 'MacBook', sourceIds: ['ma1']}],
    nextQuestion: {text: 'Next A', sourceIds: ['ma1']},
  };
  const B = {
    id: 'research-b', kind: 'research-memory', title: 'Research B', searchCount: 0, sourceIds: ['mb1', 'mb2'],
    goal: 'Top goal B', sources: ['mb2'], facts: [{text: 'Fact B', ids: ['mb1']}],
    sections: [{id: 'sb', title: 'B section', sourceIds: ['mb1']}],
    recap: {goal: 'Goal B', status: 'decided', statusText: 'Status B', question: 'Question B', shift: 'Shift B',
      found: [{text: 'Found B', sourceId: 'mb1'}], connections: [], options: ['Option B', 'Option A']},
    options: [{id: 'windows', title: 'Windows', sourceIds: ['mb1']}, {id: 'mac', title: 'Duplicate Mac', sourceIds: ['mb2']}],
    nextQuestion: {text: 'Next B', sourceIds: ['mb1']},
  };
  const projects = [A, B];
  mergeFragmentProjects(projects, known, encode);
  assert.equal(projects.length, 1);
  const merged = projects[0];
  assert.equal(merged.id, 'research-a');
  assert.equal(merged.goal, 'Top goal A');
  assert.deepEqual([...merged.sources].sort(), ['ma1', 'mb2']);
  assert.deepEqual(merged.facts.map(f => f.text), ['Fact A', 'Fact B']);
  assert.deepEqual(merged.sections.map(s => s.id), ['sa', 'sb']);
  assert.deepEqual(merged.nextQuestion, {text: 'Next A', sourceIds: ['ma1']});
  assert.equal(merged.recap.goal, 'Goal A');
  assert.equal(merged.recap.status, 'open');
  assert.equal(merged.recap.statusText, 'Status A');
  assert.equal(merged.recap.question, 'Question B', 'missing question is filled from the absorbed recap');
  assert.equal(merged.recap.shift, 'Shift B', 'missing shift is filled from the absorbed recap');
  assert.deepEqual(merged.recap.found.map(f => f.text), ['Found A1', 'Found A2', 'Found B']);
  assert.deepEqual(merged.recap.options, ['Option A', 'Option B']);
  assert.deepEqual(merged.options.map(o => o.id), ['mac', 'windows']);
});

check('rich-off imports drop queries and failed search rows stay clean', () => {
  const rows = [
    {id: 's0', url: 'https://www.google.com/search?q=secret+medical+query', pageTitle: 'secret medical query', time: clock},
    {id: 's1', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock + M},
    {id: 's2', url: 'https://www.google.com/search?q=private+term', pageTitle: 'Just a moment...', time: clock + 2 * M},
    {id: 's3', url: 'https://sqlite.org/wal.html#private-section', pageTitle: 'SQLite WAL section', time: clock + 3 * M},
  ];
  const basic = readDay([rows[0], rows[1], rows[3]], [], false, false);
  assert.equal(basic.events.length, 1);
  assert.equal(basic.skipped, 2);
  const page = basic.events[0];
  assert.equal(page.pageTitle, 'Alpha guide');
  assert.equal(page.query, undefined);
  assert.equal(page.rich, undefined);
  assert.equal(page.description, undefined);
  assert.equal(readDay([rows[1]], [], true, false).events[0].captureId, 's1');
  assert.equal(readDay([rows[0]], [], false).events[0].query, 'secret medical query', 'default rich read still keeps query terms');

  const rich = readDay([rows[1], rows[2]], [], false, true);
  const blocked = rich.events.find(e => e.failed);
  assert.ok(blocked);
  assert.equal(blocked.reopenUrl, null);
  assert.equal(blocked.query, undefined);
  assert.equal(blocked.url, 'https://www.google.com/search');
  assert.equal(JSON.stringify(blocked).includes('private'), false);
  assert.equal(JSON.stringify(blocked).includes('Just a moment'), false);
  const state = {events: rich.events, groups: [{id: 'g0', title: 'Alpha', ids: ['v0']}],
    notes: [], links: [], hidden: [], expanded: [], positions: {}, name: 'Clean failed row', steps: []};
  const file = mapFile(state);
  assert.equal(JSON.stringify(file).includes('private'), false, 'backup must not carry the failed search query');
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(reread.skipped, 0);
  const restored = restoreMap(file, reread.events);
  assert.equal(restored.events.find(e => e.failed).url, 'https://www.google.com/search');

  const basicBlocked = readDay([rows[2]], [], false, false);
  assert.equal(basicBlocked.events.length, 1);
  assert.equal(basicBlocked.events[0].failed, true);
  assert.equal(basicBlocked.events[0].query, undefined);
  assert.equal(JSON.stringify(basicBlocked.events[0]).includes('private'), false);
  assert.throws(() => readDay([rows[0]], [], false, false), /rich capture/i, 'rich-off empty import explains the setting');
});

check('relatedPages skips failed rows', () => {
  const failed = {id: 'bad', failed: true, reopenUrl: null, url: 'https://sqlite.org/wal.html', title: 'SQLite WAL', time: clock};
  const good = {id: 'good', failed: false, url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html', pageTitle: 'Write-Ahead Logging — SQLite', time: clock + M};
  const ids = relatedPages([failed, good], 'Write-Ahead Logging SQLite', encode);
  assert.equal(ids.includes('bad'), false);
});

check('analysis caps research sections and restores large search maps', () => {
  const rows = [];
  for (let i = 0; i < 101; i++) {
    rows.push({ id: 'q' + i, url: 'https://www.google.com/search?q=' + encodeURIComponent('sqlite locking timeout page ' + i),
      pageTitle: 'sqlite locking timeout page ' + i, time: clock + i * 120000 });
    rows.push({ id: 'p' + i, url: 'https://sqlite.org/page' + i,
      pageTitle: 'SQLite page ' + i + ' locking', time: clock + i * 120000 + 1000 });
  }
  const data = readDay(rows);
  const out = analyzeDay(data.events, encode, false);
  assert.ok(out.groups.length >= 1);
  assert.equal(out.groups[0].sections.length, 100);
  assert.ok(out.groups.every(g => (g.sections?.length ?? 0) <= 100));
  const state = { events: data.events, ...out, notes: [], links: [], hidden: [], expanded: [],
    positions: {}, name: 'Large search map', steps: [], pasted: false };
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  assert.equal(restored.groups.length, out.groups.length);
  assert.equal(restored.groups[0].sections.length, 100);
  const tooMany = structuredClone(file);
  tooMany.groups[0].sections = Array.from({ length: 101 }, (_, i) => ({ id: 's' + i, title: 'Section ' + i, ids: [tooMany.groups[0].ids[0]] }));
  assert.throws(() => restoreMap(tooMany, readDay(JSON.parse(JSON.stringify(tooMany)), []).events), /Thread map/);
});

check('analysis keeps comparison options and group references valid', () => {
  const data = readDay([
    { id: 'k0', url: 'https://www.keychron.com/products/keychron-k2', pageTitle: 'Keychron K2 review', time: clock },
    { id: 'k1', url: 'https://nuphy.com/products/air75-v3', pageTitle: 'NuPhy Air75 review', time: clock + 1000 },
    { id: 'k2', url: 'https://www.lofree.co/products/flow', pageTitle: 'Lofree Flow review', time: clock + 2000 },
    { id: 'k3', url: 'https://example.org/keyboard-guide-quiet', pageTitle: 'Quiet mechanical keyboard guide', time: clock + 3000 },
  ]);
  const out = analyzeDay(data.events, encode, false);
  const group = out.groups.find(g => g.title === 'Keyboard comparison') ?? out.groups.find(g => g.options?.length);
  assert.ok(group?.options?.length, 'comparison options survive analyzeDay');
  assert.deepEqual(group.options.map(o => o.id).sort(), ['flow', 'keychron-k2', 'nuphy-air75-v3']);
  for (const option of group.options) {
    assert.equal(typeof option.title, 'string');
    assert.ok(option.sourceIds.length, 'option keeps its source visit');
    assert.ok(option.sourceIds.every(id => group.ids.includes(id)));
  }
  const state = { events: data.events, ...out, notes: [], links: [], hidden: [], expanded: [],
    positions: {}, name: 'Keyboard', steps: [], pasted: false };
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  const restoredGroup = restored.groups.find(g => g.options?.length);
  assert.ok(restoredGroup, 'comparison options survive backup restore');
  assert.deepEqual(restoredGroup.options.map(o => o.id).sort(), ['flow', 'keychron-k2', 'nuphy-air75-v3']);
  assert.ok(restoredGroup.options.every(o => o.sourceIds.every(id => restoredGroup.ids.includes(id))));
});

check('backup restores connection targets and source references', () => {
  const data = readDay([
    { id: 'a', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock },
    { id: 'b', url: 'https://example.org/beta', pageTitle: 'Beta guide', time: clock + M },
  ]);
  const g0 = { id: 'g0', title: 'First theme', ids: [data.events[0].id] };
  const g1 = { id: 'g1', title: 'Second theme', ids: [data.events[1].id] };
  g0.recap = { connections: [
    { text: 'Other theme', kind: 'shared', other: g1.id, sourceIds: [g0.ids[0]] },
    { text: 'Mostly harmless' },
  ] };
  const state = { events: data.events, groups: [g0, g1], notes: [], links: [], hidden: [], expanded: [],
    positions: {}, steps: [], name: 'Connections', pasted: false };
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  const [rg0, rg1] = restored.groups;
  assert.deepEqual(rg0.recap.connections, [
    { text: 'Other theme', kind: 'shared', other: rg1.id, sourceIds: [rg0.ids[0]] },
    { text: 'Mostly harmless' },
  ]);
  const bad = structuredClone(file);
  bad.groups[0].recap.connections[0].other = 'missing';
  assert.throws(() => restoreMap(bad, readDay(JSON.parse(JSON.stringify(bad)), []).events), /Thread map/);
});

check('restored group titles up to 600 characters restore cleanly', () => {
  const data = readDay([{ id: 'a', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock }]);
  const state = { events: data.events, groups: [{ id: 'g0', title: 'x'.repeat(600), ids: [data.events[0].id] }],
    notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: 'Long title', pasted: false };
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(file, reread.events);
  assert.equal(restored.groups[0].title.length, 600);
  const tooLong = structuredClone(file);
  tooLong.groups[0].title = 'x'.repeat(601);
  assert.throws(() => restoreMap(tooLong, readDay(JSON.parse(JSON.stringify(tooLong)), []).events), /Thread map/);
});

check('all-failed input is rejected with a clear error', () => {
  const data = readDay([
    { id: 'f0', url: 'https://sqlite.org/isolation.html', pageTitle: 'Just a moment...', time: clock },
    { id: 'f1', url: 'https://sqlite.org/wal.html', pageTitle: 'Checking your browser', time: clock + M },
  ]);
  assert.equal(data.events.length, 2);
  assert.ok(data.events.every(e => e.failed));
  assert.throws(() => analyzeDay(data.events, encode, false), /No usable pages/);
});

check('connections keep source pages from the target theme', () => {
  const groups = [{
    id: 'g0', title: 'Source', ids: ['v0'],
    recap: { connections: [{ text: 'Target page answers this', kind: 'answers', _otherProject: 'research-b', _sourceIds: ['v2', 'missing'] }] },
  }];
  remapConnections(groups, new Map([['research-b', 'g1']]), new Set(['v0', 'v2']));
  assert.deepEqual(groups[0].recap.connections, [{ text: 'Target page answers this', kind: 'answers', other: 'g1', sourceIds: ['v2'] }]);
});

check('analyzeDay caps custom theme titles and restores its output', () => {
  const data = readDay([
    { id: 'a', url: 'https://sqlite.org/wal.html', pageTitle: 'SQLite WAL guide', time: clock },
    { id: 'b', url: 'https://sqlite.org/lockingv3.html', pageTitle: 'SQLite locking guide', time: clock + M },
  ]);
  const longTitle = 'X'.repeat(700);
  const customId = 'custom-' + data.events[0].id;
  const out = analyzeDay(data.events, encode, false, { assignments: { [data.events[0].id]: customId }, titles: { [customId]: longTitle, sqlite: longTitle } });
  assert.ok(out.groups.length >= 1);
  assert.ok(out.groups.every(g => g.title.length <= MAP_LIMITS.groupTitle), 'every analyzed theme title fits the restore limit');
  assert.ok(out.groups.some(g => g.title === 'X'.repeat(MAP_LIMITS.groupTitle)), 'long custom title is capped, not dropped');
  const state = { events: data.events, ...out, notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: 'Long theme', pasted: false };
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(restoreMap(file, reread.events).groups.length, out.groups.length);
});

check('restore limits use the shared map text limits', () => {
  const data = readDay([{ id: 'a', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock }]);
  const event = data.events[0];
  const state = {
    events: data.events,
    groups: [{
      id: 'g0', title: 'Limits', ids: [event.id],
      facts: [{ text: 'f'.repeat(MAP_LIMITS.factText), ids: [event.id] }],
      sections: [{ id: 's0', title: 's'.repeat(MAP_LIMITS.sectionTitle), ids: [event.id] }],
      recap: { found: [{ text: 'r'.repeat(MAP_LIMITS.recapText), sourceId: event.id }] },
    }],
    notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: 'Limits', pasted: false,
  };
  const file = mapFile(state);
  const reread = () => readDay(JSON.parse(JSON.stringify(file)), []).events;
  assert.equal(restoreMap(file, reread()).groups[0].facts[0].text.length, MAP_LIMITS.factText);
  for (const mutate of [
    f => { f.groups[0].facts[0].text += 'x'; },
    f => { f.groups[0].sections[0].title += 'x'; },
    f => { f.groups[0].recap.found[0].text += 'x'; },
  ]) {
    const bad = structuredClone(file);
    mutate(bad);
    assert.throws(() => restoreMap(bad, readDay(JSON.parse(JSON.stringify(bad)), []).events), /Thread map/);
  }
});

check('analyzeDay repairs reopenUrl-only rich events and rejects bad shapes', () => {
  const rich = [{ id: 'v0', time: 1, rich: true, reopenUrl: 'https://example.org/a', pageTitle: 'Alpha page' }];
  const out = analyzeDay(rich, encode, false);
  const allIds = out.groups.flatMap(g => g.ids);
  assert.deepEqual(allIds, ['v0']);
  assert.throws(() => analyzeDay([{ id: 'v0', time: 1, url: 'not-a-url', reopenUrl: null }], encode, false), /valid HTTPS page address/);
  assert.throws(() => analyzeDay([{ id: 'v0', time: 1, rich: true, reopenUrl: 'https://example.org/a', url: 'not-a-url' }], encode, false), /valid HTTPS page address/);
  assert.throws(() => analyzeDay([null], encode, false), /valid id, time, and page address/);
  assert.throws(() => analyzeDay([{ id: 'v0', time: 'bad', reopenUrl: 'https://example.org/a' }], encode, false), /valid id, time, and page address/);
});

check('mapFile snapshots are isolated from live map state', () => {
  const data = readDay([{ id: 'a', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock }]);
  const event = data.events[0];
  const state = {
    events: data.events,
    groups: [{ id: 'g0', title: 'Theme', ids: [event.id] }],
    notes: [{ id: 'n0', kind: 'note', title: 'Note' }],
    links: [{ a: 'g0', b: 'n0', user: true, ids: [event.id] }],
    hidden: ['g0:n0'], expanded: ['g0'], positions: { g0: { x: 1, y: 2 } },
    steps: [{ target: 'g0', body: 'Read this', done: false }], name: 'My map', pasted: false,
  };
  const file = mapFile(state);
  file.groups[0].title = 'Changed';
  file.groups[0].ids.push('extra');
  file.notes[0].title = 'Changed note';
  file.links[0].a = 'n0';
  file.hidden.push('n0:g0');
  file.expanded.push('n0');
  file.positions.g0.x = 99;
  file.steps[0].body = 'Changed step';
  file.name = 'Changed map';
  assert.equal(state.groups[0].title, 'Theme');
  assert.deepEqual(state.groups[0].ids, [event.id]);
  assert.equal(state.notes[0].title, 'Note');
  assert.equal(state.links[0].a, 'g0');
  assert.deepEqual(state.hidden, ['g0:n0']);
  assert.deepEqual(state.expanded, ['g0']);
  assert.equal(state.positions.g0.x, 1);
  assert.equal(state.steps[0].body, 'Read this');
  assert.equal(state.name, 'My map');
});

check('linksFromText cleans pasted punctuation and keeps balanced parentheses', () => {
  const now = 1767225600000;
  const pasted = [
    'https://example.org/a)',
    '[Guide](https://example.org/b)',
    '(https://example.org/c)',
    "'https://example.org/d'",
    'https://example.org/e.',
    '<https://example.org/f>',
    '(see https://example.org/g)',
    'see (https://example.org/i)',
    'notes [https://example.org/j]',
    'refs {https://example.org/k}',
    'https://example.org/h;i',
    'How to vote? https://example.org/how-to-vote',
    'https://en.wikipedia.org/wiki/Python_(programming_language)',
    'https://example.org/accounts/1',
  ].join('\n');
  const { events, skipped } = linksFromText(pasted, now);
  assert.equal(skipped, 1, 'private account link stays skipped');
  assert.deepEqual(events.map(e => e.url), [
    'https://example.org/a',
    'https://example.org/b',
    'https://example.org/c',
    'https://example.org/d',
    'https://example.org/e',
    'https://example.org/f',
    'https://example.org/g',
    'https://example.org/i',
    'https://example.org/j',
    'https://example.org/k',
    'https://example.org/h;i',
    'https://example.org/how-to-vote',
    'https://en.wikipedia.org/wiki/Python_(programming_language)',
  ]);
  assert.equal(events[1].title, 'Guide', 'Markdown wrapper is not part of the title');
  assert.equal(events[3].title, 'd', 'quoted link falls back to a clean slug');
  assert.equal(events[5].title, 'f', 'angle-wrapped link falls back to a clean slug');
  assert.equal(events[6].title, 'see', 'decorative leading parenthesis is removed');
  assert.equal(events[7].title, 'see', 'dangling opening parenthesis is removed from prose');
  assert.equal(events[8].title, 'notes', 'dangling opening bracket is removed from prose');
  assert.equal(events[9].title, 'refs', 'dangling opening brace is removed from prose');
  assert.equal(events[10].title, 'h;i', 'semicolon path stays part of the URL and title');
  assert.equal(events[11].title, 'How to vote?', 'normal title punctuation stays');
  for (const event of events) assert.ok(/[\p{L}\p{N}]/u.test(event.title), 'title is not punctuation-only: ' + event.title);
});

check('restoreMap keeps legacy recap.options with shared limits', () => {
  const data = readDay([{ id: 'a', url: 'https://example.org/alpha', pageTitle: 'Alpha guide', time: clock }]);
  const event = data.events[0];
  const state = {
    events: data.events,
    groups: [{ id: 'g0', title: 'Legacy', ids: [event.id], recap: {
      options: ['A'.repeat(MAP_LIMITS.optionTitle), 'Option B'],
      connections: [{ text: 'Other' }],
    } }],
    notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: 'Legacy', pasted: false,
  };
  const file = mapFile(state);
  const reread = f => readDay(JSON.parse(JSON.stringify(f)), []).events;
  const restored = restoreMap(file, reread(file));
  assert.deepEqual(restored.groups[0].recap.options, ['A'.repeat(MAP_LIMITS.optionTitle), 'Option B']);
  assert.equal(restored.groups[0].recap.options[0].length, MAP_LIMITS.optionTitle);
  for (const mutate of [
    f => { f.groups[0].recap.options[0] += 'x'; },
    f => { f.groups[0].recap.options = Array(MAP_LIMITS.options + 1).fill('x'); },
    f => { f.groups[0].recap.options = [1]; },
  ]) {
    const bad = structuredClone(file);
    mutate(bad);
    assert.throws(() => restoreMap(bad, reread(bad)), /Thread map/);
  }
});

check('analyzeDay rejects inputs that cannot save or restore', () => {
  const good = 'https://example.org/a';
  const reject = (event, pattern = /valid HTTPS page address/) =>
    assert.throws(() => analyzeDay([event], encode, false), pattern);
  reject({ id: 'v0', time: 1, url: 'http://example.org/a', reopenUrl: 'http://example.org/a' });
  reject({ id: 'v0', time: 1, url: 'https://user:pass@example.org/a', reopenUrl: 'https://user:pass@example.org/a' });
  reject({ id: 'v0', time: 1, url: 'https://gmail.com/inbox', reopenUrl: 'https://gmail.com/inbox' });
  reject({ id: 'v0', time: 1, url: good, reopenUrl: 'https://example.org/a?utm_source=x' });
  reject({ id: 'v0', time: 1, url: 'not-a-url', reopenUrl: null });
  reject({ id: 'v0', time: null, url: good, reopenUrl: good }, /valid id, time, and page address/);
  reject({ id: 'v0', time: true, url: good, reopenUrl: good }, /valid id, time, and page address/);
  reject({ id: 'v0', time: 0, url: good, reopenUrl: good }, /valid id, time, and page address/);
  reject({ id: 'bad_id', time: 1, url: good, reopenUrl: good }, /valid id, time, and page address/);
  reject({ id: 'x'.repeat(MAP_LIMITS.idLength + 1), time: 1, url: good, reopenUrl: good }, /valid id, time, and page address/);
  reject({ id: 'v0', time: 1, url: good, reopenUrl: good, failed: 'false' }, /valid failed flag/);
  reject({ id: 'v0', time: 1, url: good, reopenUrl: good, query: 42 }, /valid text fields/);
  reject({ id: 'v0', time: 1, failed: true, url: 'not-a-url', reopenUrl: null });
  reject({ id: 'v0', time: 1, failed: true, url: good, reopenUrl: good });
  assert.throws(() => analyzeDay([
    { id: 'v0', time: 1, url: good, reopenUrl: good },
    { id: 'v0', time: 2, url: good, reopenUrl: good },
  ], encode, false), /unique id/);

  const failed = { id: 'v1', time: 2, failed: true, url: 'https://example.org/b', reopenUrl: null };
  const out = analyzeDay([{ id: 'v0', time: 1, url: good, reopenUrl: good }, failed], encode, false);
  assert.deepEqual(out.groups.flatMap(g => g.ids), ['v0']);
  assertOutputLimits(out);
  const state = { events: [{ id: 'v0', time: 1, url: good, reopenUrl: good }, failed], ...out,
    notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: 'Failed row', pasted: false };
  const file = mapFile(state);
  const restored = restoreMap(file, readDay(JSON.parse(JSON.stringify(file)), []).events);
  assert.deepEqual(restored.groups.flatMap(g => g.ids), ['v0']);
});

check('analyzeDay caps all correction metadata and restores long outputs', () => {
  const data = readDay([
    { id: 'r0', url: 'https://www.google.com/search?q=best+laptop', pageTitle: 'best laptop', time: clock },
    { id: 'r1', url: 'https://www.apple.com/macbook', pageTitle: 'MacBook Pro', time: clock + M },
  ]);
  const long = 'Q'.repeat(5000);
  const corrections = [
    { notes: { v1: { next: long, role: 'Chosen', updated: clock + 1 } } },
    { points: { 'research-v0': [{ kind: 'Question', text: long, updated: clock + 1 }] } },
    { points: { 'research-v0': [{ kind: 'Decision', text: long, updated: clock + 1 }] } },
    { titles: { 'research-v0': long, sqlite: long } },
  ];
  for (const correction of corrections) {
    const out = analyzeDay(data.events, encode, false, correction);
    assertOutputLimits(out);
    if (correction.titles) assert.ok(out.groups.some(g => g.title === 'Q'.repeat(MAP_LIMITS.groupTitle)), 'long title is capped');
    const state = { events: data.events, ...out, notes: [], links: [], hidden: [], expanded: [],
      positions: {}, steps: [], name: 'Long corrections', pasted: false };
    const file = mapFile(state);
    const restored = restoreMap(file, readDay(JSON.parse(JSON.stringify(file)), []).events);
    assert.equal(restored.groups.length, out.groups.length);
    for (const group of restored.groups) {
      if (group.nextQuestion) assert.ok(group.nextQuestion.text.length <= MAP_LIMITS.nextQuestion);
      for (const key of ['goal', 'statusText', 'question', 'shift']) {
        if (group.recap?.[key] !== undefined) assert.ok(group.recap[key].length <= MAP_LIMITS.recapText);
      }
    }
  }
  const longText = 'T'.repeat(5000);
  const direct = analyzeDay([{
    id: 'v0', time: clock, url: 'https://www.google.com/search?q=laptop', reopenUrl: 'https://www.google.com/search?q=laptop',
    pageTitle: longText, description: longText, query: longText + ' laptop', headings: [longText], rich: true,
  }], encode, false);
  assertOutputLimits(direct);
  const directState = { events: [{ id: 'v0', time: clock, url: 'https://www.google.com/search?q=laptop',
    reopenUrl: 'https://www.google.com/search?q=laptop', pageTitle: longText, description: longText, query: longText + ' laptop',
    headings: [longText], rich: true }], ...direct, notes: [], links: [], hidden: [], expanded: [], positions: {},
    steps: [], name: 'Long direct', pasted: false };
  const directFile = mapFile(directState);
  restoreMap(directFile, readDay(JSON.parse(JSON.stringify(directFile)), []).events);
});

check('Wikipedia detours stay out of rule-based themes', () => {
  const data = readDay([
    {url: 'https://en.wikipedia.org/wiki/Laptop', pageTitle: 'Laptop — Wikipedia', time: clock},
    {url: 'https://www.apple.com/macbook', pageTitle: 'MacBook Pro', time: clock + M},
    {url: 'https://www.dell.com/xps', pageTitle: 'Dell XPS', time: clock + 2 * M},
  ]);
  const out = analyzeDay(data.events, encode);
  const wiki = data.events.find(e => /wikipedia/i.test(e.url));
  assert.ok(out.groups.some(g => g.id === 'loose' && g.ids.includes(wiki.id)));
  const comparison = out.groups.find(g => g.kind === 'comparison');
  assert.ok(comparison);
  assert.equal(comparison.ids.includes(wiki.id), false);
});

check('pages visited shortly before a search join its research group', () => {
  const laptop = readDay([
    {url: 'https://www.apple.com/macbook', pageTitle: 'MacBook Pro', time: clock},
    {url: 'https://www.google.com/search?q=best+laptop', pageTitle: 'best laptop', time: clock + M},
    {url: 'https://www.dell.com/xps', pageTitle: 'Dell XPS', time: clock + 2 * M},
  ]);
  const laptopOut = analyzeDay(laptop.events, encode);
  const laptopGroup = laptopOut.groups.find(g => g.id !== 'loose');
  assert.deepEqual(laptopGroup?.ids, ['v0', 'v1', 'v2']);
  assert.equal(laptopOut.groups.some(g => g.id === 'loose'), false);
  const frameworks = readDay([
    {url: 'https://fastapi.tiangolo.com/', pageTitle: 'FastAPI', time: clock},
    {url: 'https://flask.palletsprojects.com/', pageTitle: 'Flask', time: clock + 30000},
    {url: 'https://www.google.com/search?q=fastapi+vs+flask', pageTitle: 'fastapi vs flask', time: clock + M},
    {url: 'https://fastapi.tiangolo.com/tutorial/', pageTitle: 'FastAPI Tutorial', time: clock + 2 * M},
  ]);
  const frameworkOut = analyzeDay(frameworks.events, encode);
  assert.equal(frameworkOut.groups.length, 1);
  assert.deepEqual(frameworkOut.groups[0].ids, ['v0', 'v1', 'v2', 'v3']);
});

check('manual custom assignments stay collections for rich and basic visits', () => {
  const corrections = {assignments: {v0: 'custom-books', v1: 'custom-books'}, titles: {'custom-books': 'My books'}};
  const rich = analyzeDay(readDay([
    {url: 'https://example.org/a', pageTitle: 'Alpha', time: clock},
    {url: 'https://example.org/b', pageTitle: 'Beta', time: clock + M},
  ]).events, encode, false, corrections);
  const richGroup = rich.groups.find(g => g.title === 'My books');
  assert.equal(richGroup?.kind, 'collection');
  assert.match(richGroup.reason, /grouped these visits/i);
  assert.deepEqual(richGroup.ids, ['v0', 'v1']);
  const basic = analyzeDay([
    {id: 'v0', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a', pageTitle: 'Alpha'},
    {id: 'v1', time: clock + M, url: 'https://example.org/b', reopenUrl: 'https://example.org/b', pageTitle: 'Beta'},
  ], encode, false, corrections);
  const basicGroup = basic.groups.find(g => g.title === 'My books');
  assert.equal(basicGroup?.kind, 'collection');
  assert.deepEqual(basicGroup.ids, ['v0', 'v1']);
});

check('malformed corrections and partial helper inputs fail safely', () => {
  const data = readDay([{url: 'https://example.org/a', pageTitle: 'Alpha', time: clock}]);
  for (const bad of [
    {notes: null}, {titles: null}, {points: null}, {branches: null}, {ignoreIds: null},
    {visitOnly: {}}, {assignments: []}, {notes: {v0: 'bad'}}, {points: {research: [null]}},
  ]) {
    assert.throws(() => analyzeDay(data.events, encode, false, bad), /Saved corrections are not valid/);
  }
  assert.equal(analyzeDay(data.events, encode, false, null).groups.length >= 1, true);
  assert.deepEqual(relatedPages([], undefined, encode), []);
  assert.doesNotThrow(() => insights([{id: 'x', time: clock}], [{id: 'g0', ids: ['x']}], []));
});

check('relatedPages accepts URL-only events', () => {
  const urlOnly = [
    {id: 'a', time: clock, url: 'https://fastapi.tiangolo.com/', pageTitle: 'FastAPI'},
    {id: 'b', time: clock + M, url: 'https://flask.palletsprojects.com/', pageTitle: 'Flask'},
  ];
  assert.deepEqual(relatedPages(urlOnly, 'FastAPI', encode), ['a']);
});

check('analyzeDay rejects the reserved loose event id', () => {
  assert.throws(() => analyzeDay([{
    id: 'loose', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a', pageTitle: 'Alpha',
  }], encode), /reserved/);
});

check('readDay ignores malformed non-string titles and falls back to URL titles', () => {
  const data = readDay([
    {url: 'https://en.wikipedia.org/wiki/Alpha', pageTitle: {secret: 1}, time: clock},
    {url: 'https://en.wikipedia.org/wiki/Beta', title: 42, time: clock + M},
  ]);
  assert.equal(data.events.length, 2);
  assert.equal(data.events[0].pageTitle, 'Alpha');
  assert.equal(data.events[1].pageTitle, 'Beta');
});

check('linksFromText captures every URL on a shared line', () => {
  const multi = linksFromText('https://example.org/a https://example.org/b', clock);
  assert.deepEqual(multi.events.map(e => e.url).sort(), ['https://example.org/a', 'https://example.org/b']);
  assert.equal(multi.skipped, 0);
  const mixed = linksFromText('https://example.org/a https://gmail.com/inbox', clock);
  assert.deepEqual(mixed.events.map(e => e.url), ['https://example.org/a']);
  assert.equal(mixed.skipped, 1);
  const insecure = linksFromText('https://example.org/a http://example.org/plain https://example.org/b', clock);
  assert.deepEqual(insecure.events.map(e => e.url).sort(), ['https://example.org/a', 'https://example.org/b']);
  assert.equal(insecure.skipped, 1);
});

check('readDay preserves long titles through backup restore', () => {
  const title = 'Alpha ' + Array.from({length: 40}, (_, i) => 'term' + String(i).padStart(2, '0')).join(' ');
  assert.ok(title.length > 180 && title.length <= 600);
  const data = readDay([{url: 'https://example.org/long-title', pageTitle: title, time: clock}]);
  assert.equal(data.events[0].pageTitle, title);
  const out = analyzeDay(data.events, encode, false);
  const file = mapFile({...out, events: data.events, name: 'Long title', notes: [], positions: {}, hidden: [], expanded: [], links: []});
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(JSON.parse(JSON.stringify(file)), reread.events);
  assert.equal(restored.events[0].pageTitle, title);
});

check('benchmark scorer does not reuse used events for duplicate-title rows', () => {
  const onlyA = [{id: 'v0', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a', pageTitle: 'Same'}];
  const scored = scoreScenario({rows: [
    {title: 'Same', url: 'https://example.org/a', expectedGroup: 'one', timeOffset: 0},
    {title: 'Same', url: 'https://example.org/b', expectedGroup: 'one', timeOffset: 60000},
  ]}, onlyA, [{id: 'g0', title: 'Theme', ids: ['v0']}]);
  assert.equal(scored.tp, 1);
  assert.equal(scored.missing, 1);
  assert.equal(scored.pass, false);
});

check('benchmark scorer matches canonical URLs and duplicate titles', () => {
  const sc = {rows: [
    {title: 'Alpha old', url: 'https://example.org', expectedGroup: 'one', timeOffset: 0},
    {title: 'Same', url: 'https://example.org/b', expectedGroup: 'one', timeOffset: 60000},
    {title: 'Same', url: 'https://example.org/c', expectedGroup: 'one', timeOffset: 120000},
  ]};
  const events = [
    {id: 'v0', time: clock, url: 'https://example.org/', reopenUrl: 'https://example.org/', pageTitle: 'Alpha'},
    {id: 'v1', time: clock + M, url: 'https://example.org/b', reopenUrl: 'https://example.org/b', pageTitle: 'Same'},
    {id: 'v2', time: clock + 2 * M, url: 'https://example.org/c', reopenUrl: 'https://example.org/c', pageTitle: 'Same'},
  ];
  const scored = scoreScenario(sc, events, [{id: 'g0', title: 'Theme', ids: ['v0', 'v1', 'v2']}]);
  assert.equal(scored.missing, 0);
  assert.equal(scored.looseRelevant, 0);
  assert.equal(scored.contaminated, 0);
  assert.equal(scored.falseMerge, 0);
  assert.equal(scored.tp, 3);
});

check('reopenUrl-only maps merge and label without url fields', () => {
  const raw = {
    events: [
      {id: 'v0', time: clock, reopenUrl: 'https://example.org/a', pageTitle: 'Alpha'},
      {id: 'v1', time: clock + M, reopenUrl: 'https://example.org/b', pageTitle: 'Beta'},
    ],
    groups: [{id: 'g0', title: 'Alpha', ids: ['v0']}, {id: 'g1', title: 'Beta', ids: ['v1']}],
    notes: [], links: [], hidden: [], expanded: [], positions: {}, name: 'Reopen only', steps: [],
  };
  const normalized = normalizeStoredMap(raw);
  const normalizedById = new Map(normalized.events.map(e => [e.id, e]));
  assert.doesNotThrow(() => mergeReview(normalized.groups[0], normalized.groups[1], normalizedById, encode));
  const rawById = new Map(raw.events.map(e => [e.id, e]));
  const review = mergeReview(raw.groups[0], raw.groups[1], rawById, encode);
  assert.ok(review.title);
  assert.doesNotThrow(() => readableAddress({reopenUrl: 'https://docs.python.org/3/', url: undefined, title: 'Docs'}));
  assert.equal(readableAddress({url: 'https://fastapi.tiangolo.com/', title: 'FastAPI'}), 'FastAPI');
});

check('untitled URL-only events stay usable in contextualize and pasted lists', () => {
  const search = {
    id: 'v0', time: clock, url: 'https://www.google.com/search?q=best+laptop',
    reopenUrl: 'https://www.google.com/search?q=best+laptop', pageTitle: 'best laptop', query: 'best laptop', rich: true,
  };
  const untitled = {id: 'u0', time: clock + M, url: 'https://example.org/a', reopenUrl: 'https://example.org/a'};
  const out = analyzeDay([search, untitled], encode, false);
  assert.ok(out.groups.some(g => g.ids.includes('u0')));
  const pasted = analyzeDay([
    {id: 'u0', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a'},
    {id: 'u1', time: clock + M, url: 'https://example.org/b', reopenUrl: 'https://example.org/b'},
  ], encode, true);
  assert.ok(pasted.groups.some(g => g.ids.includes('u0') && g.ids.includes('u1')));
  assert.doesNotThrow(() => threadText(undefined));
});

check('analyzeDay grouping is independent of input order', () => {
  const events = [
    {id: 'v0', time: clock, url: 'https://www.google.com/search?q=best+laptop',
      reopenUrl: 'https://www.google.com/search?q=best+laptop', pageTitle: 'best laptop', query: 'best laptop', rich: true},
    {id: 'v1', time: clock + M, url: 'https://www.apple.com/macbook',
      reopenUrl: 'https://www.apple.com/macbook', pageTitle: 'MacBook Pro', rich: true},
    {id: 'v2', time: clock + 2 * M, url: 'https://www.dell.com/xps',
      reopenUrl: 'https://www.dell.com/xps', pageTitle: 'Dell XPS', rich: true},
  ];
  const signature = out => out.groups.map(g => ({title: g.title, kind: g.kind, ids: [...g.ids].sort()}))
    .sort((a, b) => a.title.localeCompare(b.title));
  assert.deepEqual(signature(analyzeDay(events, encode, false)), signature(analyzeDay([...events].reverse(), encode, false)));
  const tied = [
    {id: 'b', time: clock, url: 'https://example.org/b', reopenUrl: 'https://example.org/b', pageTitle: 'Alpha Beta'},
    {id: 'a', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a', pageTitle: 'Alpha Beta'},
  ];
  assert.deepEqual(signature(analyzeDay(tied, encode, false)), signature(analyzeDay([...tied].reverse(), encode, false)));
});

check('pasted reading-list groups use unique IDs and restore cleanly', () => {
  const events = [
    {id: 'g0', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a', pageTitle: 'web performance server'},
    {id: 'g1', time: clock + M, url: 'https://example.org/b', reopenUrl: 'https://example.org/b', pageTitle: 'web error container apache settings'},
    {id: 'g2', time: clock + 2 * M, url: 'https://example.org/c', reopenUrl: 'https://example.org/c', pageTitle: 'Unrelated Cooking Recipe'},
    {id: 'g3', time: clock + 3 * M, url: 'https://example.org/d', reopenUrl: 'https://example.org/d', pageTitle: 'Unrelated Cooking Guide'},
  ];
  const out = analyzeDay(events, encode, true);
  assert.ok(out.groups.length >= 2);
  const allIds = [...out.groups.map(g => g.id), ...events.map(e => e.id)];
  assert.equal(new Set(allIds).size, allIds.length, 'group and event IDs must not collide');
  const state = {events, ...out, notes: [], links: [], hidden: [], expanded: [], positions: {}, name: 'Pasted collision', steps: [], pasted: true};
  assert.equal(validSavedMap(state), true);
  const normalized = normalizeStoredMap(state);
  assert.equal(normalized.groups.length, out.groups.length);
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(JSON.parse(JSON.stringify(file)), reread.events);
  assert.equal(restored.groups.length, out.groups.length);
});

check('manual research projects keep separate boundaries and titles', () => {
  const events = [
    {id: 'v0', time: clock, url: 'https://fastapi.tiangolo.com/deployment/concepts/', reopenUrl: 'https://fastapi.tiangolo.com/deployment/concepts/', pageTitle: 'FastAPI Deployment Concepts', description: 'Deploy FastAPI applications', rich: true},
    {id: 'v1', time: clock + M, url: 'https://fastapi.tiangolo.com/deployment/docker/', reopenUrl: 'https://fastapi.tiangolo.com/deployment/docker/', pageTitle: 'FastAPI Docker Deployment', description: 'Deploy FastAPI with Docker', rich: true},
    {id: 'v2', time: clock + 2 * M, url: 'https://fastapi.tiangolo.com/deployment/server-config/', reopenUrl: 'https://fastapi.tiangolo.com/deployment/server-config/', pageTitle: 'FastAPI Server Configuration', description: 'Configure a FastAPI server', rich: true},
    {id: 'v3', time: clock + 3 * M, url: 'https://fastapi.tiangolo.com/deployment/https/', reopenUrl: 'https://fastapi.tiangolo.com/deployment/https/', pageTitle: 'FastAPI HTTPS Deployment', description: 'Deploy FastAPI over HTTPS', rich: true},
  ];
  const out = analyzeDay(events, encode, false, {
    assignments: {v0: 'research-foo', v1: 'research-foo', v2: 'research-bar', v3: 'research-bar'},
    titles: {'research-foo': 'My Foo Project', 'research-bar': 'My Bar Project'},
  });
  assert.equal(out.groups.length, 2);
  const foo = out.groups.find(g => g.title === 'My Foo Project');
  const bar = out.groups.find(g => g.title === 'My Bar Project');
  assert.ok(foo, 'first manual research title stays');
  assert.ok(bar, 'second manual research title stays');
  assert.deepEqual([...foo.ids].sort(), ['v0', 'v1']);
  assert.deepEqual([...bar.ids].sort(), ['v2', 'v3']);
});

check('array assignment corrections behave identically in any order', () => {
  const events = [
    {id: 'v0', time: clock, url: 'https://www.google.com/search?q=best+laptop', reopenUrl: 'https://www.google.com/search?q=best+laptop', pageTitle: 'best laptop', query: 'best laptop', rich: true},
    {id: 'v1', time: clock + M, url: 'https://www.apple.com/macbook', reopenUrl: 'https://www.apple.com/macbook', pageTitle: 'MacBook Pro', rich: true},
    {id: 'v2', time: clock + 2 * M, url: 'https://www.dell.com/xps', reopenUrl: 'https://www.dell.com/xps', pageTitle: 'Dell XPS', rich: true},
  ];
  const signature = out => out.groups.map(g => ({title: g.title, kind: g.kind, ids: [...g.ids].sort()}))
    .sort((a, b) => a.title.localeCompare(b.title));
  const analyze = assignments => analyzeDay(events, encode, false, {assignments, titles: {'custom-x': 'Custom', 'research-foo': 'Foo', 'research-bar': 'Bar'}});
  assert.deepEqual(
    signature(analyze({v0: ['custom-x', 'research-v0']})),
    signature(analyze({v0: ['research-v0', 'custom-x']})),
  );
  assert.deepEqual(
    signature(analyze({v0: ['research-bar', 'research-foo']})),
    signature(analyze({v0: ['research-foo', 'research-bar']})),
  );
});

check('pasted reading lists do not require an encoder', () => {
  const events = [
    {id: 'a', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a', pageTitle: 'Alpha Beta'},
    {id: 'b', time: clock + M, url: 'https://example.org/b', reopenUrl: 'https://example.org/b', pageTitle: 'Gamma Delta'},
  ];
  for (const enc of [undefined, null]) {
    const out = analyzeDay(events, enc, true);
    assert.ok(out.groups.some(g => g.ids.includes('a') && g.ids.includes('b')));
  }
});

check('readDay drops malformed descriptions and heading entries', () => {
  const data = readDay([
    {url: 'https://example.org/a', pageTitle: 'Alpha', description: {secret: 1}, headings: [5, {x: 1}], time: clock},
    {url: 'https://example.org/b', pageTitle: 'Beta', description: 'Useful description', headings: ['Good heading', {bad: 1}, 5, '  '], time: clock + M},
    {url: 'https://example.org/c', pageTitle: 'Gamma', description: 42, headings: [5, {x: 1}], time: clock + 2 * M},
  ]);
  assert.equal('description' in data.events[0], false);
  assert.equal(data.events[0].headings, undefined);
  assert.equal(data.events[1].description, 'Useful description');
  assert.deepEqual(data.events[1].headings, ['Good heading']);
  assert.equal('description' in data.events[2], false);
  assert.equal(data.events[2].headings, undefined);
});

const scenarioEvents = name => {
  const scenario = scenarios.find(item => item.name === name);
  const rows = scenario.rows.map((row, i) => ({ id: 'r' + i, url: row.url, pageTitle: row.title, description: row.description || '', time: clock + (row.timeOffset ?? i * M) }));
  return readDay(rows).events;
};

check('explicit topic rules keep SQLite pages together and attach the matching keyboard query', () => {
  const sqlite = analyzeDay(scenarioEvents('sqlite-debugging'), encode, false);
  const sqliteThemes = sqlite.groups.filter(group => group.id !== 'loose');
  assert.equal(sqliteThemes.length, 1);
  assert.equal(sqliteThemes[0].kind, 'debugging');
  assert.match(sqliteThemes[0].title, /SQLite/i);
  assert.deepEqual(sqliteThemes[0].ids, ['v0', 'v1', 'v2', 'v3']);
  assert.equal(sqlite.groups.some(group => group.kind === 'research-memory'), false);
  assert.deepEqual(sqlite.groups.find(group => group.id === 'loose').ids, ['v4']);

  const keyboard = analyzeDay(scenarioEvents('quiet-keyboard'), encode, false);
  const keyboardThemes = keyboard.groups.filter(group => group.id !== 'loose');
  assert.equal(keyboardThemes.length, 1);
  assert.equal(keyboardThemes[0].kind, 'comparison');
  assert.match(keyboardThemes[0].title, /Keyboard/i);
  assert.deepEqual(keyboardThemes[0].ids, ['v0', 'v1', 'v2', 'v3', 'v4']);
  assert.equal(keyboard.groups.some(group => group.kind === 'research-memory'), false);
  assert.deepEqual(keyboard.groups.find(group => group.id === 'loose').ids, ['v5']);
});

check('cross-institution transfer pages become one topic and keep the Wikipedia detour loose', () => {
  const out = analyzeDay(scenarioEvents('community-college-transfer'), encode, false);
  const themes = out.groups.filter(group => group.id !== 'loose');
  assert.equal(themes.length, 1);
  assert.equal(themes[0].kind, 'topic');
  assert.match(themes[0].title, /transfer/i);
  assert.deepEqual(themes[0].ids, ['v0', 'v1', 'v2', 'v3', 'v4', 'v5']);
  assert.deepEqual(out.groups.find(group => group.id === 'loose').ids, ['v6']);
});

check('restoreMap drops failed references, keeps usable ones, and clamps expanded to one branch', () => {
  const data = readDay([
    { id: 'r0', url: 'https://sqlite.org/wal.html', pageTitle: 'SQLite WAL', time: clock },
    { id: 'r1', url: 'https://sqlite.org/isolation.html', pageTitle: 'Isolation', time: clock + M },
    { id: 'r2', url: 'https://sqlite.org/busy.html', pageTitle: 'Just a moment...', time: clock + 2 * M },
  ]);
  assert.equal(data.events[2].failed, true);
  const state = {
    events: data.events,
    groups: [{
      id: 'g0', title: 'SQLite', ids: ['v0', 'v1'],
      sources: ['v0', 'v2'],
      facts: [{ text: 'fact', ids: ['v0', 'v2'], sourceIds: ['v0', 'v2'] }],
      sections: [{ id: 's', title: 'Section', ids: ['v0', 'v2'] }],
      options: [{ id: 'o', title: 'Option', sourceIds: ['v0', 'v2'] }],
      nextQuestion: { text: 'Next?', ids: ['v0', 'v2'], sourceIds: ['v0', 'v2'] },
      recap: {
        found: [{ text: 'failed finding', sourceId: 'v2' }, { text: 'usable finding', sourceId: 'v0' }],
        connections: [{ text: 'connection', sourceIds: ['v0', 'v2'] }],
      },
    }],
    notes: [{ id: 'n0', kind: 'note', title: 'Note' }],
    links: [
      { a: 'g0', b: 'v2', user: true, reason: 'failed link', ids: ['v0', 'v2'] },
      { a: 'g0', b: 'n0', user: true, reason: 'kept link', ids: ['v0', 'v2'] },
    ],
    hidden: ['v0:v2', 'g0:v0'],
    positions: { g0: { x: 1, y: 2 }, v2: { x: 3, y: 4 } },
    steps: [{ target: 'v2', body: 'failed step', done: false }, { target: 'g0', body: 'kept step', done: false }],
    expanded: ['g0', 'n0'],
    name: 'Failed refs', pasted: false, sources: [['cap-1', 'https://sqlite.org/wal.html']], demo: true,
  };
  const file = mapFile(state);
  assert.deepEqual(file.sources, [['cap-1', 'https://sqlite.org/wal.html']]);
  assert.equal(file.demo, true);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  const restored = restoreMap(JSON.parse(JSON.stringify(file)), reread.events);
  assert.deepEqual(restored.sources, [['cap-1', 'https://sqlite.org/wal.html']]);
  assert.equal(restored.demo, true);
  const [rg] = restored.groups;
  assert.deepEqual(rg.ids, ['v0', 'v1']);
  assert.deepEqual(rg.sources, ['v0']);
  assert.deepEqual(rg.facts, [{ text: 'fact', ids: ['v0'], sourceIds: ['v0'] }]);
  assert.deepEqual(rg.sections, [{ id: 's', title: 'Section', ids: ['v0'] }]);
  assert.deepEqual(rg.options, [{ id: 'o', title: 'Option', sourceIds: ['v0'] }]);
  assert.deepEqual(rg.nextQuestion, { text: 'Next?', ids: ['v0'], sourceIds: ['v0'] });
  assert.deepEqual(rg.recap.found, [{ text: 'usable finding', sourceId: 'v0' }]);
  assert.deepEqual(rg.recap.connections, [{ text: 'connection', sourceIds: ['v0'] }]);
  assert.equal(restored.links.length, 1);
  assert.equal(restored.links[0].reason, 'kept link');
  assert.deepEqual(restored.links[0].ids, ['v0']);
  assert.deepEqual(restored.steps, [{ target: 'g0', body: 'kept step', done: false }]);
  assert.deepEqual(restored.hidden, ['g0:v0']);
  assert.deepEqual(Object.keys(restored.positions), ['g0']);
  assert.deepEqual(restored.expanded, ['g0']);
  assert.equal(restored.notes[0].id, 'n0');
});

check('restoreMap validates backup sources, demo, and note id loose', () => {
  const data = readDay([{ id: 'r0', url: 'https://sqlite.org/wal.html', pageTitle: 'SQLite WAL', time: clock }]);
  const state = { events: data.events, groups: [{ id: 'g0', title: 'SQLite', ids: ['v0'] }], notes: [{ id: 'n0', kind: 'note', title: 'Note' }],
    links: [], hidden: [], positions: {}, steps: [], expanded: [], name: 'Sources', pasted: false };
  const file = mapFile(state);
  const reread = f => readDay(JSON.parse(JSON.stringify(f)), []).events;
  for (const mutate of [
    f => { f.sources = [['cap-1', 'http://sqlite.org/wal.html']]; },
    f => { f.sources = [['x'.repeat(101), 'https://sqlite.org/wal.html']]; },
    f => { f.sources = [['cap-1', 'https://sqlite.org/wal.html'], ['cap-2', 'https://sqlite.org/wal.html']]; },
    f => { f.demo = 'yes'; },
    f => { f.notes = [{ id: 'loose', kind: 'note', title: 'Bad note' }]; },
  ]) {
    const bad = structuredClone(file);
    mutate(bad);
    assert.throws(() => restoreMap(bad, reread(bad)), /Thread map/);
  }
});

check('insights open questions do not depend on event order', () => {
  const events = [
    { id: 'q', time: clock, url: 'https://www.google.com/search?q=best+laptop+for+robotics', reopenUrl: 'https://www.google.com/search?q=best+laptop+for+robotics', pageTitle: 'best laptop for robotics', query: 'best laptop for robotics' },
    { id: 'a', time: clock + M, url: 'https://example.org/laptop-a', reopenUrl: 'https://example.org/laptop-a', pageTitle: 'Laptop A' },
    { id: 'b', time: clock + 2 * M, url: 'https://example.org/laptop-b', reopenUrl: 'https://example.org/laptop-b', pageTitle: 'Laptop B' },
  ];
  const groups = [{ id: 'g0', title: 'Laptop', ids: ['q', 'a', 'b'] }];
  const sorted = insights(events, groups, []);
  const reversed = insights([...events].reverse(), groups, []);
  assert.deepEqual(reversed, sorted);
  assert.deepEqual(sorted.open, []);
  assert.equal(sorted.nextActions.some(action => /still open/.test(action.text)), false);
});

check('readDay rejects boolean, string, array, and object visit times', () => {
  const data = readDay([
    { id: 'ok', url: 'https://sqlite.org/wal.html', pageTitle: 'SQLite WAL', time: clock },
    { id: 'bool', url: 'https://sqlite.org/wal.html', pageTitle: 'Boolean time', time: true },
    { id: 'string', url: 'https://sqlite.org/wal.html', pageTitle: 'String time', time: String(clock) },
    { id: 'array', url: 'https://sqlite.org/wal.html', pageTitle: 'Array time', time: [clock] },
    { id: 'object', url: 'https://sqlite.org/wal.html', pageTitle: 'Object time', time: { value: clock } },
    { id: 'usec-bool', url: 'https://sqlite.org/wal.html', pageTitle: 'Boolean usec', time_usec: true },
    { id: 'visit-string', url: 'https://sqlite.org/wal.html', pageTitle: 'String visit', visitTime: String(clock) },
    { id: 'usec-number', url: 'https://sqlite.org/isolation.html', pageTitle: 'Isolation', time_usec: (clock + M) * 1000 },
  ]);
  assert.equal(data.events.length, 2);
  assert.equal(data.skipped, 6);
  assert.deepEqual(data.events.map(event => event.time), [clock, clock + M]);
});

check('round 8 capture policy blocks hidden private routes without overblocking public domains', () => {
  const blockedPaths = [
    'https://example.com/login2', 'https://example.com/signin2', 'https://example.com/account2',
    'https://example.com/accountSettings', 'https://example.com/myAccount', 'https://example.com/userProfile',
    'https://example.com/billingDetails', 'https://example.com/paymentMethods', 'https://example.com/orderHistory',
    'https://example.com/chat123', 'https://example.com/conversation2', 'https://example.com/messages2',
    'https://example.com/ACCOUNTLOGIN', 'https://example.com/USERLOGIN', 'https://example.com/CUSTOMERPORTAL',
    'https://example.com/AccountLogin', 'https://example.com/BillingPortal', 'https://example.com/HRPortal',
  ];
  const blockedHosts = [
    'https://my-account.example.com/', 'https://my-profile.example.com/', 'https://account-login.example.com/',
    'https://user-login.example.com/', 'https://customer-portal.example.com/', 'https://employee-portal.example.com/',
    'https://billing-portal.example.com/', 'https://hr-portal.example.com/', 'https://payroll-portal.example.com/',
    'https://orders-portal.example.com/', 'https://account2.example.com/', 'https://portal2.example.com/',
    'https://dashboard.example.com/', 'https://dash.example.com/', 'https://console.example.com/',
    'https://my.aetna.com/', 'https://my.anthem.com/', 'https://my.kaiserpermanente.org/', 'https://my.humana.com/',
  ];
  const blockedActivity = [
    'https://www.youtube.com/feed/history', 'https://www.youtube.com/feed/subscriptions', 'https://www.youtube.com/feed/library',
    'https://www.netflix.com/viewingactivity', 'https://www.netflix.com/YourAccount', 'https://www.amazon.com/gp/history',
    'https://open.spotify.com/collection/tracks', 'https://www.airbnb.com/trips', 'https://www.airbnb.com/wishlists',
    'https://www.booking.com/mybookings.html', 'https://www.etsy.com/your/favorites', 'https://www.figma.com/files',
    'https://www.canva.com/folder/abc', 'https://dashboard.stripe.com/', 'https://dash.cloudflare.com/',
    'https://dashboard.render.com/', 'https://console.cloudflare.com/', 'https://app.supabase.com/',
    'https://my.cigna.com/', 'https://my.uhc.com/', 'https://ACCOUNTLOGIN.example.com/',
  ];
  for (const url of [...blockedPaths, ...blockedHosts, ...blockedActivity]) {
    assert.equal(sanitizeProjectUrl(url), null, url + ' basic');
    assert.equal(researchAddress(url), null, url + ' rich');
  }
  // Public country and language domains are not private host labels.
  for (const url of ['https://www.example.hr/', 'https://vlada.gov.hr/', 'https://example.hr/blog/guide',
    'https://hr.wikipedia.org/wiki/Hrvatska', 'https://example.chat/guide', 'https://example.health/guide']) {
    assert.equal(sanitizeProjectUrl(url)?.reopenUrl, url, url);
    assert.equal(researchAddress(url)?.reopenUrl, url, url);
  }
  assert.equal(sanitizeProjectUrl('https://hr.example.com/'), null, 'internal hr label stays blocked');
  assert.equal(sanitizeProjectUrl('https://chat.example.com/'), null, 'internal chat label stays blocked');
  assert.equal(sanitizeProjectUrl('https://example.bank/'), null, 'restricted bank TLD stays blocked');
  assert.equal(sanitizeProjectUrl('https://example.insurance/'), null, 'restricted insurance TLD stays blocked');
  assert.equal(isGoogleSearchHost('google.hr'), true);
  assert.equal(researchAddress('https://www.google.hr/search?q=test')?.query, 'test');
  // Public articles, docs, and booking pages keep working.
  for (const url of ['https://www.youtube.com/@veritasium', 'https://booking.com/tokyo',
    'https://www.ancestry.com/search/collections/1880usfedcen/', 'https://www.loc.gov/collections/chronicling-america/',
    'https://aws.amazon.com/ec2/pricing/', 'https://example.org/blog/console', 'https://en.wikipedia.org/wiki/Bank',
    'https://docs.example.org/payments/guide', 'https://example.org/articles/how-to-manage-accounts',
    'https://example.org/history/how-to-research-family-history']) {
    assert.equal(sanitizeProjectUrl(url)?.reopenUrl, url, url);
  }
  // Underscore hostnames are rejected by capture and exclusion normalization alike.
  assert.equal(sanitizeProjectUrl('https://foo_bar.example.com/page'), null);
  assert.equal(normalizeHost('foo_bar.example.com'), '');
  assert.equal(withheldRule('https://my-account.example.com/'), 'account');
});

check('readDay rounds timestamps, falls back from bad time_usec, and honors usable failed flags', () => {
  const data = readDay([
    { url: 'https://example.org/a', pageTitle: 'Alpha guide', time: clock + 0.4 },
    { url: 'https://example.org/b', pageTitle: 'Beta guide', time: 1000.4 },
    { url: 'https://example.org/c', pageTitle: 'Gamma guide', time_usec: 400, time: clock + 1111 },
    { url: 'https://example.org/d', pageTitle: 'Delta guide', time_usec: '1700000000000000', time: clock + 2222 },
    { url: 'https://example.org/e', pageTitle: 'Epsilon guide', time_usec: true, visitTime: clock + 3333 },
    { url: 'https://example.org/f', pageTitle: 'Zeta guide', time: 0.4 },
  ]);
  assert.equal(data.skipped, 1);
  assert.deepEqual(data.events.map(e => e.time), [1000, clock, clock + 1111, clock + 2222, clock + 3333]);
  assert.ok(data.events.every(e => Number.isInteger(e.time) && e.time > 0));

  const usable = readDay([
    { id: 'u0', url: 'https://example.org/a', pageTitle: 'Access denied', failed: false, time: clock },
    { id: 'u1', url: 'https://example.org/b', pageTitle: 'Page not found', failed: false, time: clock + M },
  ]);
  assert.equal(usable.events.length, 2);
  assert.equal(usable.events.some(e => e.failed), false, 'explicit failed:false rows stay usable');
  const fromTitle = readDay([{ url: 'https://example.org/c', pageTitle: 'Access denied', time: clock }]);
  assert.equal(fromTitle.events[0].failed, true, 'history rows without a failed flag still detect interstitials');
  const state = { events: usable.events, groups: [{ id: 'g0', title: 'Usable', ids: ['v0', 'v1'] }],
    notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], name: 'Usable rows', pasted: false };
  const file = mapFile(state);
  const reread = readDay(JSON.parse(JSON.stringify(file)), []);
  assert.equal(reread.events.some(e => e.failed), false);
  const restored = restoreMap(file, reread.events);
  assert.deepEqual(restored.events.map(e => e.pageTitle), ['Access denied', 'Page not found']);
});

check('analyzeDay keeps research comparison recap options', () => {
  const data = readDay([
    { url: 'https://www.google.com/search?q=asana+vs+trello', pageTitle: 'asana vs trello', time: clock },
    { url: 'https://asana.com/pricing', pageTitle: 'Asana pricing plans', time: clock + M },
    { url: 'https://trello.com/pricing', pageTitle: 'Trello pricing plans', time: clock + 2 * M },
  ]);
  const out = analyzeDay(data.events, encode, false);
  const group = out.groups.find(g => g.kind === 'research-memory');
  assert.ok(group, 'comparison creates a research-memory group');
  assert.deepEqual([...group.recap.options].sort(), ['Asana', 'Trello']);
  assertOutputLimits(out);
});

check('crafted __proto__ corrections cannot alter visit grouping', () => {
  const data = readDay([
    { id: 'a', url: 'https://sqlite.org/wal.html', pageTitle: 'SQLite WAL mode', time: clock },
    { id: 'b', url: 'https://sqlite.org/lockingv3.html', pageTitle: 'SQLite transactions and locking', time: clock + M },
  ]);
  const base = analyzeDay(data.events, encode, false);
  const craft = JSON.parse('{"notes":{"__proto__":{"v0":{"role":"Blocked"},"v1":{"role":"Blocked"}}},"assignments":{"__proto__":["custom-x"]},"titles":{"__proto__":"Hacked"},"points":{"__proto__":[{"kind":"Blocked","text":"bad"}]}}');
  const out = analyzeDay(data.events, encode, false, craft);
  const sig = value => value.groups.map(g => ({ title: g.title, ids: [...g.ids] }));
  assert.deepEqual(sig(out), sig(base));
  assert.equal(out.groups.some(g => g.title === 'Hacked'), false);
});

check('analyzeDay bounds and cleans optional event metadata', () => {
  const huge = 'Z'.repeat(5000);
  const events = [
    { id: 'v0', time: clock, url: 'https://example.org/a', reopenUrl: 'https://example.org/a',
      pageTitle: huge, description: huge, query: huge, headings: Array.from({ length: 100 }, () => huge),
      activeMs: -5, switches: 1.5, titleOverride: 5, exactKind: 5, captureId: {}, rich: 'yes' },
    { id: 'v1', time: clock + M, url: 'https://example.org/b', reopenUrl: 'https://example.org/b',
      pageTitle: 'Beta guide', activeMs: 999999999999, switches: 999999 },
  ];
  const out = analyzeDay(events, encode, false);
  assertOutputLimits(out);
  assert.ok(out.groups.flatMap(g => g.ids).includes('v0'));
  assert.equal(events[0].activeMs, -5, 'caller events are not mutated');
  assert.throws(() => analyzeDay([{ id: 'x', time: clock, url: 'https://example.org/a',
    reopenUrl: 'https://example.org/a', description: 42 }], encode, false), /valid text fields/);
  assert.throws(() => analyzeDay([{ id: 'x', time: clock, url: 'https://example.org/a',
    reopenUrl: 'https://example.org/a', headings: ['ok', 4] }], encode, false), /valid text fields/);
});

check('fragment merges keep only valid non-self connection targets', () => {
  const known = new Map();
  const add = (id, title, time, url) => known.set(id, { id, url, reopenUrl: url, pageTitle: title, time });
  add('a1', 'SQLite WAL mode', clock, 'https://sqlite.org/wal.html');
  add('a2', 'SQLite WAL file format', clock + 1000, 'https://sqlite.org/walformat.html');
  const project = {
    id: 'topic-a', kind: 'topic', title: 'SQLite WAL', sourceIds: ['a1', 'a2'], sections: [], options: [],
    recap: { connections: [{ text: 'Missing target', other: 'missing' }, { text: 'Self target', other: 'topic-a' }], found: [] },
  };
  const projects = [project];
  mergeFragmentProjects(projects, known, encode);
  assert.deepEqual(project.recap.connections.map(c => c.text), ['Missing target', 'Self target']);
  assert.ok(project.recap.connections.every(c => c.other === undefined));
});

console.log('core regressions passed:', passed);
