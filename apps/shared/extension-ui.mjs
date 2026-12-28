// Small shared helpers for extension pages. No DOM work at module load.
export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Open a packaged page, reusing an existing tab and focusing its window.
export async function openPage(path, api = globalThis.chrome) {
  if (!api?.runtime?.id) {
    if (typeof location !== 'undefined') location.href = path;
    return null;
  }
  const target = api.runtime.getURL(path);
  const base = target.split('#')[0];
  const matches = tab => typeof tab?.url === 'string' && tab.url.split('#')[0] === base;
  try {
    let existing = null;
    let sameWindow = false;
    if (api.tabs?.query) {
      try {
        const current = await api.tabs.query({ currentWindow: true });
        existing = Array.isArray(current) ? current.find(matches) : null;
        sameWindow = Boolean(existing);
      } catch {}
      if (!existing) {
        const all = await api.tabs.query({});
        existing = Array.isArray(all) ? all.find(matches) : null;
      }
    }
    if (existing?.id != null) {
      const patch = { active: true };
      if (existing.url !== target) patch.url = target;
      await api.tabs.update(existing.id, patch);
      if (!sameWindow && existing.windowId != null && api.windows?.update) {
        try { await api.windows.update(existing.windowId, { focused: true }); } catch {}
      }
      return existing;
    }
  } catch {}
  return api.tabs?.create ? api.tabs.create({ url: target }) : null;
}
