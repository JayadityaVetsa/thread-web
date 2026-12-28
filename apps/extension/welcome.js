// First-run setup. Saves local settings and opens Thread.
import { normalizeHost } from '../../packages/core/capture.mjs';

const $ = s => document.querySelector(s);
const api = globalThis.chrome?.runtime?.id ? chrome : null;

async function send(message) {
  if (!api) return { ok: false, error: 'Open this page from the Thread extension.' };
  try {
    return await api.runtime.sendMessage(message);
  } catch (error) {
    return { ok: false, error: error?.message || 'Thread is not available right now.' };
  }
}

function hostsFrom(text) {
  const hosts = [];
  const rejected = [];
  const seen = new Set();
  for (const raw of text.split(/[\n,]/).map(s => s.trim()).filter(Boolean)) {
    const host = normalizeHost(raw);
    if (!host) { rejected.push(raw); continue; }
    if (seen.has(host)) continue;
    seen.add(host);
    hosts.push(host);
  }
  return { hosts, rejected };
}

function notice(text, error = false) {
  const el = $('#message');
  el.textContent = text;
  el.classList.toggle('error', error);
  el.setAttribute('role', error ? 'alert' : 'status');
  el.setAttribute('aria-live', error ? 'assertive' : 'polite');
}

let settingsReady = false;
function setReady(ready, showRetry = false) {
  settingsReady = ready;
  for (const id of ['start', 'sample']) $('#' + id).disabled = !ready;
  $('#retry').hidden = !showRetry;
}

async function loadSettings() {
  setReady(false);
  notice('Loading settings…');
  try {
    const response = await send({ type: 'projects:settings:get' });
    if (!response?.ok || !response.value) throw Error(response?.error || 'Open this page from the Thread extension.');
    const settings = response.value;
    $('#days').value = String(settings.days);
    // Search terms are opt-in. Never check this box for the user.
    $('#rich').checked = settings.richCapture;
    $('#hosts').value = settings.excludedHosts.join('\n');
    setReady(true);
    notice('');
  } catch (error) {
    notice(error?.message || 'Could not load settings. Reload and try again.', true);
    setReady(false, true);
  }
}

async function save(extra = {}) {
  const { hosts, rejected } = hostsFrom($('#hosts').value);
  if (rejected.length) {
    $('#hosts').setAttribute('aria-invalid', 'true');
    throw Error('These entries are not valid site names: ' + rejected.slice(0, 3).join(', ') + (rejected.length > 3 ? ' and ' + (rejected.length - 3) + ' more' : '') + '. Use a name like example.com.');
  }
  if (hosts.length > 100) {
    $('#hosts').setAttribute('aria-invalid', 'true');
    throw Error('You can exclude up to 100 sites. Remove some entries first.');
  }
  $('#hosts').removeAttribute('aria-invalid');
  const response = await send({
    type: 'projects:settings:set',
    settings: {
      days: Number($('#days').value),
      richCapture: $('#rich').checked,
      excludedHosts: hosts,
      onboardingDone: true,
      ...extra,
    },
  });
  if (!response?.ok) {
    const details = [];
    if (response?.rejectedHosts?.length) details.push('These entries are not valid site names: ' + response.rejectedHosts.slice(0, 3).join(', ') + (response.rejectedHosts.length > 3 ? ' and ' + (response.rejectedHosts.length - 3) + ' more' : '') + '.');
    if (response?.overLimitHosts?.length) details.push('You can exclude up to 100 sites. Remove some entries first.');
    throw Error(details.join(' ') || response?.error || 'Could not save settings.');
  }
  if (response.rejectedHosts?.length) throw Error('These entries are not valid site names: ' + response.rejectedHosts.slice(0, 3).join(', ') + '.');
  if (response.overLimitHosts?.length) throw Error('You can exclude up to 100 sites. Remove some entries first.');
  return response.value;
}

$('#start').addEventListener('click', async () => {
  if (!settingsReady) { notice('Settings are not ready. Choose Try again before you start.', true); return; }
  try {
    await save();
    const target = api ? api.runtime.getURL('index.html') : 'index.html';
    location.href = target;
  } catch (error) {
    notice(error.message, true);
  }
});

$('#sample').addEventListener('click', async () => {
  if (!settingsReady) { notice('Settings are not ready. Choose Try again before you start.', true); return; }
  try {
    await save();
    const target = api ? api.runtime.getURL('index.html#sample') : 'index.html#sample';
    location.href = target;
  } catch (error) {
    notice(error.message, true);
  }
});

$('#hosts').addEventListener('input', () => $('#hosts').removeAttribute('aria-invalid'));
$('#retry').addEventListener('click', () => loadSettings());

loadSettings();
