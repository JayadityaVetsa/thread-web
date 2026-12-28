// Extension popup: quick status, resume, capture toggle and shortcuts.
const $ = s => document.querySelector(s);
const api = globalThis.chrome?.runtime?.id ? chrome : null;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function show(selector, visible) {
  $(selector).hidden = !visible;
}

function openPage(path) {
  if (api) return api.tabs.create({ url: api.runtime.getURL(path) });
  location.href = path;
}

async function send(message) {
  if (!api) return { ok: false, error: 'Open this page from the Thread extension.' };
  try {
    return await api.runtime.sendMessage(message);
  } catch (error) {
    return { ok: false, error: error?.message || 'Thread is not available right now.' };
  }
}

async function render() {
  const response = await send({ type: 'projects:status' });
  if (!response?.ok) {
    const pill = $('#status');
    pill.classList.add('paused');
    pill.querySelector('span').textContent = 'Unavailable';
    show('#notice', true);
    $('#notice').textContent = response?.error || 'Open this page from the Thread extension.';
    show('#resumeCard', false);
    show('#mapCard', false);
    $('#captureCard').hidden = true;
    return;
  }
  const status = response.value;
  const statusPill = $('#status');
  statusPill.classList.toggle('paused', status.paused);
  statusPill.querySelector('span').textContent = status.paused ? 'Paused' : 'Capturing';
  $('#captureToggle').checked = !status.paused;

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
  show('#setup', !status.onboardingDone);
}

$('#continue').addEventListener('click', () => openPage('index.html'));
$('#openMap').addEventListener('click', () => openPage('index.html'));
$('#mapVisits').addEventListener('click', () => openPage('index.html#captured'));
$('#privacy').addEventListener('click', () => openPage('apps/web/projects.html'));
$('#setup').addEventListener('click', () => openPage('apps/extension/welcome.html'));
$('#captureToggle').addEventListener('change', async event => {
  const paused = !event.target.checked;
  const response = await send({ type: 'projects:settings:set', settings: { paused } });
  if (!response?.ok) {
    event.target.checked = !event.target.checked;
    $('#notice').hidden = false;
    $('#notice').textContent = response?.error || 'Could not change capture.';
    return;
  }
  await render();
});

render();
