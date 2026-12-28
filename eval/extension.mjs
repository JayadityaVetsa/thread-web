#!/usr/bin/env node
// Extension capture state checks. Runs in Node with no browser.
import {
  normalizeSettings, captureVisit, addVisit, updateTitle, filterExcluded,
  snapshotEvents, handleMessage, addExcludedHost, removeExcludedHost, KEYS,
} from '../apps/extension/store.mjs';
import { sanitizeProjectUrl, researchAddress, isInterstitial, retain, DEFAULT_DAYS } from '../apps/extension/projects-capture.mjs';

let failed = 0;
function check(name, condition, detail = '') {
  if (!condition) { failed++; console.error('FAIL', name, detail); }
}

// Existing privacy rules still hold.
check('private login blocked', sanitizeProjectUrl('https://example.com/account/login') === null);
check('bank host blocked', sanitizeProjectUrl('https://chase.com/personal/checking') === null);
check('interstitial title detected', isInterstitial('Just a moment...'));
check('unknown query redacted', sanitizeProjectUrl('https://example.com/page?session=abc').reopenUrl === null);
check('google query withheld in basic mode', sanitizeProjectUrl('https://www.google.com/search?q=sqlite+locks').reopenUrl === null);
const rich = researchAddress('https://www.google.com/search?q=sqlite+locks');
check('google query kept in rich mode', rich.query === 'sqlite locks' && rich.reopenUrl?.includes('q=sqlite+locks'));

// Capture respects pause, protocol, exclusions and privacy.
const base = normalizeSettings({});
check('paused skips capture', captureVisit({ url: 'https://sqlite.org/wal.html', title: 'WAL' }, { ...base, paused: true }).skip === 'paused');
check('http skipped', captureVisit({ url: 'http://sqlite.org/wal.html', title: 'WAL' }, base).skip === 'protocol');
check('private skipped', captureVisit({ url: 'https://mail.google.com/mail/u/0', title: 'Inbox' }, { ...base, richCapture: true }).event === undefined);
check('excluded host skipped', captureVisit({ url: 'https://docs.python.org/3/library/', title: 'Python docs' }, { ...base, excludedHosts: ['python.org'] }).skip === 'filtered');
const basic = captureVisit({ url: 'https://www.google.com/search?q=sqlite+locks', title: 'sqlite locks' }, base);
check('basic google search redacted', !basic.event && basic.skip === 'redacted');
const search = captureVisit({ url: 'https://www.google.com/search?q=sqlite+locks', title: 'sqlite locks' }, { ...base, richCapture: true }, { time: 1000, tabId: 1 });
check('rich search event stored', search.event?.query === 'sqlite locks' && search.event?.pageTitle === 'sqlite locks');
const page = captureVisit({ url: 'https://sqlite.org/wal.html', title: 'Write-Ahead Logging — SQLite' }, base, { time: 2000, tabId: 1, sameTabParentId: search.event?.id });
check('page event sanitized', page.event?.reopenUrl === 'https://sqlite.org/wal.html' && page.event?.pageTitle.includes('SQLite') && page.event?.sameTabParentId === search.event?.id);
const interstitial = captureVisit({ url: 'https://sqlite.org/isolation.html', title: 'Just a moment...' }, base, { time: 3000 });
check('interstitial not captured', interstitial.skip === 'interstitial');

// Duplicate fold, retention, late titles.
let events = addVisit([], page.event, base, 2000);
events = addVisit(events, { ...page.event, time: 50000 }, base, 50000);
check('instant duplicate folded', events.length === 1);
events = addVisit(events, { ...page.event, time: 600000 }, base, 600000);
check('later revisit kept', events.length === 2);
events = addVisit(events, search.event, base, 600000);
check('search added to trail', events.length === 3);
const titled = updateTitle(events, search.event.id, 'Google');
check('search title stays the query', titled.find(e => e.id === search.event.id)?.pageTitle === 'sqlite locks');
const slugEvent = { ...page.event, pageTitle: 'wal' };
const renamed = updateTitle([slugEvent], slugEvent.id, 'Write-Ahead Logging — SQLite');
check('slug title replaced by tab title', renamed[0].pageTitle === 'Write-Ahead Logging — SQLite');
const removed = updateTitle([slugEvent], slugEvent.id, 'Attention Required! | Cloudflare');
check('late interstitial removal', removed.length === 0);

const old = Date.now() - 40 * 86400000;
const oldEvent = { ...page.event, id: 'old', time: old };
const kept = snapshotEvents([oldEvent, { ...page.event, id: 'new', time: Date.now() }], { ...base, days: 14 }, Date.now());
check('retention prunes old visits', kept.length === 1 && kept[0].id === 'new');

// Excluded host removes saved visits.
const excludedState = filterExcluded([page.event, { ...page.event, id: 'x', reopenUrl: 'https://neon.com/docs', url: 'https://neon.com/docs' }], { ...base, excludedHosts: ['neon.com'] });
check('exclusion filters saved visits', excludedState.length === 1 && excludedState[0].id === page.event.id);
const hosts = addExcludedHost(base, 'https://www.Example.com/foo');
check('host normalization', hosts.excludedHosts[0] === 'www.example.com');
check('host removal', removeExcludedHost(hosts, 'www.example.com').excludedHosts.length === 0);

// Message contract used by day.mjs.
const state = { events, settings: { ...base, richCapture: true }, map: null };
const status = handleMessage({ type: 'projects:status' }, state, 700000);
check('status ok', status.ok && status.value.excludedHosts.length === 0 && status.value.count === events.length);
const snapshot = handleMessage({ type: 'projects:snapshot' }, state, 700000);
check('snapshot events have reopenUrl', snapshot.ok && snapshot.value.events.every(e => typeof e.reopenUrl === 'string'));
const firstSave = handleMessage({ type: 'day:save', map: { events: [], groups: [], steps: [{ body: 'Read WAL docs', done: false }] }, expected: null }, state);
check('first map save accepted', firstSave.ok);
const stale = handleMessage({ type: 'day:save', map: { events: [], groups: [] }, expected: 'wrong' }, { ...state, map: { ...firstSave.value, revision: 'r2' } });
check('stale map save rejected', stale.ok === false);
const clear = handleMessage({ type: 'projects:clear' }, state);
check('clear removes events', clear.ok && clear.effects.events.length === 0);
const setPaused = handleMessage({ type: 'projects:settings:set', settings: { paused: true } }, state);
check('settings set returns effects', setPaused.ok && setPaused.value.paused === true && Array.isArray(setPaused.effects.events));
const save2 = handleMessage({ type: 'day:save', map: { events: [], groups: [] }, expected: null }, state);
const ok2 = handleMessage({ type: 'day:save', map: { events: [], groups: [], revision: 'r1' }, expected: null }, state);
check('revision stored', ok2.ok && ok2.value.revision === 'r1' && save2.ok);
const stale2 = handleMessage({ type: 'day:save', map: { events: [], groups: [], revision: 'r2' }, expected: null }, { ...state, map: ok2.value });
check('second save needs current revision', stale2.ok === false);
check('retention days', DEFAULT_DAYS === 90 && retain([], Date.now(), 90).length === 0);

if (failed) { console.error('extension checks failed:', failed); process.exit(1); }
console.log('extension checks passed');
