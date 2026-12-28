// Projects and privacy page for the extension. All data stays local.
import { escapeHTML as esc, openPage } from '../shared/extension-ui.mjs';
const $ = s => document.querySelector(s);
const api = globalThis.chrome?.runtime?.id ? chrome : null;
let state = { status: null, events: [] };
let pendingExclude = '';
let pendingTimer;

const fmt = time => time ? new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

async function send(message) {
  if (!api) return { ok: false, error: 'Open this page from the Thread extension to see your saved visits.' };
  try { return await api.runtime.sendMessage(message); }
  catch (error) { return { ok: false, error: error?.message || 'Thread is not available right now.' }; }
}

function toast(text, error = false) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.toggle('error', error);
  el.setAttribute('role', error ? 'alert' : 'status');
  el.setAttribute('aria-live', error ? 'assertive' : 'polite');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.textContent = ''; }, error ? 6000 : 4000);
}

function invalidHost(message) {
  const input = $('#addHost');
  input.setAttribute('aria-invalid', 'true');
  input.focus();
  toast(message, true);
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function renderHosts(settings) {
  $('#hostList').innerHTML = settings.excludedHosts.length
    ? settings.excludedHosts.map(h => '<span class="chip">' + esc(h) + '<button type="button" data-remove="' + esc(h) + '" aria-label="Stop excluding ' + esc(h) + '">×</button></span>').join('')
    : '<p class="muted">No extra sites excluded. Private pages are still skipped automatically.</p>';
}

function renderSites(events) {
  clearTimeout(pendingTimer);
  pendingExclude = '';
  const byHost = new Map();
  for (const e of events) {
    const host = hostOf(e.reopenUrl || e.url || '');
    if (!host) continue;
    if (!byHost.has(host)) byHost.set(host, { count: 0, last: 0 });
    const row = byHost.get(host);
    row.count++;
    row.last = Math.max(row.last, e.time || 0);
  }
  const rows = [...byHost].sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last);
  $('#siteList').innerHTML = rows.length
    ? rows.map(([host, info]) => '<div class="site"><b>' + esc(host) + '</b><small>' + info.count + (info.count === 1 ? ' visit' : ' visits') + '</small><span class="grow"></span><button type="button" data-exclude="' + esc(host) + '" aria-label="Exclude ' + esc(host) + '">Exclude</button></div>').join('')
    : '<div class="empty">No saved visits from any site yet.</div>';
}

function render() {
  const status = state.status;
  const map = status.map;
  $('#paused').checked = !status.paused;
  $('#rich').checked = status.richCapture;
  $('#days').value = String(status.days);
  $('#visitCount').textContent = status.count;
  $('#visitRange').textContent = status.count ? 'Newest: ' + fmt(state.events.at(-1)?.time) : 'Nothing saved yet';
  $('#themeCount').textContent = map ? map.groups.length : 0;
  $('#themeRange').textContent = map ? map.visits + (map.visits === 1 ? ' mapped visit' : ' mapped visits') : 'No map yet';
  $('#stepCount').textContent = map ? map.pending.length : 0;
  const warning = $('#captureWarning');
  if (warning) {
    warning.hidden = !status.captureError;
    $('#captureWarningText').textContent = status.captureError ? (status.captureError.message || 'Thread could not save recent data. Browser storage may be full or unavailable.') : '';
    $('#clearCaptureError').hidden = !status.captureError;
  }
  $('#mapUpdated').textContent = map?.updated ? 'Updated ' + fmt(map.updated) : '';
  $('#mapEmpty').hidden = Boolean(map && map.groups.length);
  $('#mapGroups').innerHTML = (map?.groups ?? []).map(g =>
    '<div class="group"><b>' + esc(g.title) + '</b><small>' + g.count + (g.count === 1 ? ' page' : ' pages') + '</small>' +
    (g.goal ? '<p>' + esc(g.goal) + '</p>' : '') + '</div>').join('');
  if (map?.pending.length) {
    $('#mapGroups').insertAdjacentHTML('beforeend',
      '<div class="group"><b>Next steps</b>' + map.pending.map(s => '<p>• ' + esc(s.body) + '</p>').join('') + '</div>');
  }
  renderHosts(status);
  renderSites(state.events);
}

function showLoadError(message) {
  $('#notice').hidden = false;
  $('#notice').textContent = message;
  if ($('#captureWarning')) $('#captureWarning').hidden = true;
  $('#retryLoad').hidden = false;
  document.querySelectorAll('section.card,section.stats').forEach(el => el.hidden = true);
  $('.danger').hidden = true;
}

let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  const [statusResponse, snapshot] = await Promise.all([
    send({ type: 'projects:status' }),
    send({ type: 'projects:snapshot' }),
  ]);
  if (seq !== loadSeq) return;
  if (!statusResponse?.ok) {
    showLoadError(statusResponse?.error || 'Open this page from the Thread extension.');
    return;
  }
  if (!snapshot?.ok) {
    showLoadError(snapshot?.error || 'Could not load saved visits. Reload and try again.');
    return;
  }
  $('#notice').hidden = true;
  $('#notice').textContent = '';
  $('#retryLoad').hidden = true;
  document.querySelectorAll('section.card,section.stats').forEach(el => el.hidden = false);
  $('.danger').hidden = false;
  state.status = statusResponse.value;
  state.events = Array.isArray(snapshot.value?.events) ? snapshot.value.events : [];
  render();
  await refreshHistoryAccess();
  if (seq !== loadSeq) return;
}

async function refreshHistoryAccess() {
  const el = $('#historyAccess');
  if (!el) return;
  if (!api?.permissions?.contains) { el.hidden = true; return; }
  try {
    const has = await api.permissions.contains({ permissions: ['history'] });
    el.hidden = !has;
  } catch { el.hidden = true; }
}

function responseError(response, fallback) {
  const details = [];
  if (response?.rejectedHosts?.length) details.push('These entries are not valid site names: ' + response.rejectedHosts.slice(0, 3).join(', ') + '.');
  if (response?.overLimitHosts?.length) details.push('You can exclude up to 100 sites. Remove some entries first.');
  return details.join(' ') || response?.error || fallback;
}

async function updateSettings(settings, message) {
  const response = await send({ type: 'projects:settings:set', settings });
  if (!response?.ok) {
    toast(responseError(response, 'Could not save settings. Your previous choice is still active.'), true);
    await load();
    return;
  }
  toast(message);
  await load();
}

$('#paused').addEventListener('change', event => updateSettings({ paused: !event.target.checked }, event.target.checked ? 'Capture resumed' : 'Capture paused'));
$('#rich').addEventListener('change', event => updateSettings(
  { richCapture: event.target.checked },
  event.target.checked ? 'Search terms, sections, and variants will be kept for new visits and imports' : 'Captured search terms, sections, and variants removed. Saved maps stay unchanged.'
));
$('#days').addEventListener('change', event => updateSettings({ days: Number(event.target.value) }, 'Retention updated'));

$('#retryLoad').addEventListener('click', () => {
  $('#retryLoad').hidden = true;
  load();
});
$('#clearCaptureError').addEventListener('click', async () => {
  const response = await send({ type: 'projects:error:clear' });
  if (!response?.ok) return toast(response?.error || 'Could not clear the warning.', true);
  await load();
});

$('#addHost').addEventListener('input', () => $('#addHost').removeAttribute('aria-invalid'));
$('#addHostForm').addEventListener('submit', async event => {
  event.preventDefault();
  const host = $('#addHost').value.trim();
  if (!host) return invalidHost('Enter a site name such as example.com.');
  const response = await send({ type: 'projects:exclude', host });
  if (!response?.ok) return invalidHost(response?.error || 'Enter a site name such as example.com.');
  $('#addHost').removeAttribute('aria-invalid');
  const accepted = response.host || host;
  $('#addHost').value = '';
  toast(response.alreadyExcluded
    ? accepted + ' was already excluded.'
    : accepted + ' excluded. Its captured visits were removed.');
  await load();
});

$('#hostList').addEventListener('click', async event => {
  const host = event.target.closest('[data-remove]')?.dataset.remove;
  if (!host) return;
  const response = await send({ type: 'projects:unexclude', host });
  if (!response?.ok) return toast(response?.error || 'Could not change exclusions.', true);
  toast(host + ' allowed again');
  await load();
});

$('#siteList').addEventListener('click', async event => {
  const button = event.target.closest('[data-exclude]');
  if (!button) return;
  const host = button.dataset.exclude;
  if (pendingExclude !== host) {
    const previous = pendingExclude && event.currentTarget.querySelector('[data-exclude="' + CSS.escape(pendingExclude) + '"]');
    if (previous) { previous.textContent = 'Exclude'; previous.classList.remove('confirm'); }
    pendingExclude = host;
    button.textContent = 'Confirm exclude';
    button.classList.add('confirm');
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => { if (pendingExclude === host) renderSites(state.events); }, 4500);
    return;
  }
  clearTimeout(pendingTimer);
  pendingExclude = '';
  const response = await send({ type: 'projects:exclude', host });
  if (!response?.ok) return toast(response?.error || 'Could not exclude that site.', true);
  toast(host + ' excluded. Its captured visits were removed.');
  await load();
});

$('#removeHistoryAccess').addEventListener('click', async () => {
  if (!api?.permissions?.remove) return;
  try {
    const removed = await api.permissions.remove({ permissions: ['history'] });
    toast(removed ? 'History access removed.' : 'Chrome still has history access. Remove it in Chrome extension settings.', !removed);
  } catch {
    toast('Could not remove history access. Remove it in Chrome extension settings.', true);
  }
  await refreshHistoryAccess();
});

$('#clear').addEventListener('click', () => $('#confirm').showModal());
$('#cancelClear').addEventListener('click', () => $('#confirm').close());
$('#confirmClear').addEventListener('click', async () => {
  $('#confirm').close();
  const response = await send({ type: 'projects:clear' });
  if (!response?.ok) return toast(response?.error || 'Could not delete saved visits.', true);
  toast('Saved visits deleted.');
  await load();
});

$('#back').addEventListener('click', () => openPage('index.html'));
$('#openMap').addEventListener('click', () => openPage('index.html'));
$('#mapVisits').addEventListener('click', () => openPage('index.html#captured'));

load();
