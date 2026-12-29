// Run after packaging both editions. Requires Playwright and full Chromium.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const extension = resolve(process.argv[2] || 'dist/thread-extension');
const website = resolve(process.argv[3] || 'dist/thread-web');
const webOrigin = 'http://127.0.0.1:4176';
const sources = new Map([
  ['https://docs.python.org/3/library/sqlite3.html', 'Python sqlite3 database tutorial'],
  ['https://www.sqlite.org/quickstart.html', 'SQLite database quickstart'],
  ['https://www.sqlitetutorial.net/sqlite-index/', 'SQLite database indexes tutorial'],
]);
const nextStep = 'Compare SQLite indexes before choosing a schema';
const contentTypes = new Map([
  ['.html', 'text/html'], ['.css', 'text/css'], ['.mjs', 'text/javascript'],
  ['.js', 'text/javascript'], ['.json', 'application/json'], ['.i8', 'application/octet-stream'],
]);

const browser = await chromium.launchPersistentContext('', {
  channel: 'chromium', executablePath: process.env.CHROMIUM_BIN,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--disable-background-networking'],
});
browser.setDefaultTimeout(15000);
const pageErrors = [];
browser.on('weberror', error => pageErrors.push(error.error().message));

try {
  // Exercise browser navigation and capture without touching external sites.
  await browser.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (sources.has(url.href)) {
      const title = sources.get(url.href);
      return route.fulfill({ contentType: 'text/html', body: `<title>${title}</title><h1>${title}</h1>` });
    }
    if (url.origin !== webOrigin) return route.abort();
    const file = resolve(website, url.pathname === '/' ? 'index.html' : `.${url.pathname}`);
    assert.ok(file.startsWith(website + sep));
    return route.fulfill({ contentType: contentTypes.get(extname(file)), body: await readFile(file) });
  });

  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const extensionPage = path => new URL(path, worker.url()).href;
  const welcome = await browser.newPage();
  await welcome.goto(extensionPage('/apps/extension/welcome.html'));
  await welcome.locator('#start').click();
  await welcome.waitForURL(extensionPage('/index.html'));

  const popup = await browser.newPage();
  await popup.goto(extensionPage('/apps/extension/popup.html'));
  const status = popup.locator('#status span');
  await status.filter({ hasText: /Paused|Capturing/ }).waitFor();
  const toggle = popup.locator('#captureToggle');
  if (!(await toggle.isChecked())) await toggle.check();
  await status.filter({ hasText: 'Capturing' }).waitFor();

  const browsing = await browser.newPage();
  for (const url of sources.keys()) await browsing.goto(url);
  await popup.reload();
  await popup.locator('#countTitle').filter({ hasText: '3 pages saved' }).waitFor();
  await toggle.uncheck();
  await status.filter({ hasText: 'Paused' }).waitFor();

  await welcome.bringToFront();
  await welcome.getByRole('button', { name: 'Use saved visits' }).click();
  await welcome.locator('dialog [data-op="analyze"]').click();
  await welcome.locator('.node.theme').first().click();
  await welcome.locator('aside [data-op="step"]').click();
  await welcome.locator('#stepText').fill(nextStep);
  await welcome.getByRole('button', { name: 'Save next step' }).click();

  await popup.reload();
  await popup.locator('#resumeStep').filter({ hasText: nextStep }).waitFor();
  await welcome.bringToFront();
  await welcome.reload();
  await welcome.locator('.task').filter({ hasText: nextStep }).waitFor();

  const download = welcome.waitForEvent('download');
  await welcome.locator('header [data-op="menu"]').click();
  await welcome.getByRole('button', { name: 'Download complete map' }).click();
  const backup = await download;

  const web = await browser.newPage();
  await web.goto(webOrigin);
  await web.locator('[data-op="open"]').first().click();
  await web.locator('#file').setInputFiles({
    name: backup.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(await backup.path()),
  });
  await web.getByRole('button', { name: 'Restore map' }).click();
  const task = web.locator('.task').filter({ hasText: nextStep });
  await task.waitFor();
  await web.reload();
  await task.waitFor();
  const restoredLinks = await task.locator('a').evaluateAll(links => links.map(link => link.href));
  assert.ok(restoredLinks.some(url => sources.has(url)), 'Restored Resume task links to captured evidence');
  assert.deepEqual(pageErrors, []);
  console.log('PASS Chromium capture, pause, Resume after reload, and website backup restore with a captured source link.');
} finally {
  await browser.close();
}
