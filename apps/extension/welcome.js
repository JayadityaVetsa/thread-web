// First-run setup. Saves local settings and opens Thread.
const $ = s => document.querySelector(s);
const api = globalThis.chrome?.runtime?.id ? chrome : null;

async function send(message) {
  if (!api) return { ok: false, error: 'Open this page from the Thread extension.' };
  return api.runtime.sendMessage(message);
}

function hostsFrom(text) {
  return text.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
}

function notice(text, error = false) {
  const el = $('#message');
  el.textContent = text;
  el.classList.toggle('error', error);
}

async function save(extra = {}) {
  const hosts = hostsFrom($('#hosts').value);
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
  if (!response?.ok) throw Error(response?.error || 'Could not save settings.');
  return response.value;
}

$('#start').addEventListener('click', async () => {
  try {
    await save();
    const target = api ? api.runtime.getURL('index.html') : 'index.html';
    location.href = target;
  } catch (error) {
    notice(error.message, true);
  }
});

$('#sample').addEventListener('click', async () => {
  try {
    await save();
    const target = api ? api.runtime.getURL('index.html#sample') : 'index.html#sample';
    location.href = target;
  } catch (error) {
    notice(error.message, true);
  }
});

(async () => {
  const response = await send({ type: 'projects:settings:get' });
  if (!response?.ok) {
    notice(response?.error || 'Open this page from the Thread extension.', true);
    return;
  }
  const settings = response.value;
  $('#days').value = String(settings.days);
  $('#rich').checked = settings.richCapture || !settings.onboardingDone;
  $('#hosts').value = settings.excludedHosts.join('\n');
})();
