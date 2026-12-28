#!/usr/bin/env node
// Extension capture state checks. Runs in Node with no browser.
import {
  normalizeSettings, captureVisit, addVisit, addVisitResult, mapKeptIds, redactRichEvents,
  updateTitle, filterExcluded, snapshotEvents, pruneEvents, handleMessage, addExcludedHost,
  removeExcludedHost, eventsEqual, KEYS, DEFAULT_SETTINGS,
} from '../apps/extension/store.mjs';
import {
  sanitizeProjectUrl, researchAddress, isInterstitial, retain, DEFAULT_DAYS,
  normalizeHost, forgetResearch, excluded, isGoogleSearchHost,
} from '../apps/extension/projects-capture.mjs';
import { readFileSync } from 'node:fs';

let failed = 0;
function check(name, condition, detail = '') {
  if (!condition) { failed++; console.error('FAIL', name, detail); }
}

// Static privacy defaults: search terms are opt-in and the worker never writes
// an uncleaned late title.
const welcomeHtmlText = readFileSync(new URL('../apps/extension/welcome.html', import.meta.url), 'utf8');
const welcomeScriptText = readFileSync(new URL('../apps/extension/welcome.js', import.meta.url), 'utf8');
const backgroundText = readFileSync(new URL('../apps/extension/background.js', import.meta.url), 'utf8');
const projectsHtmlText = readFileSync(new URL('../apps/web/projects.html', import.meta.url), 'utf8');
const popupScriptText = readFileSync(new URL('../apps/extension/popup.js', import.meta.url), 'utf8');
const projectsScriptText = readFileSync(new URL('../apps/web/projects.mjs', import.meta.url), 'utf8');
const popupHtmlText = readFileSync(new URL('../apps/extension/popup.html', import.meta.url), 'utf8');
check('onboarding actions wait for settings load', /<button id="start"[^>]*disabled/.test(welcomeHtmlText) && /<button id="sample"[^>]*disabled/.test(welcomeHtmlText) && /id="retry"/.test(welcomeHtmlText) && welcomeScriptText.includes('settingsReady'));
check('onboarding copy describes permission cleanup truthfully', !/gives the permission back straight away/i.test(welcomeHtmlText) && /tries to remove/i.test(welcomeHtmlText));
check('privacy copy separates captures from saved maps', projectsHtmlText.includes('Saved maps and backups stay unchanged') && projectsHtmlText.includes('AI assistants') && projectsHtmlText.includes('historyAccess'));
check('worker serializes startup work and keeps the alarm', backgroundText.includes('async function ensureAlarm') && backgroundText.includes('chrome.alarms.get') && backgroundText.includes('eventsEqual(pruned, state.events)') && !backgroundText.includes('async function badgesRefresh'));
check('worker records and clears capture errors', backgroundText.includes('async function noteCaptureError') && backgroundText.includes('clearCaptureError') && backgroundText.includes('KEYS.error'));
check('worker keeps capture errors in session and clears them on success', backgroundText.includes('readCaptureError') && backgroundText.includes('chrome.storage.session') && backgroundText.includes("projects:error:clear") && backgroundText.includes("message?.type === 'projects:settings:set'"));
check('worker keeps capture errors until maintenance writes', backgroundText.includes('let wrote = false') && backgroundText.includes('if (state.error && wrote) await clearCaptureError()'));
check('worker creates the cleanup alarm with a callback-compatible call', backgroundText.includes('chrome.alarms.create(ALARM, { periodInMinutes: 360 }, done)'));
check('worker keeps opener across an initial non-http tab update', backgroundText.includes("!/^https?:\\/\\//i.test(String(url ?? ''))"));
check('projects page includes capture warning, clear control, and history cleanup', projectsHtmlText.includes('id="captureWarning"') && projectsHtmlText.includes('id="clearCaptureError"') && projectsHtmlText.includes('removeHistoryAccess'));
check('popup exposes a dismiss control for capture errors', popupHtmlText.includes('id="noticeText"') && popupHtmlText.includes('id="clearError"'));
check('popup and projects guard stale loads and replace stale tab hashes', popupScriptText.includes('renderSeq') && projectsScriptText.includes('loadSeq') && popupScriptText.includes('if (existing.url !== target) patch.url = target') && projectsScriptText.includes('if (existing.url !== target) patch.url = target'));
check('projects copy names search terms, sections, and variants', projectsHtmlText.includes('search terms, sections, and variants') && projectsScriptText.includes('search terms, sections, and variants'));
check('onboarding search terms checkbox is unchecked by default', /id="rich"/.test(welcomeHtmlText) && !/<input[^>]*id="rich"[^>]*checked/.test(welcomeHtmlText));
check('onboarding mirrors stored rich setting', welcomeScriptText.includes("$('#rich').checked = settings.richCapture"));
check('worker has no raw late-title fallback', !/slice\(0,\s*180\)/.test(backgroundText) && !/String\(title\)\.trim\(\)/.test(backgroundText));

// Existing privacy rules still hold.
check('private login blocked', sanitizeProjectUrl('https://example.com/account/login') === null);
check('bank host blocked', sanitizeProjectUrl('https://chase.com/personal/checking') === null);
check('interstitial title detected', isInterstitial('Just a moment...'));
check('unknown query redacted', sanitizeProjectUrl('https://example.com/page?session=abc').reopenUrl === null);
check('google query withheld in basic mode', sanitizeProjectUrl('https://www.google.com/search?q=sqlite+locks').reopenUrl === null);
const rich = researchAddress('https://www.google.com/search?q=sqlite+locks');
check('google query kept in rich mode', rich.query === 'sqlite locks' && rich.reopenUrl?.includes('q=sqlite+locks'));

// Rich Google capture works for country domains and never for look-alike hosts.
for (const host of ['www.google.com.br', 'google.de', 'google.co.jp', 'www.google.com.au', 'google.fr']) {
  const info = researchAddress(`https://${host}/search?q=sqlite+locks`);
  check('rich google domain ' + host, info.query === 'sqlite locks' && info.reopenUrl === `https://${host}/search?q=sqlite+locks`);
}
const lookalike = researchAddress('https://google.evil.example/search?q=sqlite+locks');
check('google lookalike gets no query', !lookalike.query && lookalike.reopenUrl === null && lookalike.redactionReason);
for (const host of ['google.xx', 'google.ss', 'google.com.evil', 'notgoogle.com']) {
  const info = researchAddress(`https://${host}/search?q=secret+term`);
  check('google lookalike host rejected ' + host, !info?.query && !info?.reopenUrl);
}
check('google search host allowlist is shared', isGoogleSearchHost('www.google.co.uk') && isGoogleSearchHost('google.com.br') && !isGoogleSearchHost('google.xx'));

// AI assistant pages are private in both basic and rich capture.
for (const url of [
  'https://notebooklm.google.com/notebook/12345678-1234-1234-1234-123456789abc',
  'https://aistudio.google.com/app/prompts/new', 'https://poe.com/', 'https://character.ai/',
  'https://you.com/', 'https://pi.ai/', 'https://www.deepseek.com/', 'https://chat.qwen.ai/',
  'https://www.meta.ai/', 'https://chat.mistral.ai/', 'https://huggingchat.com/',
  'https://www.phind.com/', 'https://blackbox.ai/', 'https://example.com/chat/notes',
]) {
  check('ai host rejected in basic mode ' + url, sanitizeProjectUrl(url) === null);
  check('ai host rejected in rich mode ' + url, researchAddress(url) === null);
}
check('public forum thread still allowed', sanitizeProjectUrl('https://forums.example.com/threads/topic.123')?.reopenUrl === 'https://forums.example.com/threads/topic.123');
for (const url of [
  'https://meta.stackexchange.com/questions/123/how-to-do-x',
  'https://pi.math.cornell.edu/~alpha',
  'https://community.example.org/threads/alpha.123',
  'https://example.org/forums/threads/topic.123',
  'https://example.org/community/threads/topic.123',
]) {
  check('public page not mistaken for AI chat ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
}
for (const url of [
  'https://platform.openai.com/docs/api-reference/messages',
  'https://docs.example.org/assistant/guide',
  'https://example.org/chat-docs/guide',
]) {
  check('public docs path allowed ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
}
check('chat page path still blocked', sanitizeProjectUrl('https://example.com/chat/notes') === null);

// Sensitive account, health, banking, console, and webmail pages are blocked.
for (const url of [
  'https://www.mycreditunion.org/accounts/summary', 'https://www.geico.com/claims/status',
  'https://www.cityhospital.org/patients/123', 'https://www.mybank.com/accounts/123',
  'https://www.example.org/authentication/step1', 'https://example.org/profiles/alice',
  'https://example.org/payments/card', 'https://example.org/prescriptions/123',
  'https://example.org/invoices/2026', 'https://example.org/banking/transfer',
  'https://example.org/appointments/123', 'https://example.org/statements/2026',
  'https://example.org/receipts/42', 'https://example.org/claim-status',
  'https://example.org/claim/123', 'https://example.org/notifications',
  'https://console.aws.amazon.com/ec2/home', 'https://console.cloud.google.com/compute/instances',
  'https://cloud.digitalocean.com/droplets', 'https://app.netlify.com/teams/x/overview',
  'https://gmail.com/', 'https://www.gmail.com/', 'https://hotmail.com/', 'https://aol.com/',
  'https://www.cityhospital.org/portal/123', 'https://www.example.org/portal/123',
  'https://www.mybank.com/transfer', 'https://www.cvs.com/refill/123',
]) {
  check('sensitive page blocked in basic mode ' + url, sanitizeProjectUrl(url) === null);
  check('sensitive page blocked in rich mode ' + url, researchAddress(url) === null);
}
for (const url of ['https://gmail.com/', 'https://hotmail.com/', 'https://aol.com/']) {
  check('webmail skipped by basic capture ' + url, captureVisit({ url, title: 'Inbox' }, normalizeSettings({})).event === undefined);
  check('webmail skipped by rich capture ' + url, captureVisit({ url, title: 'Inbox' }, { ...normalizeSettings({}), richCapture: true }).event === undefined);
}
check('public article with account words still allowed', sanitizeProjectUrl('https://example.org/articles/how-to-manage-accounts')?.reopenUrl === 'https://example.org/articles/how-to-manage-accounts');
check('public health article still allowed', sanitizeProjectUrl('https://example.org/health/how-to-lower-blood-pressure')?.reopenUrl === 'https://example.org/health/how-to-lower-blood-pressure');

// Rich mode only keeps strict docs sections and product variants.
const safeSection = researchAddress('https://sqlite.org/wal.html#section', []);
check('rich docs section kept', safeSection?.exactKind === 'Section' && safeSection?.reopenUrl === 'https://sqlite.org/wal.html#section');
const safeVariant = researchAddress('https://nuphy.com/products/air75-v3?variant=123', []);
check('rich product variant kept', safeVariant?.exactKind === 'Variant' && safeVariant?.reopenUrl === 'https://nuphy.com/products/air75-v3?variant=123');
for (const url of [
  'https://example.com/article#alice-smith', 'https://example.com/article#invoice-2026',
  'https://example.com/article#meeting-notes', 'https://example.com/article#session-12345',
  'https://sqlite.org/wal.html?variant=12', 'https://example.com/page?variant=12',
]) {
  check('unsafe rich fragment or variant rejected ' + url, !researchAddress(url, [])?.reopenUrl);
}

// Capture respects pause, protocol, exclusions and privacy.
const base = normalizeSettings({});
check('rich capture default off', DEFAULT_SETTINGS.richCapture === false && base.richCapture === false);
check('paused skips capture', captureVisit({ url: 'https://sqlite.org/wal.html', title: 'WAL' }, { ...base, paused: true }).skip === 'paused');
check('http skipped', captureVisit({ url: 'http://sqlite.org/wal.html', title: 'WAL' }, base).skip === 'protocol');
check('private skipped', captureVisit({ url: 'https://mail.google.com/mail/u/0', title: 'Inbox' }, { ...base, richCapture: true }).event === undefined);
check('excluded host skipped', captureVisit({ url: 'https://docs.python.org/3/library/', title: 'Python docs' }, { ...base, excludedHosts: ['python.org'] }).skip === 'filtered');
check('legacy www exclusion blocks apex', captureVisit({ url: 'https://example.com/docs/page', title: 'Docs page' }, { ...base, excludedHosts: ['www.example.com'] }).skip === 'filtered');
check('apex exclusion blocks www', captureVisit({ url: 'https://www.example.com/docs/page', title: 'Docs page' }, { ...base, excludedHosts: ['example.com'] }).skip === 'filtered');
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
const meaningfulTitle = { ...page.event, pageTitle: 'Loading…' };
const replacedTitle = updateTitle([meaningfulTitle], meaningfulTitle.id, 'Write-Ahead Logging — SQLite');
check('late title replaces a provisional title', replacedTitle[0].pageTitle === 'Write-Ahead Logging — SQLite');
const firstTitle = { ...page.event, pageTitle: 'Initial title' };
const newerTitle = updateTitle([firstTitle], firstTitle.id, 'Better tab title');
check('late title replaces an earlier safe title', newerTitle[0].pageTitle === 'Better tab title');
const removed = updateTitle([slugEvent], slugEvent.id, 'Attention Required! | Cloudflare');
check('late interstitial removal', removed.length === 0);
const unsafeTitle = updateTitle([slugEvent], slugEvent.id, 'Contact user@example.com — verification code 1234567890123456');
check('unsafe late title rejected', unsafeTitle[0].pageTitle === 'wal');
const passwordTitle = updateTitle([slugEvent], slugEvent.id, 'https://example.org/reset password reset');
check('url-like late title rejected', passwordTitle[0].pageTitle === 'wal');

// Folded duplicate must report the stored event id, not the dropped id.
const firstAdd = addVisitResult([], page.event, base, 2000);
const duplicateAdd = addVisitResult(firstAdd.events, { ...page.event, id: 'dup-second', time: 22000 }, base, 22000);
check('folded duplicate returns stored id', duplicateAdd.folded && duplicateAdd.eventId === page.event.id && duplicateAdd.events.length === 1);
const foldNow = 10 * 86400000;
const expiredBeforeFold = { ...page.event, id: 'expired-before-fold', time: foldNow - 2 * 86400000, reopenUrl: 'https://sqlite.org/old.html', url: 'https://sqlite.org/old.html' };
const freshForFold = { ...page.event, id: 'fresh-before-fold', time: foldNow - 30000, reopenUrl: 'https://sqlite.org/fold.html', url: 'https://sqlite.org/fold.html' };
const foldedCleanup = addVisitResult([expiredBeforeFold, freshForFold], { ...freshForFold, id: 'dup-for-fold', time: foldNow }, { ...base, days: 1 }, foldNow);
check('folded duplicate still expires old visits', foldedCleanup.folded && foldedCleanup.events.length === 1 && foldedCleanup.events[0].id === 'fresh-before-fold');

const old = Date.now() - 40 * 86400000;
const oldEvent = { ...page.event, id: 'old', time: old };
const kept = snapshotEvents([oldEvent, { ...page.event, id: 'new', time: Date.now() }], { ...base, days: 14 }, Date.now());
check('retention prunes old visits', kept.length === 1 && kept[0].id === 'new');

// Excluded host removes saved visits.
const excludedState = filterExcluded([page.event, { ...page.event, id: 'x', reopenUrl: 'https://neon.com/docs', url: 'https://neon.com/docs' }], { ...base, excludedHosts: ['neon.com'] });
check('exclusion filters saved visits', excludedState.length === 1 && excludedState[0].id === page.event.id);
const hosts = addExcludedHost(base, 'https://www.Example.com/foo');
check('host normalization strips www and path', hosts.excludedHosts.length === 1 && hosts.excludedHosts[0] === 'example.com');
check('path entry normalized', addExcludedHost(base, 'example.org/docs/page?x=1').excludedHosts[0] === 'example.org');
check('www subdomain entry normalized', addExcludedHost(base, 'https://mail.example.org/inbox').excludedHosts[0] === 'mail.example.org');
check('invalid single label rejected', addExcludedHost(base, 'com').excludedHosts.length === 0);
check('email is not a host entry', normalizeHost('user@example.com') === '');
check('bad scheme rejected', normalizeHost('ftp://example.com') === '');
check('host removal', removeExcludedHost(hosts, 'https://www.example.com/x').excludedHosts.length === 0);
check('excluded() normalizes saved hosts', excluded('https://example.com/x', ['www.example.com']) && excluded('https://www.example.com/x', ['example.com']));

// Turning off rich capture removes stored search terms and rich details.
const richVariant = captureVisit({ url: 'https://nuphy.com/products/air75-v3?variant=123', title: 'WAL variant' }, { ...base, richCapture: true }, { time: 4000 });
check('rich variant stored while enabled', richVariant.event?.exactKind === 'Variant' && richVariant.event?.reopenUrl === 'https://nuphy.com/products/air75-v3?variant=123');
const cleanRichVariant = pruneEvents([richVariant.event], { ...base, richCapture: false }, 700000);
check('content-only cleanup changes events without changing length', cleanRichVariant.length === 1 && cleanRichVariant[0].reopenUrl === 'https://nuphy.com/products/air75-v3' && !eventsEqual([richVariant.event], cleanRichVariant) && eventsEqual(cleanRichVariant, pruneEvents(cleanRichVariant, { ...base, richCapture: false }, 700000)));
const richEvents = [search.event, richVariant.event, page.event].filter(Boolean);
const richOffState = { events: richEvents, settings: { ...base, richCapture: true }, map: null };
const switchedOff = handleMessage({ type: 'projects:settings:set', settings: { richCapture: false } }, richOffState, 700000);
const offEvents = switchedOff.effects?.events ?? [];
check('rich off removes stored searches', switchedOff.ok && offEvents.length === 2 && !offEvents.some(e => e.id === search.event.id) && offEvents.some(e => e.id === page.event.id));
check('rich off removes queries and variants', offEvents.every(e => !e.query && !e.rich && !e.reopenUrl.includes('q=') && !e.reopenUrl.includes('variant=')) && offEvents.some(e => e.reopenUrl === 'https://sqlite.org/wal.html') && offEvents.some(e => e.reopenUrl === 'https://nuphy.com/products/air75-v3'));
const snapOff = snapshotEvents(richEvents, { ...base, richCapture: false }, 700000);
check('snapshot hides rich data when off', snapOff.length === 2 && snapOff.every(e => !e.query && !e.reopenUrl.includes('variant=')) && snapOff.some(e => e.reopenUrl === 'https://sqlite.org/wal.html'));
const prunedOff = pruneEvents(richEvents, { ...base, richCapture: false }, 700000);
check('prune removes rich data when off', prunedOff.every(e => !e.query && !e.reopenUrl.includes('q=')));
check('redactRichEvents is pure and safe', redactRichEvents(richEvents).length === 2 && redactRichEvents(null).length === 0);
check('forgetResearch drops search and strips variant', forgetResearch(search.event) === null && forgetResearch(richVariant.event)?.reopenUrl === 'https://nuphy.com/products/air75-v3');
const richYouTube = captureVisit({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Video title' }, { ...base, richCapture: true }, { time: 4100 }).event;
const safeYouTube = redactRichEvents([richYouTube])[0];
check('rich-off keeps safe YouTube video identity', safeYouTube?.reopenUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' && !safeYouTube.rich && !safeYouTube.query && safeYouTube.pageTitle === 'Video title');
const richItem = captureVisit({ url: 'https://news.ycombinator.com/item?id=12345', title: 'HN item' }, { ...base, richCapture: true }, { time: 4200 }).event;
check('rich-off keeps safe HN item identity', redactRichEvents([richItem])[0]?.reopenUrl === 'https://news.ycombinator.com/item?id=12345');
const richPage = captureVisit({ url: 'https://example.org/list?page=2', title: 'List page 2' }, { ...base, richCapture: true }, { time: 4300 }).event;
check('rich-off keeps safe page parameter', redactRichEvents([richPage])[0]?.reopenUrl === 'https://example.org/list?page=2');
const richSection = captureVisit({ url: 'https://sqlite.org/wal.html#section', title: 'WAL section' }, { ...base, richCapture: true }, { time: 4400 }).event;
const strippedSection = redactRichEvents([richSection])[0];
check('rich-off strips section to base page', strippedSection?.reopenUrl === 'https://sqlite.org/wal.html' && !strippedSection.exactKind);
check('forgetResearch keeps safe public parameters', forgetResearch(richYouTube)?.reopenUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' && forgetResearch(richPage)?.reopenUrl === 'https://example.org/list?page=2');
const failedRich = { id: 'failed-rich', time: 4500, url: 'https://www.youtube.com/watch', reopenUrl: null, failed: true, rich: true, query: 'private query', pageTitle: 'private query', title: 'watch' };
const safeFailed = redactRichEvents([failedRich])[0];
check('rich-off preserves failed-row semantics safely', safeFailed?.failed === true && safeFailed.reopenUrl === null && safeFailed.url === 'https://www.youtube.com/watch' && !safeFailed.query && !JSON.stringify(safeFailed).includes('private query'));
check('forgetResearch preserves safe failed row', forgetResearch(failedRich)?.failed === true && forgetResearch(failedRich).reopenUrl === null && !forgetResearch(failedRich).query);

// Kept pages survive retention and appear in status/snapshot while the user's map names them.
const oldNamed = { ...page.event, id: 'cap-named', captureId: 'cap-named', titleOverride: 'My page', time: old, reopenUrl: 'https://sqlite.org/named.html', url: 'https://sqlite.org/named.html' };
const oldGroup = { ...page.event, id: 'cap-group', captureId: 'cap-group', time: old, reopenUrl: 'https://sqlite.org/group.html', url: 'https://sqlite.org/group.html' };
const oldPlain = { ...page.event, id: 'cap-plain', captureId: 'cap-plain', time: old, reopenUrl: 'https://sqlite.org/plain.html', url: 'https://sqlite.org/plain.html' };
const savedMap = {
  events: [
    { id: 'v0', captureId: 'cap-named', titleOverride: 'Renamed' },
    { id: 'v1', captureId: 'cap-group' },
    { id: 'v2', captureId: 'cap-plain' },
  ],
  groups: [{ id: 'g0', title: 'Trip', ids: ['v1'], goal: 'Plan a trip' }],
  steps: [],
};
const mapKeep = mapKeptIds(savedMap);
check('map kept ids include named and goal pages', mapKeep.has('cap-named') && mapKeep.has('cap-group') && !mapKeep.has('cap-plain'));
const stepKeep = mapKeptIds({ events: [{ id: 'v0', captureId: 'cap-step' }], steps: [{ target: 'v0', body: 'Read it' }] });
check('step target page is kept', stepKeep.has('cap-step'));
const noteKeep = mapKeptIds({ events: [{ id: 'v0', captureId: 'cap-noted' }], notes: [{ id: 'n1', title: 'Remember this' }], links: [{ a: 'v0', b: 'n1', user: true }] });
check('page linked to a note is kept', noteKeep.has('cap-noted'));
const keptOld = pruneEvents([oldNamed, oldGroup, oldPlain], { ...base, days: 14 }, Date.now(), mapKeep);
check('kept old visits survive retention', keptOld.length === 2 && keptOld.some(e => e.id === 'cap-named') && keptOld.some(e => e.id === 'cap-group'));
const independentOld = pruneEvents([oldNamed, oldGroup, oldPlain], { ...base, days: 14 }, Date.now());
check('untouched old visits still expire', independentOld.length === 0);
const freshEvent = { ...page.event, id: 'cap-fresh', captureId: 'cap-fresh', time: Date.now(), reopenUrl: 'https://sqlite.org/fresh.html', url: 'https://sqlite.org/fresh.html' };
const addedKept = addVisitResult([oldNamed, oldPlain], freshEvent, { ...base, days: 14 }, Date.now(), new Set(['cap-named']));
check('addVisit keeps protected old visits', addedKept.eventId === 'cap-fresh' && addedKept.events.some(e => e.id === 'cap-named') && addedKept.events.some(e => e.id === 'cap-fresh') && !addedKept.events.some(e => e.id === 'cap-plain'));
const keptStatus = handleMessage({ type: 'projects:status' }, { events: [oldNamed, oldGroup, oldPlain], settings: { ...base, days: 14 }, map: savedMap });
check('status includes kept old pages', keptStatus.ok && keptStatus.value.count === 2);

// Message contract used by day.mjs.
const state = { events, settings: { ...base, richCapture: true }, map: null };
const status = handleMessage({ type: 'projects:status' }, state, 700000);
check('status ok', status.ok && status.value.excludedHosts.length === 0 && status.value.count === events.length && status.value.captureError === null);
const warnedStatus = handleMessage({ type: 'projects:status' }, { events: [], settings: base, map: null, error: { time: 12345 } });
check('status surfaces capture write error safely', warnedStatus.ok && warnedStatus.value.captureError?.time === 12345 && /could not save/i.test(warnedStatus.value.captureError?.message || ''));
const snapshot = handleMessage({ type: 'projects:snapshot' }, state, 700000);
check('snapshot events have reopenUrl', snapshot.ok && snapshot.value.events.every(e => typeof e.reopenUrl === 'string'));
const validSaveMap = (extra = {}) => ({
  events: [{ id: 'v0', time: 700000, reopenUrl: 'https://sqlite.org/wal.html', url: 'https://sqlite.org/wal.html', title: 'WAL', pageTitle: 'WAL' }],
  groups: [{ id: 'g0', title: 'SQLite', ids: ['v0'] }],
  notes: [], links: [], hidden: [], expanded: [], positions: {}, steps: [], ...extra,
});
const richSaveMap = validSaveMap({
  notes: [{ id: 'n0', kind: 'note', title: 'Remember WAL' }],
  links: [{ a: 'v0', b: 'n0', user: true, ids: ['v0'] }],
  steps: [{ target: 'g0', body: 'Read WAL docs', done: false }],
  expanded: ['g0'], positions: { g0: { x: 10, y: 20 } },
});
check('day save accepts a full valid map', handleMessage({ type: 'day:save', map: richSaveMap, expected: null }, state).ok);
const failedRowMap = validSaveMap({ events: [...validSaveMap().events, { id: 'v1', time: 700100, failed: true, reopenUrl: null, title: 'Just a moment...' }] });
check('day save allows ungrouped failed restore rows', handleMessage({ type: 'day:save', map: failedRowMap, expected: null }, state).ok);
const firstSave = handleMessage({ type: 'day:save', map: validSaveMap({ steps: [{ target: 'g0', body: 'Read WAL docs', done: false }] }), expected: null }, state);
check('first map save accepted', firstSave.ok);
const stale = handleMessage({ type: 'day:save', map: validSaveMap(), expected: 'wrong' }, { ...state, map: { ...firstSave.value, revision: 'r2' } });
check('stale map save rejected', stale.ok === false);
const clear = handleMessage({ type: 'projects:clear' }, state);
check('clear removes events', clear.ok && clear.effects.events.length === 0);
const setPaused = handleMessage({ type: 'projects:settings:set', settings: { paused: true } }, state);
check('settings set returns effects', setPaused.ok && setPaused.value.paused === true && Array.isArray(setPaused.effects.events));
const save2 = handleMessage({ type: 'day:save', map: validSaveMap(), expected: null }, state);
const ok2 = handleMessage({ type: 'day:save', map: validSaveMap({ revision: 'r1' }), expected: null }, state);
check('revision stored', ok2.ok && ok2.value.revision === 'r1' && save2.ok);
const malformedSave = handleMessage({ type: 'day:save', map: { events: [null], groups: [] }, expected: null }, state);
check('day save rejects malformed entries', malformedSave.ok === false && /invalid map/i.test(malformedSave.error || ''));
const badGroupSave = handleMessage({ type: 'day:save', map: { events: [{ id: 'v0', time: 1 }], groups: [{ id: 'g0', title: 'Theme', ids: 'v0' }] }, expected: null }, state);
check('day save rejects malformed groups', badGroupSave.ok === false);
const oversizedSave = handleMessage({ type: 'day:save', map: { events: Array.from({ length: 2001 }, (_, i) => ({ id: 'v' + i, time: i })), groups: [{ id: 'g0', title: 'X', ids: ['v0'] }] }, expected: null }, state);
check('day save rejects over-limit maps', oversizedSave.ok === false && /invalid map/i.test(oversizedSave.error || ''));
const nullStepSave = handleMessage({ type: 'day:save', map: validSaveMap({ steps: [null] }), expected: null }, state);
check('day save rejects null steps', nullStepSave.ok === false);
const danglingGroupSave = handleMessage({ type: 'day:save', map: validSaveMap({ groups: [{ id: 'g0', title: 'Theme', ids: ['missing'] }] }), expected: null }, state);
check('day save rejects dangling group references', danglingGroupSave.ok === false);
const duplicateEventSave = handleMessage({ type: 'day:save', map: validSaveMap({ events: [{ id: 'v0', time: 1 }, { id: 'v0', time: 2 }] }), expected: null }, state);
check('day save rejects duplicate event ids', duplicateEventSave.ok === false);
const badNoteSave = handleMessage({ type: 'day:save', map: validSaveMap({ notes: [null] }), expected: null }, state);
check('day save rejects malformed notes', badNoteSave.ok === false);
const danglingStepSave = handleMessage({ type: 'day:save', map: validSaveMap({ steps: [{ target: 'nope', body: 'Read', done: false }] }), expected: null }, state);
check('day save rejects dangling step targets', danglingStepSave.ok === false);
const stale2 = handleMessage({ type: 'day:save', map: validSaveMap({ revision: 'r2' }), expected: null }, { ...state, map: ok2.value });
check('second save needs current revision', stale2.ok === false);
check('retention days', DEFAULT_DAYS === 90 && retain([], Date.now(), 90).length === 0);

// Settings and host entries report what was rejected instead of dropping it silently.
const hostSet = handleMessage({
  type: 'projects:settings:set',
  settings: { excludedHosts: ['https://mail.example.com/inbox', 'bad host', 'com', 'example.org/path', 'www.example.com'] },
}, { events: [], settings: base }, 700000);
check('settings set normalizes valid hosts', hostSet.ok && JSON.stringify(hostSet.value.excludedHosts) === JSON.stringify(['mail.example.com', 'example.org', 'example.com']), JSON.stringify(hostSet.value?.excludedHosts));
check('settings set reports rejected hosts', hostSet.rejectedHosts?.length === 2 && hostSet.rejectedHosts.includes('bad host') && hostSet.rejectedHosts.includes('com'));
const manyHosts = Array.from({ length: 102 }, (_, i) => 'h' + (i + 1) + '.example.com');
const cappedSet = handleMessage({ type: 'projects:settings:set', settings: { excludedHosts: manyHosts } }, { events: [], settings: base }, 700000);
check('settings set caps excluded hosts', cappedSet.ok && cappedSet.value.excludedHosts.length === 100 && cappedSet.overLimitHosts.length === 2);
const fullSettings = { ...base, excludedHosts: manyHosts.slice(0, 100) };
const overCap = handleMessage({ type: 'projects:exclude', host: 'extra.example.com' }, { events: [], settings: fullSettings });
check('exclude over cap returns clear error', overCap.ok === false && /100/.test(overCap.error || ''));
const excludeBad = handleMessage({ type: 'projects:exclude', host: 'com' }, { events: [], settings: base });
check('exclude invalid host rejected', excludeBad.ok === false && /example\.com/.test(excludeBad.error || ''));
const excludeUrl = handleMessage({ type: 'projects:exclude', host: 'https://www.Example.com/foo' }, { events: [], settings: base });
check('exclude URL normalized', excludeUrl.ok && excludeUrl.host === 'example.com' && excludeUrl.value.excludedHosts[0] === 'example.com');
const excludeAgain = handleMessage({ type: 'projects:exclude', host: 'https://www.Example.com/other' }, { events: [], settings: { ...base, excludedHosts: ['example.com'] } });
check('exclude already excluded host is idempotent', excludeAgain.ok && excludeAgain.alreadyExcluded === true && excludeAgain.host === 'example.com' && excludeAgain.value.excludedHosts.length === 1);
const unexcluded = handleMessage({ type: 'projects:unexclude', host: 'https://www.Example.com/foo' }, { events: [], settings: { ...base, excludedHosts: ['example.com'] } });
check('unexclude normalizes URL input', unexcluded.ok && unexcluded.value.excludedHosts.length === 0);
const malformedHosts = handleMessage({ type: 'projects:settings:set', settings: { excludedHosts: 'oops' } }, { events: [], settings: { ...base, excludedHosts: ['keep.org'] } }, 700000);
check('malformed excluded host list rejected', malformedHosts.ok === false && /list/i.test(malformedHosts.error || ''));
const expiredForExclude = { ...page.event, id: 'expired-exclude', time: old, reopenUrl: 'https://sqlite.org/old-exclude.html', url: 'https://sqlite.org/old-exclude.html' };
const prunedExclude = handleMessage({ type: 'projects:exclude', host: 'neon.com' }, { events: [expiredForExclude], settings: { ...base, days: 14 } }, Date.now());
check('exclude prunes expired events', prunedExclude.ok && prunedExclude.effects.events.length === 0 && prunedExclude.effects.removed === 1);
const prunedUnexclude = handleMessage({ type: 'projects:unexclude', host: 'neon.com' }, { events: [expiredForExclude], settings: { ...base, days: 14, excludedHosts: ['neon.com'] } }, Date.now());
check('unexclude prunes expired events', prunedUnexclude.ok && prunedUnexclude.effects.events.length === 0);
const clearedCaptureError = handleMessage({ type: 'projects:error:clear' }, { events: [], settings: base, map: null, error: { time: 5 } }, 700000);
check('error clear returns an explicit clear effect', clearedCaptureError.ok && clearedCaptureError.effects?.error === null);
const overlapSave = handleMessage({ type: 'day:save', map: validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'] }, { id: 'g1', title: 'B', ids: ['v0'] }] }), expected: null }, state);
check('day save rejects overlapping group ownership', overlapSave.ok === false);
const longTitleSave = handleMessage({ type: 'day:save', map: validSaveMap({ groups: [{ id: 'g0', title: 'T'.repeat(301), ids: ['v0'] }] }), expected: null }, state);
check('day save allows group titles up to 600 characters', longTitleSave.ok === true);
const tooLongTitleSave = handleMessage({ type: 'day:save', map: validSaveMap({ groups: [{ id: 'g0', title: 'T'.repeat(601), ids: ['v0'] }] }), expected: null }, state);
check('day save rejects group titles over 600 characters', tooLongTitleSave.ok === false);
const unownedSave = handleMessage({ type: 'day:save', map: validSaveMap({ events: [{ id: 'v0', time: 1 }, { id: 'v1', time: 2 }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }), expected: null }, state);
check('day save rejects usable events with no theme', unownedSave.ok === false);
const failedGroupedSave = handleMessage({ type: 'day:save', map: validSaveMap({ events: [{ id: 'v0', time: 1 }, { id: 'v1', time: 2, failed: true }], groups: [{ id: 'g0', title: 'A', ids: ['v0', 'v1'] }] }), expected: null }, state);
check('day save rejects failed rows inside themes', failedGroupedSave.ok === false);
const manySections = Array.from({ length: 101 }, (_, i) => ({ id: 's' + i, title: 'S' + i, ids: ['v0'] }));
const tooManySections = handleMessage({ type: 'day:save', map: validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], sections: manySections }] }), expected: null }, state);
check('day save rejects maps that backup restore cannot hold', tooManySections.ok === false);
const maxSections = handleMessage({ type: 'day:save', map: validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], sections: manySections.slice(0, 100) }] }), expected: null }, state);
check('day save accepts the section limit', maxSections.ok === true);

if (failed) { console.error('extension checks failed:', failed); process.exit(1); }
console.log('extension checks passed');
