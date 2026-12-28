// Extension popup: quick status, resume, capture toggle and shortcuts.
const $ = s => document.querySelector(s);
const api = globalThis.chrome?.runtime?.id ? chrome : null;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function show(selector, visible) {
  $(selector).hidden = !visible;
}

async function openPage(path) {
  if (!api) { location.href = path; return; }
  const target = api.runtime.getURL(path);
  try {
    const tabs = await api.tabs.query({});
    const base = target.split('#')[0];
    const existing = tabs.find(t => t.url && t.url.split('#')[0] === base);
    if (existing?.id != null) {
      const patch = { active: true };
      if (existing.url !== target) patch.url = target;
      await api.tabs.update(existing.id, patch);
      return;
    }
  } catch {}
  return api.tabs.create({ url: target });
}

async function send(message) {
  if (!api) return { ok: false, error: 'Open this page from the Thread extension.' };
  try {
    return await api.runtime.sendMessage(message);
  } catch (error) {
    return { ok: false, error: error?.message || 'Thread is not available right now.' };
  }
}

function showError(text, canDismiss = false) {
  $('#notice').hidden = false;
  $('#noticeText').textContent = text;
  $('#clearError').hidden = !canDismiss;
}
function hideNotice() {
  $('#notice').hidden = true;
  $('#noticeText').textContent = '';
  $('#clearError').hidden = true;
}

let renderSeq = 0, persistentWarning = false;
async function render() {
  const seq = ++renderSeq;
  show('#retry', false);
  const response = await send({ type: 'projects:status' });
  if (seq !== renderSeq) return;
  if (!response?.ok) {
    const pill = $('#status');
    pill.classList.add('paused');
    pill.querySelector('span').textContent = 'Unavailable';
    showError(response?.error || 'Open this page from the Thread extension.');
    show('#retry', true);
    show('#resumeCard', false);
    show('#mapCard', false);
    $('#captureCard').hidden = true;
    show('#openEmpty', false);
    show('#setup', false);
    return;
  }
  const status = response.value;
  persistentWarning = !!status.captureError;
  const statusPill = $('#status');
  statusPill.classList.remove('paused');
  statusPill.classList.toggle('paused', status.paused);
  statusPill.querySelector('span').textContent = status.paused ? 'Paused' : 'Capturing';
  $('#captureToggle').checked = !status.paused;
  if (status.captureError) showError(status.captureError.message || 'Thread could not save recent data. Browser storage may be full or unavailable.', true);
  else hideNotice();
  $('#captureCard').hidden = false;

  const steps = status.map?.pending ?? [];
  if (steps.length) {
    show('#resumeCard', true);
    $('#resumeStep').textContent = steps[0].body;
    const more = steps.length > 1 ? ' · ' + (steps.length - 1) + ' more' : '';
    $('#resumeMeta').textContent = (status.map.name || 'Your saved research map') + more;
  } else show('#resumeCard', false);

  if (status.map && status.map.groups.length) {
    show('#mapCard', true);
    $('#mapName').textContent = status.map.name || 'Your research map';
    $('#mapCount').textContent = status.map.visits + (status.map.visits === 1 ? ' visit' : ' visits');
    $('#mapGroups').innerHTML = status.map.groups.slice(0, 4).map(g =>
      '<li><b>' + esc(g.title) + '</b><span>' + g.count + '</span></li>').join('');
  } else show('#mapCard', false);

  if (status.count) {
    $('#countTitle').textContent = status.count + (status.count === 1 ? ' page saved' : ' pages saved');
    $('#countDetail').textContent = 'Kept for ' + status.days + (status.days === 1 ? ' day' : ' days') + ' on this device. Only you can see them.';
    show('#mapVisits', true);
  } else {
    $('#countTitle').textContent = 'Nothing saved yet';
    $('#countDetail').textContent = status.paused
      ? 'Capture is paused. Turn it on to keep a private trail of research pages.'
      : 'Browse research pages and Thread will keep a private trail here.';
    show('#mapVisits', false);
  }
  show('#openEmpty', status.onboardingDone && !steps.length && !(status.map && status.map.groups.length) && !status.count);
  show('#setup', !status.onboardingDone);
}

$('#continue').addEventListener('click', () => openPage('index.html'));
$('#openMap').addEventListener('click', () => openPage('index.html'));
$('#openEmpty').addEventListener('click', () => openPage('index.html'));
$('#mapVisits').addEventListener('click', () => openPage('index.html#captured'));
$('#privacy').addEventListener('click', () => openPage('apps/web/projects.html'));
$('#setup').addEventListener('click', () => openPage('apps/extension/welcome.html'));
$('#retry').addEventListener('click', () => {
  const pill = $('#status');
  pill.querySelector('span').textContent = 'Checking…';
  render();
});
$('#clearError').addEventListener('click', async () => {
  const response = await send({ type: 'projects:error:clear' });
  if (!response?.ok) return showError(response?.error || 'Could not clear the warning.', true);
  await render();
});
$('#captureToggle').addEventListener('change', async event => {
  const paused = !event.target.checked;
  const response = await send({ type: 'projects:settings:set', settings: { paused } });
  if (!response?.ok) {
    event.target.checked = !event.target.checked;
    const message = response?.error || 'Could not change capture.';
    showError(message, persistentWarning || /could not save/i.test(message));
    show('#retry', false);
    return;
  }
  await render();
});

render();
