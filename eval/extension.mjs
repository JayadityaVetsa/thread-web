#!/usr/bin/env node
// Extension capture state checks. Runs in Node with no browser.
import {
  normalizeSettings, captureVisit, addVisit, addVisitResult, mapKeptIds, redactRichEvents,
  updateTitle, filterExcluded, snapshotEvents, pruneEvents, handleMessage, addExcludedHost,
  removeExcludedHost, eventsEqual, mapSummary, openSteps, validSavedMap, KEYS, DEFAULT_SETTINGS,
  pageAddressMatches, pageIdentity,
} from '../apps/extension/store.mjs';
import {
  sanitizeProjectUrl, researchAddress, isInterstitial, retain, DEFAULT_DAYS,
  normalizeHost, forgetResearch, excluded, isGoogleSearchHost, withheldRule,
} from '../apps/extension/projects-capture.mjs';
import { escapeHTML, openPage } from '../apps/shared/extension-ui.mjs';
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
const sharedUiText = readFileSync(new URL('../apps/shared/extension-ui.mjs', import.meta.url), 'utf8');
check('onboarding actions wait for settings load', /<button id="start"[^>]*disabled/.test(welcomeHtmlText) && /<button id="sample"[^>]*disabled/.test(welcomeHtmlText) && /id="retry"/.test(welcomeHtmlText) && welcomeScriptText.includes('settingsReady'));
check('onboarding copy describes permission cleanup truthfully', !/gives the permission back straight away/i.test(welcomeHtmlText) && /tries to remove/i.test(welcomeHtmlText));
check('privacy copy separates captures from saved maps', projectsHtmlText.includes('Saved maps and backups stay unchanged') && projectsHtmlText.includes('AI assistants') && projectsHtmlText.includes('historyAccess'));
check('onboarding and privacy copy disclose the visit cap', welcomeHtmlText.includes('2,000 recent visits') && projectsHtmlText.includes('2,000 recent visits'));
check('popup notice announces actionable errors', /id="notice"[^>]*role="alert"/.test(popupHtmlText) && /aria-live="assertive"/.test(popupHtmlText));
check('welcome errors use assertive alerts', welcomeScriptText.includes("el.setAttribute('role', error ? 'alert' : 'status')") && welcomeScriptText.includes("el.setAttribute('aria-live', error ? 'assertive' : 'polite')"));
check('worker serializes startup work and keeps the alarm', backgroundText.includes('async function ensureAlarm') && backgroundText.includes('chrome.alarms.get') && backgroundText.includes('eventsEqual(pruned, state.events)') && !backgroundText.includes('async function badgesRefresh'));
check('worker records and clears capture errors', backgroundText.includes('async function noteCaptureError') && backgroundText.includes('clearCaptureError') && backgroundText.includes('KEYS.error'));
check('worker keeps capture errors in session and clears them on success', backgroundText.includes('readCaptureError') && backgroundText.includes('chrome.storage.session') && backgroundText.includes("projects:error:clear") && backgroundText.includes("message?.type === 'projects:settings:set'"));
check('worker keeps capture errors until maintenance writes', backgroundText.includes('let wrote = false') && backgroundText.includes('if (state.error && wrote) await clearCaptureError()'));
check('worker creates the cleanup alarm with a callback-compatible call', backgroundText.includes('chrome.alarms.create(ALARM, { periodInMinutes: 360 }, done)'));
check('worker keeps opener across an initial non-http tab update', backgroundText.includes("!/^https?:\\/\\//i.test(String(url ?? ''))"));
check('badge calculation is guarded against malformed maps', /async function badge\(map\) \{\s*try \{/.test(backgroundText) && backgroundText.includes('badge(changes[KEYS.map].newValue).catch'));
check('projects page includes capture warning, clear control, and history cleanup', projectsHtmlText.includes('id="captureWarning"') && projectsHtmlText.includes('id="clearCaptureError"') && projectsHtmlText.includes('removeHistoryAccess'));
check('popup exposes a dismiss control for capture errors', popupHtmlText.includes('id="noticeText"') && popupHtmlText.includes('id="clearError"'));
check('popup keeps dismissal for failed capture toggles', popupScriptText.includes('persistentWarning = !!status.captureError') && popupScriptText.includes("showError(message, persistentWarning || /could not save/i.test(message))"));
check('popup and projects guard stale loads and share tab-hash navigation', popupScriptText.includes('renderSeq') && projectsScriptText.includes('loadSeq') && popupScriptText.includes("from '../shared/extension-ui.mjs'") && projectsScriptText.includes("from '../shared/extension-ui.mjs'") && sharedUiText.includes('if (existing.url !== target) patch.url = target') && sharedUiText.includes('api.windows.update(existing.windowId, { focused: true })'));
check('projects errors use assertive alerts and invalid host feedback', /id="notice"[^>]*role="alert"[^>]*aria-live="assertive"/.test(projectsHtmlText) && projectsScriptText.includes("el.setAttribute('role', error ? 'alert' : 'status')") && projectsScriptText.includes("el.setAttribute('aria-live', error ? 'assertive' : 'polite')") && projectsScriptText.includes("input.setAttribute('aria-invalid', 'true')") && projectsScriptText.includes('input.focus()') && projectsScriptText.includes("if (!host) return invalidHost('Enter a site name such as example.com.')"));
check('projects copy names search terms, sections, and variants', projectsHtmlText.includes('search terms, sections, and variants') && projectsScriptText.includes('search terms, sections, and variants'));
check('onboarding search terms checkbox is unchecked by default', /id="rich"/.test(welcomeHtmlText) && !/<input[^>]*id="rich"[^>]*checked/.test(welcomeHtmlText));
check('onboarding mirrors stored rich setting', welcomeScriptText.includes("$('#rich').checked = settings.richCapture"));
check('worker has no raw late-title fallback', !/slice\(0,\s*180\)/.test(backgroundText) && !/String\(title\)\.trim\(\)/.test(backgroundText));
{
  let tabUpdate = null, otherUpdate = null, focusWindow = null;
  const target = 'chrome-extension://fake/index.html#captured';
  const sameWindowApi = {
    runtime: { id: 'fake', getURL: path => 'chrome-extension://fake/' + path },
    tabs: {
      query: async query => query.currentWindow ? [{ id: 5, url: 'chrome-extension://fake/index.html', windowId: 2 }] : [],
      update: async (id, patch) => { tabUpdate = { id, patch }; },
    },
    windows: { update: async () => { throw Error('same-window tab should not refocus another window'); } },
  };
  const sameResult = await openPage('index.html#captured', sameWindowApi);
  check('shared openPage reuses same-window tab and updates the hash', sameResult?.id === 5 && tabUpdate?.id === 5 && tabUpdate.patch.active === true && tabUpdate.patch.url === target);
  const otherWindowApi = {
    runtime: { id: 'fake', getURL: path => 'chrome-extension://fake/' + path },
    tabs: {
      query: async query => query.currentWindow ? [] : [{ id: 6, url: 'chrome-extension://fake/index.html', windowId: 9 }],
      update: async (id, patch) => { otherUpdate = { id, patch }; },
    },
    windows: { update: async (id, patch) => { focusWindow = { id, patch }; } },
  };
  const otherResult = await openPage('index.html', otherWindowApi);
  check('shared openPage focuses another window and activates its tab', otherResult?.id === 6 && otherUpdate?.patch.active === true && focusWindow?.id === 9 && focusWindow.patch.focused === true);
  check('shared escapeHTML escapes markup', escapeHTML('<a x="&">') === '&lt;a x=&quot;&amp;&quot;&gt;');
}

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

// Google private services are blocked on root and inner routes.
for (const url of [
  'https://pay.google.com/gp/w/home', 'https://myactivity.google.com/product/youtube',
  'https://takeout.google.com/takeout/browse', 'https://passwords.google.com/checkup',
  'https://one.google.com/about/plans', 'https://keep.google.com/', 'https://tasks.google.com/embed/list',
  'https://meet.google.com/abc-defg-hij', 'https://messages.google.com/web/conversations',
  'https://wallet.google.com/', 'https://security.google.com/settings/security',
  'https://classroom.google.com/c/abc123', 'https://hangouts.google.com/webchat/start',
  'https://script.google.com/home/projects/123', 'https://console.firebase.google.com/project/demo/overview',
  'https://timeline.google.com/maps/timeline', 'https://analytics.google.com/analytics/web/',
  'https://ads.google.com/aw/campaigns', 'https://search.google.com/search-console/performance',
  'https://mybusiness.google.com/business/123', 'https://voice.google.com/calls',
]) {
  check('google private service blocked in basic mode ' + url, sanitizeProjectUrl(url) === null);
  check('google private service blocked in rich mode ' + url, researchAddress(url) === null && withheldRule(url) === 'account');
}
check('google root stays safely redacted', sanitizeProjectUrl('https://www.google.com/')?.reopenUrl === null);
check('public google search still kept in rich mode', researchAddress('https://www.google.com/search?q=sqlite+locks')?.reopenUrl === 'https://www.google.com/search?q=sqlite+locks');
check('public google support docs still allowed', sanitizeProjectUrl('https://support.google.com/docs/answer/123')?.reopenUrl === 'https://support.google.com/docs/answer/123');
for (const url of ['https://developers.google.com/', 'https://support.google.com/', 'https://cloud.google.com/', 'https://scholar.google.com/', 'https://maps.google.com/']) {
  check('public google product root allowed basic ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
  check('public google product root allowed rich ' + url, researchAddress(url)?.reopenUrl === url);
}
check('google root stays safely redacted in both modes', sanitizeProjectUrl('https://www.google.com/')?.reopenUrl === null && !researchAddress('https://www.google.com/')?.reopenUrl);
for (const label of ['myaccount', 'myprofile', 'billing', 'payroll', 'hr', 'members', 'vpn', 'orders', 'invoices']) {
  const url = `https://${label}.example.com/`;
  check('private account or enterprise label blocked ' + label, sanitizeProjectUrl(url) === null && researchAddress(url) === null);
}
for (const url of ['https://localhost.localdomain/', 'https://foo.localdomain/', 'https://printer.home.arpa/']) {
  check('reserved local host rejected ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null);
}
for (const url of ['https://groups.google.com/g/team-notes', 'https://sites.google.com/view/team', 'https://example.com/blog/messaging-apps']) {
  check('public groups, sites, and messaging article allowed basic ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
  check('public groups, sites, and messaging article allowed rich ' + url, researchAddress(url)?.reopenUrl === url);
}
for (const url of [
  'https://developer.mozilla.org/en-US/docs/Web/HTTP/Authentication',
  'https://docs.djangoproject.com/en/5.0/topics/auth/',
  'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github',
  'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps',
  'https://docs.example.org/reference/profiles/guide', 'https://docs.example.org/reference/accounts/guide',
  'https://docs.example.org/reference/auth/guide', 'https://docs.example.org/reference/authentication/guide',
  'https://docs.example.org/guide/oauth.html', 'https://docs.python.org/3/library/authentication.html',
]) {
  check('public docs auth topic allowed basic ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
  check('public docs auth topic allowed rich ' + url, researchAddress(url)?.reopenUrl === url);
}
for (const url of [
  'https://docs.example.org/login.html', 'https://docs.example.org/password-reset',
  'https://docs.example.org/settings/token', 'https://docs.example.org/guide/password',
]) {
  check('credential docs path stays blocked ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null);
}
for (const url of [
  'https://docs.stripe.com/payments', 'https://docs.stripe.com/payments/accept-a-payment',
  'https://docs.example.org/payments/guide', 'https://docs.example.org/guides/billing/overview',
  'https://docs.example.org/orders/guide', 'https://docs.example.org/dashboard/guide',
  'https://docs.example.org/checkout/guide',
]) {
  check('public docs payments topic allowed basic ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
  check('public docs payments topic allowed rich ' + url, researchAddress(url)?.reopenUrl === url);
}
for (const url of [
  'https://example.com/checkout', 'https://example.com/payments', 'https://example.com/billing',
  'https://example.com/orders', 'https://example.com/dashboard',
]) {
  check('non-docs account or checkout path stays blocked ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null);
}
for (const url of [
  'https://example.com/u/jane-doe-software-engineer-portfolio',
  'https://example.com/members/john-doe-product-designer-portfolio',
  'https://www.linkedin.com/in/jane-doe', 'https://www.linkedin.com/messaging/',
  'https://www.linkedin.com/messaging/thread/123', 'https://www.linkedin.com/feed/',
  'https://www.linkedin.com/pub/jane-doe/1/2/3',
]) {
  check('profile or messaging route blocked basic ' + url, sanitizeProjectUrl(url) === null);
  check('profile or messaging route blocked rich ' + url, researchAddress(url) === null);
}
check('public how-to profile-style article still allowed', sanitizeProjectUrl('https://example.com/u/how-to-vote')?.reopenUrl === 'https://example.com/u/how-to-vote');
check('sqlite transaction documentation is allowed and classified clean', sanitizeProjectUrl('https://sqlite.org/lang_transaction.html')?.reopenUrl === 'https://sqlite.org/lang_transaction.html' && !['account', 'health'].includes(withheldRule('https://sqlite.org/lang_transaction.html')));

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
  'https://docs.example.org/bank/transfer',
  'https://example.org/docs/guide',
]) {
  check('public docs path allowed ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
}
check('chat page path still blocked', sanitizeProjectUrl('https://example.com/chat/notes') === null);
for (const url of ['https://example.com/chat/docs/abc', 'https://example.com/messages/docs/abc', 'https://example.com/conversation/docs/abc']) {
  check('chat before docs stays blocked ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null && withheldRule(url) === 'account');
}
for (const url of ['https://example.com/docs/chat/abc', 'https://example.com/docs/console/guide', 'https://example.com/docs/people/alice']) {
  check('docs before chat or route stays allowed ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
}
for (const url of ['https://example.com/u/alice', 'https://example.com/members/alice', 'https://example.com/people/alice', 'https://example.com/bank/transfer', 'https://example.com/console/home', 'https://example.com/bank', 'https://example.com/console', 'https://example.com/not-docs/bank/transfer', 'https://example.com/chat-docs/guide', 'https://example.com/chat-docs/u/alice', 'https://example.com/chat-docs/chat/abc', 'https://example.com/not-docs/chat/abc']) {
  check('common account route blocked ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null && withheldRule(url) === 'account');
}
for (const url of [
  'https://en.wikipedia.org/wiki/Bank', 'https://en.wikipedia.org/wiki/Console', 'https://example.org/blog/console',
  'https://example.com/u/how-to-vote', 'https://example.com/members/how-to-vote', 'https://example.com/people/how-to-vote',
  'https://example.com/u/how-to-manage-accounts',
]) {
  check('public article route allowed ' + url, sanitizeProjectUrl(url)?.reopenUrl === url);
}
for (const url of ['https://example.org/a;b', 'https://example.org/docs/guide']) {
  check('safe public path punctuation allowed ' + url, sanitizeProjectUrl(url)?.reopenUrl === url && researchAddress(url)?.reopenUrl === url);
}
for (const url of [
  'https://example.org/a%22b', 'https://example.org/a%23b', 'https://example.org/a%26b', 'https://example.org/a%3Fb',
  'https://example.org/a%25b', 'https://example.org/a%252Fb', 'https://example.org/a%255Cb',
  'https://example.org/a%2522b', 'https://example.org/a%2523b',
]) {
  check('encoded punctuation and double encoding rejected ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null);
}
for (const url of [
  'https://docs.python.org/3/library/chat.html', 'https://docs.example.org/guide/chat.html',
  'https://foo.readthedocs.io/en/latest/chat/guide', 'https://foo.readthedocs.io/en/latest/chat.html',
  'https://docs.example.org/reference/settings/guide', 'https://docs.example.org/reference/users/guide',
  'https://example.org/docs/reference/settings/guide', 'https://example.org/docs/reference/users/guide',
]) {
  check('public docs page and vocabulary allowed ' + url,
    sanitizeProjectUrl(url)?.reopenUrl === url && researchAddress(url)?.reopenUrl === url &&
    !['account', 'health'].includes(withheldRule(url)));
}
for (const url of ['https://docs.python.org/3/library/login.html', 'https://docs.example.org/reference/settings/token', 'https://foo.readthedocs.io/en/latest/chat/password-reset']) {
  check('credential docs paths stay blocked ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null);
}
const readthedocsSection = researchAddress('https://foo.readthedocs.io/en/latest/chat/guide#section');
check('readthedocs section identity works', readthedocsSection?.exactKind === 'Section' && readthedocsSection?.reopenUrl.endsWith('#section'));
for (const url of [
  'https://docs.python.org/3/reference/foo_settings', 'https://docs.python.org/3/concepts/my_settings',
  'https://example.org/docs/reference/foo_settings',
]) {
  check('docs settings topic allowed and not classified as account or health ' + url,
    sanitizeProjectUrl(url)?.reopenUrl === url && researchAddress(url)?.reopenUrl === url &&
    !['account', 'health'].includes(withheldRule(url)));
}
for (const url of [
  'https://www.youtube.com/@veritasium', 'https://www.youtube.com/@veritasium/videos',
  'https://en.wikipedia.org/wiki/Caf%C3%A9', 'https://en.wikipedia.org/wiki/M%C3%BCnchen',
  'https://en.wikipedia.org/wiki/Don%27t_Repeat_Yourself', 'https://example.org/paper%20title',
  'https://en.wikipedia.org/wiki/File:Example.jpg', 'https://example.org/~user/page',
]) {
  check('common public URL captured ' + url, !!sanitizeProjectUrl(url)?.reopenUrl && !!researchAddress(url)?.reopenUrl);
}
for (const url of [
  'https://example.org/a%2Fb', 'https://example.org/a%5Cb', 'https://example.org/a%00b',
  'https://example.org/a%0Ab', 'https://example.org/a%7Fb', 'https://example.org/a%3Cb',
]) {
  check('encoded unsafe path rejected ' + url, sanitizeProjectUrl(url) === null && researchAddress(url) === null);
}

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
  check('unsafe rich fragment or variant rejected ' + url, !researchAddress(url, [])?.reopenUrl && !sanitizeProjectUrl(url, [])?.reopenUrl);
}
for (const url of ['https://en.wikipedia.org/wiki/SQLite#History', 'https://github.com/org/repo#readme', 'https://example.org/blog/post#comments']) {
  const clean = url.split('#')[0];
  check('safe public fragment keeps clean base basic ' + url, sanitizeProjectUrl(url)?.reopenUrl === clean);
  check('safe public fragment keeps clean base rich ' + url, researchAddress(url)?.reopenUrl === clean);
}
check('unknown query still rejected in both modes', !sanitizeProjectUrl('https://example.com/page?session=abc')?.reopenUrl && !researchAddress('https://example.com/page?session=abc')?.reopenUrl);

// Capture respects pause, protocol, exclusions and privacy.
const base = normalizeSettings({});
check('rich capture default off', DEFAULT_SETTINGS.richCapture === false && base.richCapture === false);

// Late-title matching uses the safe reopen identity, never a base or redacted placeholder.
{
  const videoA = 'https://www.youtube.com/watch?v=AAAAAAAAAAA';
  const videoB = 'https://www.youtube.com/watch?v=BBBBBBBBBBB';
  check('page identity prefers reopen URL and falls back to stored URL',
    pageIdentity({ url: 'https://www.youtube.com/watch', reopenUrl: videoB }) === videoB &&
    pageIdentity({ url: 'https://sqlite.org/', reopenUrl: null }) === 'https://sqlite.org/');
  check('video title match requires the same video',
    pageAddressMatches(videoA, { url: 'https://www.youtube.com/watch', reopenUrl: videoB }, base) === false &&
    pageAddressMatches(videoB, { url: 'https://www.youtube.com/watch', reopenUrl: videoB }, base) === true);
  check('parameterized list and item pages require the same identity',
    pageAddressMatches('https://news.ycombinator.com/item?id=1', { url: 'https://news.ycombinator.com/item', reopenUrl: 'https://news.ycombinator.com/item?id=2' }, base) === false &&
    pageAddressMatches('https://example.com/list?page=2', { url: 'https://example.com/list', reopenUrl: 'https://example.com/list?page=3' }, base) === false);
  const homeEntry = { url: 'https://sqlite.org/', reopenUrl: null };
  check('withheld query does not match a homepage placeholder', pageAddressMatches('https://sqlite.org/some-page?session=secret', homeEntry, base) === false);
  check('withheld fragment does not match a homepage placeholder', pageAddressMatches('https://example.com/page#alice-smith', { url: 'https://example.com/', reopenUrl: null }, base) === false);
  check('exact stored base URL still matches its placeholder record', pageAddressMatches('https://sqlite.org/', homeEntry, base) === true);
  check('string target compares the reopen identity strictly',
    pageAddressMatches(videoB, 'https://www.youtube.com/watch', base) === false &&
    pageAddressMatches(videoB, videoB, base) === true);
  const richSettings = { ...base, richCapture: true };
  check('different safe doc sections do not match', pageAddressMatches('https://sqlite.org/wal.html#alpha', { url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html#beta' }, richSettings) === false &&
    pageAddressMatches('https://sqlite.org/wal.html#alpha', { url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html#alpha' }, richSettings) === true);
}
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
events = addVisit(events, { ...page.event, id: page.event.id + '-folded', time: 50000 }, base, 50000);
check('instant duplicate folded', events.length === 1);
events = addVisit(events, { ...page.event, id: page.event.id + '-revisit', time: 600000 }, base, 600000);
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

// Malformed stored data must not throw or leak raw errors.
check('map summary tolerates malformed steps and groups', mapSummary({ groups: [], steps: {} })?.pending.length === 0 && openSteps({ steps: {} }).length === 0);
check('map summary tolerates null groups', mapSummary({ groups: [null, { title: 'A', ids: ['v0'] }], steps: [null, { body: 'Read', done: false }] })?.pending.length === 1);
const malformedEvents = handleMessage({ type: 'projects:snapshot' }, { events: [null, { id: 'ok', time: Date.now(), reopenUrl: 'https://sqlite.org/wal.html', url: 'https://sqlite.org/wal.html', pageTitle: 'WAL' }], settings: { ...base, richCapture: true }, map: null }, Date.now());
check('snapshot tolerates null stored events', malformedEvents.ok && malformedEvents.value.events.length === 1 && malformedEvents.value.events[0].id === 'ok');
const malformedStatus = handleMessage({ type: 'projects:status' }, { events: [null], settings: base, map: { groups: [], steps: {} } }, Date.now());
check('status tolerates malformed map and events', malformedStatus.ok && malformedStatus.value.count === 0 && Array.isArray(malformedStatus.value.map?.pending));

// Stored basic events are revalidated after privacy rules tighten.
const legacyBlockedEvents = [
  { id: 'legacy-pay', time: 700000, url: 'https://pay.google.com/gp/w/home', reopenUrl: 'https://pay.google.com/gp/w/home', pageTitle: 'Google Pay' },
  { id: 'legacy-encoded', time: 700000, url: 'https://sqlite.org/%zz', reopenUrl: 'https://sqlite.org/%zz', pageTitle: 'Bad address' },
  { id: 'legacy-safe', time: 700000, url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html', pageTitle: 'WAL' },
];
for (const richCapture of [false, true]) {
  const settings = { ...base, richCapture };
  const prunedLegacy = pruneEvents(legacyBlockedEvents, settings, 700000);
  check('legacy blocked events pruned rich=' + richCapture, prunedLegacy.length === 1 && prunedLegacy[0].id === 'legacy-safe');
  const snapLegacy = snapshotEvents(legacyBlockedEvents, settings, 700000);
  check('legacy blocked events hidden from snapshot rich=' + richCapture, snapLegacy.length === 1 && snapLegacy[0].id === 'legacy-safe');
  const statusLegacy = handleMessage({ type: 'projects:status' }, { events: legacyBlockedEvents, settings, map: null }, 700000);
  check('legacy blocked events excluded from status rich=' + richCapture, statusLegacy.ok && statusLegacy.value.count === 1);
}

// Corrupted or legacy stored rows must satisfy the event identity, time, flag, and field contract.
const malformedStoredRows = [
  { id: 'shape-ok', time: 700000, url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html', pageTitle: 'OK' },
  { time: 700000, url: 'https://sqlite.org/no-id.html', reopenUrl: 'https://sqlite.org/no-id.html', pageTitle: 'No id' },
  { id: 'bad id!', time: 700000, url: 'https://sqlite.org/bad-id.html', reopenUrl: 'https://sqlite.org/bad-id.html', pageTitle: 'Bad id' },
  { id: 'dup', time: 700000, url: 'https://sqlite.org/dup-a.html', reopenUrl: 'https://sqlite.org/dup-a.html', pageTitle: 'Dup A' },
  { id: 'dup', time: 700001, url: 'https://sqlite.org/dup-b.html', reopenUrl: 'https://sqlite.org/dup-b.html', pageTitle: 'Dup B' },
  { id: 'failedstr', time: 700000, failed: 'yes', url: 'https://sqlite.org/failed.html', reopenUrl: null, pageTitle: 'Failed flag' },
  { id: 'booltime', time: true, url: 'https://sqlite.org/time-bool.html', reopenUrl: 'https://sqlite.org/time-bool.html', pageTitle: 'Bool time' },
  { id: 'arraytime', time: [700000], url: 'https://sqlite.org/time-array.html', reopenUrl: 'https://sqlite.org/time-array.html', pageTitle: 'Array time' },
  { id: 'loose', time: 700000, url: 'https://sqlite.org/loose.html', reopenUrl: 'https://sqlite.org/loose.html', pageTitle: 'Loose id' },
  { id: 'badrich', time: 700000, rich: 'yes', url: 'https://sqlite.org/rich.html', reopenUrl: 'https://sqlite.org/rich.html', pageTitle: 'Bad rich' },
  { id: 'badheadings', time: 700000, headings: ['ok', 3], url: 'https://sqlite.org/head.html', reopenUrl: 'https://sqlite.org/head.html', pageTitle: 'Bad headings' },
  { id: 'badcaption', time: 700000, captureId: {}, url: 'https://sqlite.org/cap.html', reopenUrl: 'https://sqlite.org/cap.html', pageTitle: 'Bad capture id' },
  { id: 'badtitle', time: 700000, title: 't'.repeat(601), url: 'https://sqlite.org/title.html', reopenUrl: 'https://sqlite.org/title.html', pageTitle: 'Long title' },
];
const prunedShape = pruneEvents(malformedStoredRows, { ...base, richCapture: true }, 700000);
const prunedShapeIds = prunedShape.map(e => e.id);
check('stored events drop malformed identity, time, flags, and fields', JSON.stringify(prunedShapeIds) === JSON.stringify(['shape-ok', 'dup']), JSON.stringify(prunedShapeIds));
const snapShape = snapshotEvents(malformedStoredRows, { ...base, richCapture: true }, 700000);
check('snapshot filters malformed and duplicate stored events', JSON.stringify(snapShape.map(e => e.id)) === JSON.stringify(['shape-ok', 'dup']));
const dupTitleUpdate = updateTitle(prunedShape, 'dup', 'Changed');
check('title update changes only one deduplicated row', dupTitleUpdate.filter(e => e.id === 'dup').length === 1 && dupTitleUpdate.find(e => e.id === 'dup').pageTitle === 'Changed' && dupTitleUpdate.find(e => e.id === 'dup').reopenUrl === 'https://sqlite.org/dup-a.html');
const rawDupTitleUpdate = updateTitle(malformedStoredRows, 'dup', 'Changed');
check('title update deduplicates legacy duplicate ids before editing', rawDupTitleUpdate.filter(e => e.id === 'dup').length === 1 && rawDupTitleUpdate.find(e => e.id === 'dup').reopenUrl === 'https://sqlite.org/dup-a.html');

// Unsorted legacy arrays keep the newest visits when the 2,000 cap applies.
const capNow = 2000000000000;
const freshCapped = Array.from({ length: 2000 }, (_, i) => ({ id: 'cap-new-' + i, time: capNow + i, url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html', pageTitle: 'WAL' }));
const oldestAtEnd = { id: 'cap-oldest-end', time: capNow - 10 * 86400000, url: 'https://sqlite.org/old.html', reopenUrl: 'https://sqlite.org/old.html', pageTitle: 'Old' };
const protectedOldest = { id: 'cap-protected-old', time: capNow - 20 * 86400000, url: 'https://sqlite.org/keep.html', reopenUrl: 'https://sqlite.org/keep.html', pageTitle: 'Keep' };
const cappedUnsorted = pruneEvents([...freshCapped, oldestAtEnd, protectedOldest], { ...base, days: 90 }, capNow + 2, new Set(['cap-protected-old']));
check('unsorted stored events keep newest visits at the cap', cappedUnsorted.length === 2001 && cappedUnsorted.some(e => e.id === 'cap-new-0') && cappedUnsorted.some(e => e.id === 'cap-new-1999') && cappedUnsorted.some(e => e.id === 'cap-protected-old') && !cappedUnsorted.some(e => e.id === 'cap-oldest-end'));
const directCapped = retain([...freshCapped, oldestAtEnd, protectedOldest], capNow + 2, 90, new Set(['cap-protected-old']));
check('direct retain sorts unsorted events at the cap', directCapped.length === 2001 && directCapped.some(e => e.id === 'cap-new-0') && directCapped.some(e => e.id === 'cap-new-1999') && directCapped.some(e => e.id === 'cap-protected-old') && !directCapped.some(e => e.id === 'cap-oldest-end'));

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
const failedRowMap = validSaveMap({ events: [...validSaveMap().events, { id: 'v1', time: 700100, failed: true, url: 'https://sqlite.org/wal.html', reopenUrl: null, title: 'Just a moment...' }] });
check('day save allows ungrouped failed restore rows', handleMessage({ type: 'day:save', map: failedRowMap, expected: null }, state).ok);
for (const [name, event] of Object.entries({
  'url only': { id: 'v0', time: 700000, url: 'https://sqlite.org/wal.html' },
  'reopenUrl only': { id: 'v0', time: 700000, reopenUrl: 'https://sqlite.org/wal.html' },
})) {
  const singleUrlMap = validSaveMap({ events: [event], groups: [{ id: 'g0', title: 'SQLite', ids: ['v0'] }] });
  check('day save accepts a usable event with ' + name, handleMessage({ type: 'day:save', map: singleUrlMap, expected: null }, state).ok);
}
const firstSave = handleMessage({ type: 'day:save', map: validSaveMap({ steps: [{ target: 'g0', body: 'Read WAL docs', done: false }] }), expected: null }, state);
check('first map save accepted', firstSave.ok);
const stale = handleMessage({ type: 'day:save', map: validSaveMap(), expected: 'wrong' }, { ...state, map: { ...firstSave.value, revision: 'r2' } });
check('stale map save rejected', stale.ok === false);
const deleteState = { ...state, map: { ...firstSave.value, revision: 'r2' } };
const staleDelete = handleMessage({ type: 'day:delete', expected: 'wrong' }, deleteState, 700000);
check('stale map delete rejected', staleDelete.ok === false && /changed in another tab/i.test(staleDelete.error || ''));
const currentDelete = handleMessage({ type: 'day:delete', expected: 'r2' }, deleteState, 700000);
check('current map delete accepted', currentDelete.ok && currentDelete.value === null && currentDelete.effects?.map === null);
const emptyDelete = handleMessage({ type: 'day:delete', expected: null }, { events: [], settings: base, map: null }, 700000);
check('empty map delete accepted', emptyDelete.ok && emptyDelete.effects?.map === null);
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
const invalidRevisionState = { events: [], settings: base, map: { ...validSaveMap(), revision: { bad: true } } };
const saveOverInvalidRevision = handleMessage({ type: 'day:save', map: validSaveMap(), expected: null }, invalidRevisionState, 700000);
check('day save treats invalid stored revision as null', saveOverInvalidRevision.ok && saveOverInvalidRevision.value.revision === null, JSON.stringify(saveOverInvalidRevision));
const deleteInvalidRevision = handleMessage({ type: 'day:delete', expected: null }, invalidRevisionState, 700000);
check('day delete treats invalid stored revision as null', deleteInvalidRevision.ok && deleteInvalidRevision.value === null);
check('retention days', DEFAULT_DAYS === 90 && retain([], Date.now(), 90).length === 0);

// Settings and host entries reject invalid batches atomically instead of dropping or partially committing them.
const strictState = { events: [], settings: { ...base, days: 14, paused: true, richCapture: true, onboardingDone: false, excludedHosts: ['keep.org'] } };
const strictUnchanged = () => {
  const s = strictState.settings;
  return s.days === 14 && s.paused === true && s.richCapture === true && s.onboardingDone === false &&
    JSON.stringify(s.excludedHosts) === JSON.stringify(['keep.org']);
};
for (const [name, settings] of Object.entries({
  'days true': { days: true },
  'days numeric string': { days: '7' },
  'days unsupported 60': { days: 60 },
  'days zero': { days: 0 },
  'days null': { days: null },
  'days negative': { days: -1 },
  'days fractional': { days: 1.5 },
  'days empty string': { days: '' },
  'paused string': { paused: 'true' },
  'richCapture string': { richCapture: 'true' },
  'onboardingDone string': { onboardingDone: 'yes' },
  'unknown setting': { theme: 'dark' },
})) {
  const response = handleMessage({ type: 'projects:settings:set', settings }, strictState, 700000);
  check('settings set rejects invalid value ' + name, response.ok === false && !response.value && !response.effects && strictUnchanged(), JSON.stringify(response));
}
const missingSettings = handleMessage({ type: 'projects:settings:set' }, strictState, 700000);
check('settings set rejects missing settings object', missingSettings.ok === false && strictUnchanged());
const undefinedSettings = handleMessage({ type: 'projects:settings:set', settings: { excludedHosts: undefined, days: undefined, richCapture: undefined, paused: undefined } }, strictState, 700000);
check('undefined setting fields do not erase stored values', undefinedSettings.ok && undefinedSettings.value.days === 14 && undefinedSettings.value.paused === true && undefinedSettings.value.richCapture === true && JSON.stringify(undefinedSettings.value.excludedHosts) === JSON.stringify(['keep.org']), JSON.stringify(undefinedSettings));
check('stored settings do not coerce booleans into retention days', normalizeSettings({ days: true }).days === 90 && normalizeSettings({ days: 14 }).days === 14);
const hostState = { events: [], settings: { ...base, days: 14, onboardingDone: false, excludedHosts: ['keep.org'] } };
const hostSet = handleMessage({
  type: 'projects:settings:set',
  settings: { days: 30, onboardingDone: true, excludedHosts: ['https://mail.example.com/inbox', 'bad host', 'com', 'example.org/path', 'www.example.com'] },
}, hostState, 700000);
check('settings set rejects partial host input atomically', hostSet.ok === false && !hostSet.value && !hostSet.effects && hostState.settings.days === 14 && hostState.settings.onboardingDone === false && hostState.settings.excludedHosts[0] === 'keep.org');
check('settings set reports rejected hosts on failure', hostSet.rejectedHosts?.length === 2 && hostSet.rejectedHosts.includes('bad host') && hostSet.rejectedHosts.includes('com') && /not valid site names/i.test(hostSet.error || ''));
const validHostSet = handleMessage({
  type: 'projects:settings:set',
  settings: { excludedHosts: ['https://mail.example.com/inbox', 'example.org/path', 'www.example.com'] },
}, { events: [], settings: base }, 700000);
check('settings set normalizes all-valid hosts', validHostSet.ok && JSON.stringify(validHostSet.value.excludedHosts) === JSON.stringify(['mail.example.com', 'example.org', 'example.com']), JSON.stringify(validHostSet.value?.excludedHosts));
const manyHosts = Array.from({ length: 102 }, (_, i) => 'h' + (i + 1) + '.example.com');
const cappedSet = handleMessage({ type: 'projects:settings:set', settings: { excludedHosts: manyHosts } }, { events: [], settings: base }, 700000);
check('settings set rejects over-limit hosts atomically', cappedSet.ok === false && !cappedSet.value && !cappedSet.effects && cappedSet.overLimitHosts?.length === 2 && /100/.test(cappedSet.error || ''));
const maxHostSet = handleMessage({ type: 'projects:settings:set', settings: { excludedHosts: manyHosts.slice(0, 100) } }, { events: [], settings: base }, 700000);
check('settings set accepts exactly 100 excluded hosts', maxHostSet.ok && maxHostSet.value.excludedHosts.length === 100);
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

// Saved-map validator matches backup restore limits and item namespaces.
const fullRichMap = validSaveMap({
  events: [...validSaveMap().events, { id: 'v1', time: 700100, url: 'https://sqlite.org/wal2.html', reopenUrl: 'https://sqlite.org/wal2.html', title: 'WAL 2', pageTitle: 'WAL 2' }],
  groups: [{
    id: 'g0', title: 'Theme', ids: ['v0'], kind: 'topic', reason: 'Reason', goal: 'Goal', days: ['2026-12-19'],
    sources: ['v0'], facts: [{ text: 'Fact', ids: ['v0'] }],
    sections: [{ id: 's0', title: 'Section', ids: ['v0'], detail: 'Detail', query: 'term' }],
    options: [{ id: 'o0', title: 'Option', sourceIds: ['v0'] }],
    nextQuestion: { text: 'Question?', ids: ['v0'], from: 'g0' },
    recap: { goal: 'Goal', status: 'open', statusText: 'Status', question: 'Question?', shift: 'Shift', found: [{ text: 'Found', sourceId: 'v0' }],
      connections: [{ text: 'Connection', kind: 'shared', other: 'g1', sourceIds: ['v0'] }], options: ['Option'] },
  }, { id: 'g1', title: 'Other theme', ids: ['v1'] }],
  notes: [{ id: 'n0', kind: 'note', title: 'Note' }],
  links: [{ a: 'g0', b: 'n0', user: true, ids: ['v0'], reason: 'Reason', score: 0.5 }],
  hidden: ['g0:n0'], expanded: ['g0'], positions: { g0: { x: 1, y: 2 } }, steps: [{ target: 'g0', body: 'Do this', done: false }], name: 'Rich map',
});
check('day save accepts all nested research fields', handleMessage({ type: 'day:save', map: fullRichMap, expected: null }, state).ok);
check('day save accepts a connection to another theme', validSavedMap(fullRichMap));
const detailedEventMap = validSaveMap({
  events: [{
    id: 'v0', time: 700000, url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html',
    title: 'WAL', pageTitle: 'WAL', titleOverride: 'WAL notes', description: 'Safe description', query: 'sqlite wal',
    headings: ['One', 'Two'], activeMs: 1200, switches: 3, exactKind: 'Page', rich: true, captureId: 'cap-1', tabId: 7,
    linkParentId: 'v1',
  }, { id: 'v1', time: 700100, url: 'https://sqlite.org/wal2.html', reopenUrl: 'https://sqlite.org/wal2.html', pageTitle: 'WAL 2' }],
  groups: [{ id: 'g0', title: 'SQLite', ids: ['v0'] }, { id: 'g1', title: 'SQLite 2', ids: ['v1'] }],
  sources: [['cap-1', 'https://sqlite.org/wal.html'], [null, 'https://sqlite.org/wal.html']],
  demo: false, pasted: false, uid: 'map-1', updated: 700000, writer: 'writer-1', revision: 'r1',
});
check('day save validates detailed event and top-level fields', validSavedMap(detailedEventMap) && handleMessage({ type: 'day:save', map: detailedEventMap, expected: null }, state).ok);
const collisionCases = {
  'note equals event id': validSaveMap({ notes: [{ id: 'v0', title: 'Note' }] }),
  'group equals event id': validSaveMap({ groups: [{ id: 'v0', title: 'A', ids: ['v0'] }] }),
  'note equals group id': validSaveMap({ notes: [{ id: 'g0', title: 'Note' }] }),
  'unsafe event id': validSaveMap({ events: [{ id: 'x" onmouseover="alert(1)', time: 1, url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['x" onmouseover="alert(1)'] }] }),
  'null fact': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], facts: [null] }] }),
  'fact without ids': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], facts: [{ text: 'Fact' }] }] }),
  'null section': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], sections: [null] }] }),
  'null option': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], options: [null] }] }),
  'null found': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { found: [null] } }] }),
  'null connection': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [null] } }] }),
  'long kind': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], kind: 'k'.repeat(41) }] }),
  'long reason': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], reason: 'r'.repeat(1001) }] }),
  'long goal': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], goal: 'g'.repeat(2001) }] }),
  'long fact': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], facts: [{ text: 'f'.repeat(1501), ids: ['v0'] }] }] }),
  'long section title': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], sections: [{ id: 's0', title: 's'.repeat(301), ids: ['v0'] }] }] }),
  'long section detail': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], sections: [{ id: 's0', title: 'S', ids: ['v0'], detail: 'd'.repeat(1001) }] }] }),
  'long option id': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], options: [{ id: 'o'.repeat(81), title: 'O', sourceIds: ['v0'] }] }] }),
  'long option title': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], options: [{ id: 'o0', title: 'o'.repeat(301), sourceIds: ['v0'] }] }] }),
  'long next question': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], nextQuestion: { text: 'q'.repeat(601), ids: ['v0'] } }] }),
  'long next from': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], nextQuestion: { text: 'Q', ids: ['v0'], from: 'f'.repeat(81) } }] }),
  'long recap text': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { goal: 'g'.repeat(1201) } }] }),
  'long recap status': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { status: 's'.repeat(41) } }] }),
  'bad connection target': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [{ text: 'C', other: 'missing' }] } }] }),
  'self connection target': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [{ text: 'C', other: 'g0' }] } }] }),
  'event connection target': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [{ text: 'C', other: 'v0' }] } }] }),
  'note connection target': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [{ text: 'C', other: 'n0' }] } }], notes: [{ id: 'n0', title: 'N' }] }),
  'long connection': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [{ text: 'c'.repeat(1001) }] } }] }),
  'long link reason': validSaveMap({ links: [{ a: 'g0', b: 'n0', reason: 'r'.repeat(201) }], notes: [{ id: 'n0', title: 'N' }] }),
  'long step body': validSaveMap({ steps: [{ target: 'g0', body: 's'.repeat(281), done: false }] }),
  'bad hidden key': validSaveMap({ hidden: ['g0:missing'] }),
  'duplicate link ids': validSaveMap({ links: [{ a: 'g0', b: 'v0', ids: ['v0', 'v0'] }] }),
  'duplicate fact ids': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], facts: [{ text: 'Fact', ids: ['v0', 'v0'] }] }] }),
  'long recap option': validSaveMap({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { options: ['o'.repeat(301)] } }] }),
  'usable event without url': validSaveMap({ events: [{ id: 'v0', time: 700000 }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'failed event without url': validSaveMap({ events: [...validSaveMap().events, { id: 'v1', time: 700100, failed: true, reopenUrl: null }] }),
  'failed event with reopen url': validSaveMap({ events: [...validSaveMap().events, { id: 'v1', time: 700100, failed: true, url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html' }] }),
  'usable event with insecure url': validSaveMap({ events: [{ id: 'v0', time: 700000, url: 'http://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with bad reopen url': validSaveMap({ events: [{ id: 'v0', time: 700000, url: 'https://sqlite.org/wal.html', reopenUrl: 'javascript:alert(1)' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with trailing-space url': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://sqlite.org/wal.html ' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with leading-space url': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: ' https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with uppercase scheme': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'HTTPS://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with newline url': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://sqlite.org/wal.html\n' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with credentials': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://user:pass@sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with username': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://user@sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with malformed percent': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://sqlite.org/%zz' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with encoded NUL': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://sqlite.org/a%00b' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with encoded slash': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://sqlite.org/a%2Fb' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'usable event with private host': validSaveMap({ events: [{ id: 'v0', time: 700000, reopenUrl: 'https://pay.google.com/gp/w/home' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'loose event id': validSaveMap({ events: [{ id: 'loose', time: 700000, reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['loose'] }] }),
  'zero event time': validSaveMap({ events: [{ id: 'v0', time: 0, reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'negative event time': validSaveMap({ events: [{ id: 'v0', time: -1, reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'max event time': validSaveMap({ events: [{ id: 'v0', time: 8640000000000000, reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'fractional event time': validSaveMap({ events: [{ id: 'v0', time: 700000.5, reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['v0'] }] }),
  'self link parent': validSaveMap({ events: [{ ...validSaveMap().events[0], linkParentId: 'v0' }] }),
  'self same-tab parent': validSaveMap({ events: [{ ...validSaveMap().events[0], sameTabParentId: 'v0' }] }),
  'reserved prototype event id': validSaveMap({ events: [{ id: 'constructor', time: 700000, reopenUrl: 'https://sqlite.org/wal.html' }], groups: [{ id: 'g0', title: 'A', ids: ['constructor'] }] }),
  'oversized event page title': validSaveMap({ events: [{ ...validSaveMap().events[0], pageTitle: 't'.repeat(601) }] }),
  'oversized event title': validSaveMap({ events: [{ ...validSaveMap().events[0], title: 't'.repeat(601) }] }),
  'oversized event description': validSaveMap({ events: [{ ...validSaveMap().events[0], description: 'd'.repeat(301) }] }),
  'oversized event query': validSaveMap({ events: [{ ...validSaveMap().events[0], query: 'q'.repeat(301) }] }),
  'too many event headings': validSaveMap({ events: [{ ...validSaveMap().events[0], headings: Array.from({ length: 9 }, () => 'H') }] }),
  'oversized event heading': validSaveMap({ events: [{ ...validSaveMap().events[0], headings: ['h'.repeat(181)] }] }),
  'event activeMs out of range': validSaveMap({ events: [{ ...validSaveMap().events[0], activeMs: 86400001 }] }),
  'event switches negative': validSaveMap({ events: [{ ...validSaveMap().events[0], switches: -1 }] }),
  'event exactKind too long': validSaveMap({ events: [{ ...validSaveMap().events[0], exactKind: 'k'.repeat(41) }] }),
  'event rich not boolean': validSaveMap({ events: [{ ...validSaveMap().events[0], rich: 'yes' }] }),
  'event parent missing': validSaveMap({ events: [{ ...validSaveMap().events[0], linkParentId: 'missing' }] }),
  'self link': validSaveMap({ links: [{ a: 'g0', b: 'g0', user: true }] }),
  'self hidden key': validSaveMap({ hidden: ['g0:g0'] }),
  'unknown position key': validSaveMap({ positions: { missing: { x: 1, y: 2 } } }),
  'long unknown position key': validSaveMap({ positions: { ['x'.repeat(100000)]: { x: 1, y: 2 } } }),
  'oversized sources list': validSaveMap({ sources: Array.from({ length: 2001 }, () => [null, 'https://sqlite.org/wal.html']) }),
  'malformed source pair': validSaveMap({ sources: [['cap-1', 'http://sqlite.org/wal.html']] }),
  'bad top-level uid': validSaveMap({ uid: 'x" onmouseover="alert(1)' }),
  'bad top-level demo': validSaveMap({ demo: 'yes' }),
  'bad top-level updated': validSaveMap({ updated: -1 }),
  'multiple expanded branches': validSaveMap({ notes: [{ id: 'n0', title: 'N' }], expanded: ['g0', 'n0'] }),
  'loose note id': validSaveMap({ notes: [{ id: 'loose', title: 'N' }] }),
};
const failedBackupEvent = { id: 'f0', time: 700100, failed: true, url: 'https://sqlite.org/failed.html', reopenUrl: null, title: 'Just a moment...' };
const mapWithFailedRow = extra => validSaveMap({ events: [...validSaveMap().events, failedBackupEvent], ...extra });
Object.assign(collisionCases, {
  'failed group source': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], sources: ['f0'] }] }),
  'failed group fact': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], facts: [{ text: 'F', ids: ['f0'] }] }] }),
  'failed group fact source': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], facts: [{ text: 'F', ids: ['v0'], sourceIds: ['f0'] }] }] }),
  'failed section ref': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], sections: [{ id: 's0', title: 'S', ids: ['f0'] }] }] }),
  'failed option ref': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], options: [{ id: 'o0', title: 'O', sourceIds: ['f0'] }] }] }),
  'failed next question ref': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], nextQuestion: { text: 'Q', ids: ['f0'] } }] }),
  'failed recap found': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { found: [{ text: 'F', sourceId: 'f0' }] } }] }),
  'failed recap connection': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [{ text: 'C', sourceIds: ['f0'] }] } }] }),
  'failed connection target': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'], recap: { connections: [{ text: 'C', other: 'f0' }] } }] }),
  'failed link target': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'] }], links: [{ a: 'f0', b: 'g0' }] }),
  'failed step target': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'] }], steps: [{ target: 'f0', body: 'Read', done: false }] }),
  'failed expanded target': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'] }], expanded: ['f0'] }),
  'failed hidden target': mapWithFailedRow({ groups: [{ id: 'g0', title: 'A', ids: ['v0'] }], hidden: ['f0:g0'] }),
});
const validExpandedMap = validSaveMap({ notes: [{ id: 'n0', title: 'N' }], expanded: ['g0'] });
check('day save accepts one expanded branch', handleMessage({ type: 'day:save', map: validExpandedMap, expected: null }, state).ok);
for (const [name, map] of Object.entries(collisionCases)) {
  check('day save rejects ' + name, handleMessage({ type: 'day:save', map, expected: null }, state).ok === false);
}

// Fake Chrome worker test: storage write failures show a friendly error, set
// the persistent warning, and a later successful title write clears it.
try {
  const local = { [KEYS.settings]: normalizeSettings({}), [KEYS.events]: [] };
  const session = {};
  const listeners = { message: [], updated: [], alarm: [], installed: [], startup: [], changed: [] };
  let failWrites = false, failReads = false, failSessionWrites = false;
  const writeLog = [];
  const clone = value => value === undefined ? undefined : structuredClone(value);
  const makeArea = store => ({
    async get(keys) {
      if (store === local && failReads) throw Error('Failed to read');
      const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys || store);
      const out = {};
      for (const key of list) if (Object.hasOwn(store, key)) out[key] = clone(store[key]);
      return out;
    },
    async set(values) {
      if (store === local && failWrites) throw Error('QUOTA_BYTES quota exceeded');
      if (store === session && failSessionWrites) throw Error('Session storage write failed');
      if (store === local) writeLog.push(Object.keys(values).sort().join(','));
      for (const [key, value] of Object.entries(values)) store[key] = clone(value);
    },
    async remove(key) { delete store[key]; if (Array.isArray(key)) for (const k of key) delete store[k]; },
  });
  globalThis.chrome = {
    storage: { local: makeArea(local), session: makeArea(session), onChanged: { addListener: fn => listeners.changed.push(fn) } },
    runtime: {
      id: 'fake', lastError: undefined, getURL: path => 'chrome-extension://fake/' + path,
      onInstalled: { addListener: fn => listeners.installed.push(fn) },
      onStartup: { addListener: fn => listeners.startup.push(fn) },
      onMessage: { addListener: fn => listeners.message.push(fn) },
    },
    alarms: { get: async () => ({ name: 'existing' }), create: async () => {}, onAlarm: { addListener: fn => listeners.alarm.push(fn) } },
    tabs: { create: async () => ({}), onUpdated: { addListener: fn => listeners.updated.push(fn) }, onRemoved: { addListener: () => {} } },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
  };
  const wait = () => new Promise(resolve => setTimeout(resolve, 20));
  const send = (message, sender = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('worker response timed out')), 1000);
    listeners.message[0](message, sender, response => { clearTimeout(timer); resolve(response); });
  });
  await import('../apps/extension/background.js?fake-chrome');
  await wait();
  failWrites = true;
  const failed = await send({ type: 'projects:settings:set', settings: { days: 30 } });
  check('worker returns friendly storage write error', failed.ok === false && /could not save/i.test(failed.error || '') && !/QUOTA_BYTES/.test(failed.error || ''));
  check('worker stores persistent error after message write failure', !!session[KEYS.error]);
  failWrites = false;
  const afterFail = await send({ type: 'projects:status' });
  check('worker status shows error after message write failure', afterFail.ok && !!afterFail.value.captureError);
  local[KEYS.map] = { groups: [], steps: {} };
  local[KEYS.events] = [null, { id: 't0', time: Date.now(), url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html', pageTitle: 'Old title' }];
  const malformedWorkerStatus = await send({ type: 'projects:status' });
  check('worker handles malformed stored map and events without raw errors', malformedWorkerStatus.ok === true && Array.isArray(malformedWorkerStatus.value.map?.pending) && malformedWorkerStatus.value.count === 1, JSON.stringify(malformedWorkerStatus));
  const malformedWorkerSnapshot = await send({ type: 'projects:snapshot' });
  check('worker snapshot skips malformed stored events', malformedWorkerSnapshot.ok === true && malformedWorkerSnapshot.value.events.length === 1 && malformedWorkerSnapshot.value.events[0].id === 't0', JSON.stringify(malformedWorkerSnapshot));
  local[KEYS.map] = null;
  listeners.changed[0]({ [KEYS.map]: { newValue: { groups: [null], steps: {} } } }, 'local');
  await wait();
  local[KEYS.events] = [{ id: 't0', time: Date.now(), url: 'https://sqlite.org/wal.html', reopenUrl: 'https://sqlite.org/wal.html', pageTitle: 'Old title' }];
  session[KEYS.tabs] = { 7: { eventId: 't0', url: 'https://sqlite.org/wal.html', time: Date.now() } };
  listeners.updated[0](7, { title: 'New safe title' }, { url: 'https://sqlite.org/wal.html', openerTabId: undefined });
  await wait();
  check('late title write updates the saved title', local[KEYS.events][0].pageTitle === 'New safe title');
  check('late title write clears the old capture error', !session[KEYS.error]);
  const afterTitle = await send({ type: 'projects:status' });
  check('status clears after successful title write', afterTitle.ok && afterTitle.value.captureError === null);
  writeLog.length = 0;
  const updatedSettings = await send({ type: 'projects:settings:set', settings: { days: 30 } });
  check('settings change succeeds after storage recovers', updatedSettings.ok && local[KEYS.settings].days === 30);
  check('unchanged settings change does not rewrite events', writeLog.every(keys => keys === KEYS.settings), JSON.stringify(writeLog));
  failReads = true;
  const failedRead = await send({ type: 'projects:status' });
  check('worker returns friendly storage read error', failedRead.ok === false && /could not save/i.test(failedRead.error || '') && !/Failed to read/.test(failedRead.error || ''), JSON.stringify(failedRead));
  check('worker stores persistent error after storage read failure', !!session[KEYS.error]);
  failReads = false;
  const afterReadRecovers = await send({ type: 'projects:error:clear' });
  check('error clear works after storage read recovers', afterReadRecovers.ok && !session[KEYS.error]);
  local[KEYS.events] = []; local[KEYS.map] = { groups: [], steps: {}, revision: 'r5' }; session[KEYS.tabs] = {};
  const staleWorkerDelete = await send({ type: 'day:delete', expected: 'old' });
  check('worker serialized delete rejects stale revision', staleWorkerDelete.ok === false && /changed in another tab/i.test(staleWorkerDelete.error || '') && local[KEYS.map]?.revision === 'r5');
  const workerDelete = await send({ type: 'day:delete', expected: 'r5' });
  check('worker serialized delete removes the current map', workerDelete.ok === true && local[KEYS.map] === null);
  local[KEYS.settings] = normalizeSettings({ ...base, richCapture: true });
  session[KEYS.tabs] = {
    31: { eventId: 'r31', url: 'https://www.google.com/search', reopenUrl: 'https://www.google.com/search?q=secret+term', time: Date.now() },
    32: { eventId: null, url: 'https://nuphy.com/products/air75-v3?variant=123', pending: true, tabId: 32, time: Date.now() },
  };
  const richOffWorker = await send({ type: 'projects:settings:set', settings: { richCapture: false } });
  const sessionAfterRichOff = JSON.stringify(session[KEYS.tabs] ?? {});
  check('worker rich off clears rich session tab and pending URLs', richOffWorker.ok && !/q=|#|variant=/.test(sessionAfterRichOff), sessionAfterRichOff);
  const afterOffUrl = 'https://sqlite.org/after-rich-off.html';
  listeners.updated[0](33, { url: afterOffUrl, title: 'Just a moment...' }, { url: afterOffUrl });
  await wait();
  check('pending capture still works after rich-off cleanup', session[KEYS.tabs][33]?.pending === true && session[KEYS.tabs][33]?.url === afterOffUrl);
  const beforeAtomicSettings = JSON.stringify(local[KEYS.settings]);
  const invalidWorkerSettings = await send({ type: 'projects:settings:set', settings: { days: 7, onboardingDone: true, excludedHosts: ['bad host', 'example.com'] } });
  check('worker keeps settings and onboarding unchanged on rejected host batch', invalidWorkerSettings.ok === false && JSON.stringify(local[KEYS.settings]) === beforeAtomicSettings && invalidWorkerSettings.rejectedHosts?.includes('bad host'), JSON.stringify(invalidWorkerSettings));
  const resolvedUrl = 'https://sqlite.org/resolved.html';
  listeners.updated[0](21, { url: resolvedUrl, title: 'Just a moment...' }, { url: resolvedUrl });
  await wait();
  check('interstitial challenge keeps safe pending tab address', session[KEYS.tabs][21]?.pending === true && session[KEYS.tabs][21]?.url === resolvedUrl && local[KEYS.events].length === 0);
  listeners.updated[0](21, { title: 'Write-Ahead Logging' }, { url: resolvedUrl });
  await wait();
  check('resolved interstitial page is captured', local[KEYS.events].some(e => e.reopenUrl === resolvedUrl && e.pageTitle === 'Write-Ahead Logging'));
  const isolationUrl = 'https://sqlite.org/isolation.html';
  listeners.updated[0](22, { url: isolationUrl }, { url: isolationUrl });
  await wait();
  check('provisional page saved before challenge title', local[KEYS.events].some(e => e.reopenUrl === isolationUrl));
  listeners.updated[0](22, { title: 'Just a moment...' }, { url: isolationUrl });
  await wait();
  check('late interstitial removes provisional page and keeps pending address', !local[KEYS.events].some(e => e.reopenUrl === isolationUrl) && session[KEYS.tabs][22]?.pending === true && session[KEYS.tabs][22]?.url === isolationUrl);
  listeners.updated[0](22, { title: 'Isolation In SQLite' }, { url: isolationUrl });
  await wait();
  check('page recaptured after late interstitial resolves', local[KEYS.events].some(e => e.reopenUrl === isolationUrl && e.pageTitle === 'Isolation In SQLite') && !session[KEYS.tabs][22]?.pending);
  const trailA = 'https://sqlite.org/trail-a.html', trailB = 'https://sqlite.org/trail-b.html';
  listeners.updated[0](25, { url: trailA }, { url: trailA });
  await wait();
  const trailParent = local[KEYS.events].find(e => e.reopenUrl === trailA)?.id;
  listeners.updated[0](25, { url: trailB, title: 'Just a moment...' }, { url: trailB });
  await wait();
  listeners.updated[0](25, { title: 'Trail B' }, { url: trailB });
  await wait();
  const trailRecaptured = local[KEYS.events].find(e => e.reopenUrl === trailB);
  check('interstitial recapture keeps same-tab trail parent', !!trailParent && trailRecaptured?.sameTabParentId === trailParent && trailRecaptured?.pageTitle === 'Trail B');
  const privateChallenge = 'https://pay.google.com/gp/w/home';
  listeners.updated[0](23, { url: privateChallenge, title: 'Just a moment...' }, { url: privateChallenge });
  await wait();
  check('private interstitial keeps no pending secret address', !session[KEYS.tabs][23]?.url && !session[KEYS.tabs][23]?.pending && !local[KEYS.events].some(e => String(e.reopenUrl || e.url).includes('pay.google.com')));
  const titleA = 'https://sqlite.org/title-a.html', titleB = 'https://sqlite.org/title-b.html';
  listeners.updated[0](24, { url: titleA }, { url: titleA });
  await wait();
  listeners.updated[0](24, { url: titleB }, { url: titleB });
  await wait();
  const titleBBefore = local[KEYS.events].find(e => e.reopenUrl === titleB)?.pageTitle;
  listeners.updated[0](24, { title: 'Title from A page' }, { url: titleA });
  await wait();
  const titleBAfterStale = local[KEYS.events].find(e => e.reopenUrl === titleB)?.pageTitle;
  check('stale title from previous url does not overwrite new page', !!titleBBefore && titleBAfterStale === titleBBefore);
  listeners.updated[0](24, { title: 'Title B Page' }, { url: titleB });
  await wait();
  check('matching tab url title still updates page', local[KEYS.events].find(e => e.reopenUrl === titleB)?.pageTitle === 'Title B Page');

  const foreignStatus = await send({ type: 'projects:status' }, { id: 'foreign-extension' });
  check('worker rejects a foreign message sender', foreignStatus.ok === false && /sender/i.test(foreignStatus.error || ''));
  const ownSenderStatus = await send({ type: 'projects:status' }, { id: 'fake' });
  check('worker accepts its own extension sender', ownSenderStatus.ok === true);

  // A parameterized page title applies only to the same reopen identity.
  local[KEYS.settings] = normalizeSettings({}); local[KEYS.events] = []; session[KEYS.tabs] = {};
  const ytA = 'https://www.youtube.com/watch?v=AAAAAAAAAAA';
  const ytB = 'https://www.youtube.com/watch?v=BBBBBBBBBBB';
  listeners.updated[0](60, { url: ytA, title: 'Video A' }, { url: ytA });
  await wait();
  listeners.updated[0](60, { url: ytB, title: 'Video B' }, { url: ytB });
  await wait();
  check('parameterized pages keep separate saved events', local[KEYS.events].some(e => e.reopenUrl === ytA) && local[KEYS.events].some(e => e.reopenUrl === ytB));
  listeners.updated[0](60, { title: 'Old title from video A' }, { url: ytA });
  await wait();
  check('stale parameterized title does not overwrite another video', local[KEYS.events].find(e => e.reopenUrl === ytB)?.pageTitle === 'Video B');
  listeners.updated[0](60, { title: 'Video B New Title' }, { url: ytB });
  await wait();
  check('matching parameterized title updates its own video', local[KEYS.events].find(e => e.reopenUrl === ytB)?.pageTitle === 'Video B New Title');

  const homeUrl = 'https://sqlite.org/';
  const withheldUrl = 'https://sqlite.org/some-page?session=secret';
  listeners.updated[0](61, { url: homeUrl, title: 'Home page' }, { url: homeUrl });
  await wait();
  listeners.updated[0](61, { title: 'Secret page title' }, { url: withheldUrl });
  await wait();
  check('withheld query title does not overwrite a homepage record', local[KEYS.events].find(e => e.url === homeUrl || e.reopenUrl === homeUrl)?.pageTitle === 'Home page');

  // An interstitial resolved by a URL update keeps its trail parents.
  const gateA = 'https://sqlite.org/url-gate-a.html';
  const gateB = 'https://sqlite.org/url-gate-b.html';
  const gateResolved = 'https://sqlite.org/resolved-by-url.html';
  listeners.updated[0](41, { url: gateA }, { url: gateA });
  await wait();
  const gateParent = local[KEYS.events].find(e => e.reopenUrl === gateA)?.id;
  listeners.updated[0](41, { url: gateB, title: 'Just a moment...' }, { url: gateB });
  await wait();
  check('interstitial pending entry keeps its same-tab parent', !!gateParent && session[KEYS.tabs][41]?.pending === true && session[KEYS.tabs][41]?.sameTabParentId === gateParent, JSON.stringify(session[KEYS.tabs][41]));
  listeners.updated[0](41, { url: gateResolved, title: 'Resolved by URL' }, { url: gateResolved });
  await wait();
  const resolvedByUrl = local[KEYS.events].find(e => e.reopenUrl === gateResolved);
  check('interstitial resolved by URL update keeps its same-tab parent', !!gateParent && resolvedByUrl?.sameTabParentId === gateParent && resolvedByUrl?.pageTitle === 'Resolved by URL', JSON.stringify(resolvedByUrl));

  const openerUrl = 'https://sqlite.org/opener-page.html';
  const openerGate = 'https://sqlite.org/opener-gate.html';
  const openerResolved = 'https://sqlite.org/opener-resolved.html';
  listeners.updated[0](42, { url: openerUrl }, { url: openerUrl });
  await wait();
  const openerId = local[KEYS.events].find(e => e.reopenUrl === openerUrl)?.id;
  listeners.updated[0](43, { url: openerGate, title: 'Just a moment...' }, { url: openerGate, openerTabId: 42 });
  await wait();
  check('opener interstitial pending entry keeps its link parent', !!openerId && session[KEYS.tabs][43]?.pending === true && session[KEYS.tabs][43]?.linkParentId === openerId, JSON.stringify(session[KEYS.tabs][43]));
  listeners.updated[0](43, { url: openerResolved, title: 'Opened by URL' }, { url: openerResolved, openerTabId: 42 });
  await wait();
  const openedByUrl = local[KEYS.events].find(e => e.reopenUrl === openerResolved);
  check('interstitial resolved by URL update keeps its opener link parent', !!openerId && openedByUrl?.linkParentId === openerId && openedByUrl?.pageTitle === 'Opened by URL', JSON.stringify(openedByUrl));

  // Host exclusions scrub session tab records and remove excluded visits.
  local[KEYS.settings] = normalizeSettings({}); local[KEYS.events] = []; session[KEYS.tabs] = {};
  const excludedPage = 'https://exclude-me.example.org/page';
  const keptPage = 'https://sqlite.org/kept-page.html';
  listeners.updated[0](70, { url: excludedPage }, { url: excludedPage });
  await wait();
  listeners.updated[0](71, { url: keptPage }, { url: keptPage });
  await wait();
  const excludeResponse = await send({ type: 'projects:exclude', host: 'exclude-me.example.org' });
  check('exclude removes local events and succeeds', excludeResponse.ok === true && !local[KEYS.events].some(e => String(e.reopenUrl || e.url).includes('exclude-me.example.org')));
  check('exclude scrubs excluded session tab records', session[KEYS.tabs][70]?.eventId === null && session[KEYS.tabs][70]?.url === null && !JSON.stringify(session[KEYS.tabs]).includes('exclude-me.example.org'), JSON.stringify(session[KEYS.tabs]));
  check('exclude keeps unrelated session tab records', session[KEYS.tabs][71]?.url === keptPage && !!session[KEYS.tabs][71]?.eventId);

  local[KEYS.settings] = normalizeSettings({}); local[KEYS.events] = []; session[KEYS.tabs] = {};
  const settingsExcluded = 'https://other-excluded.example.org/page';
  const settingsKept = 'https://sqlite.org/settings-kept.html';
  listeners.updated[0](72, { url: settingsExcluded }, { url: settingsExcluded });
  await wait();
  listeners.updated[0](73, { url: settingsKept }, { url: settingsKept });
  await wait();
  const settingsHostChange = await send({ type: 'projects:settings:set', settings: { excludedHosts: ['other-excluded.example.org'] } });
  check('settings host change removes excluded events and succeeds', settingsHostChange.ok === true && !local[KEYS.events].some(e => String(e.reopenUrl || e.url).includes('other-excluded.example.org')) && local[KEYS.settings].excludedHosts.includes('other-excluded.example.org'));
  check('settings host change scrubs excluded session tab records', session[KEYS.tabs][72]?.eventId === null && session[KEYS.tabs][72]?.url === null && !JSON.stringify(session[KEYS.tabs]).includes('other-excluded.example.org'), JSON.stringify(session[KEYS.tabs]));
  check('settings host change keeps unrelated session tab records', session[KEYS.tabs][73]?.url === settingsKept && !!session[KEYS.tabs][73]?.eventId);

  // Failing privacy cleanup aborts the change and reports a persistent warning.
  local[KEYS.settings] = normalizeSettings({}); local[KEYS.events] = []; session[KEYS.tabs] = {};
  const failExcludePage = 'https://fail-exclude.example.org/page';
  listeners.updated[0](75, { url: failExcludePage }, { url: failExcludePage });
  await wait();
  failSessionWrites = true;
  const failedExclude = await send({ type: 'projects:exclude', host: 'fail-exclude.example.org' });
  failSessionWrites = false;
  check('failed exclusion session cleanup returns an error', failedExclude.ok === false && /clear/i.test(failedExclude.error || ''), JSON.stringify(failedExclude));
  check('failed exclusion keeps prior settings and events', local[KEYS.settings].excludedHosts.length === 0 && local[KEYS.events].some(e => e.reopenUrl === failExcludePage));
  check('failed exclusion leaves the session entry for retry', session[KEYS.tabs][75]?.url === failExcludePage);
  const failedExcludeStatus = await send({ type: 'projects:status' });
  check('failed exclusion sets the persistent capture warning', failedExcludeStatus.ok && !!failedExcludeStatus.value.captureError);
  const retriedExclude = await send({ type: 'projects:exclude', host: 'fail-exclude.example.org' });
  check('retried exclusion scrubs session records and removes events', retriedExclude.ok === true && local[KEYS.settings].excludedHosts.includes('fail-exclude.example.org') && !local[KEYS.events].some(e => e.reopenUrl === failExcludePage) && !JSON.stringify(session[KEYS.tabs]).includes('fail-exclude.example.org'), JSON.stringify(session[KEYS.tabs]));

  local[KEYS.settings] = normalizeSettings({ richCapture: true }); local[KEYS.events] = []; session[KEYS.tabs] = {
    74: { eventId: 'r74', url: 'https://www.google.com/search', reopenUrl: 'https://www.google.com/search?q=secret+term', time: Date.now() },
  };
  failSessionWrites = true;
  const failedRichOff = await send({ type: 'projects:settings:set', settings: { richCapture: false } });
  failSessionWrites = false;
  check('failed rich-off session cleanup returns an error', failedRichOff.ok === false && /clear/i.test(failedRichOff.error || ''), JSON.stringify(failedRichOff));
  check('failed rich-off keeps the prior setting and session data', local[KEYS.settings].richCapture === true && session[KEYS.tabs][74]?.reopenUrl?.includes('q=secret'));
  const failedRichOffStatus = await send({ type: 'projects:status' });
  check('failed rich-off sets the persistent capture warning', failedRichOffStatus.ok && !!failedRichOffStatus.value.captureError);
  const retriedRichOff = await send({ type: 'projects:settings:set', settings: { richCapture: false } });
  check('retried rich-off clears session data and saves settings', retriedRichOff.ok === true && local[KEYS.settings].richCapture === false && !JSON.stringify(session[KEYS.tabs] ?? {}).includes('secret'));
  const afterRetryStatus = await send({ type: 'projects:status' });
  check('successful retried privacy cleanup clears the warning', afterRetryStatus.ok && afterRetryStatus.value.captureError === null);

  local[KEYS.settings] = normalizeSettings({ ...base, days: 14, paused: true, richCapture: true, excludedHosts: ['keep.org'] });
  local[KEYS.events] = [];
  session[KEYS.tabs] = { 76: { eventId: 'keep76', url: 'https://sqlite.org/keep76.html', time: Date.now() } };
  const undefinedWorkerSettings = await send({ type: 'projects:settings:set', settings: { days: undefined, paused: undefined, richCapture: undefined, excludedHosts: undefined } });
  check('worker ignores undefined setting fields without changing settings or session', undefinedWorkerSettings.ok && local[KEYS.settings].days === 14 && local[KEYS.settings].paused === true && local[KEYS.settings].richCapture === true && local[KEYS.settings].excludedHosts[0] === 'keep.org' && session[KEYS.tabs][76]?.url === 'https://sqlite.org/keep76.html', JSON.stringify({ response: undefinedWorkerSettings, settings: local[KEYS.settings], tabs: session[KEYS.tabs] }));
} catch (error) {
  check('fake Chrome worker harness runs', false, error?.message || String(error));
}

if (failed) { console.error('extension checks failed:', failed); process.exit(1); }
console.log('extension checks passed');
