const M = 60000;
const S = (url, title, eg, desc = '', off = 0, detour = false) => ({ url, title, description: desc, timeOffset: off, expectedGroup: detour ? null : eg, detour });

const scenarios = [];
function add(name, rows, expectedGroupCount = null) {
  scenarios.push({ name, rows, expectedGroupCount });
}

// sqlite-debugging: 2 groups (wal/isolation vs forum/python), wikipedia detour
add('sqlite-debugging', [
  S('https://sqlite.org/wal.html', 'Write-Ahead Logging — SQLite', 'sqlite', 'multiple readers one writer', 0),
  S('https://docs.python.org/3/library/sqlite3.html#sqlite3.connect', 'sqlite3.connect — Python docs', 'sqlite', 'timeout waiting for locks', M*4),
  S('https://sqlite.org/isolation.html', 'Isolation In SQLite', 'sqlite', 'read transaction upgrades to write', M*8),
  S('https://sqlite.org/forum/forumpost/12345', 'busy handler discussion', 'sqlite', 'forum thread', M*12),
  S('https://en.wikipedia.org/wiki/SQLite', 'SQLite — Wikipedia', null, 'unrelated', M*40, true),
], 3);

// quiet-keyboard
add('quiet-keyboard', [
  S('https://www.google.com/search?q=quiet+mechanical+keyboard', 'quiet mechanical keyboard', 'keyboard', 'search', 0),
  S('https://nuphy.com/products/air75-v3', 'nuphy air75 v3', 'keyboard', 'product', M*2),
  S('https://nuphy.com/products/air75-v3?variant=123', 'nuphy air75 v3 blush', 'keyboard', 'variant', M*3),
  S('https://www.rtings.com/keyboard/reviews/nuphy/air75-v3', 'air75 v3 rtings', 'keyboard', 'review', M*5),
  S('https://lofree.com/products/flow-lite84', 'lofree flow lite84', 'keyboard', 'alternative', M*8),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*30, true),
], null);

// interleaved-hosting
add('interleaved-hosting', [
  S('https://svelte.dev/docs/kit/adapter-static', 'SvelteKit adapter-static', 'static', 'prerendered output', 0),
  S('https://docs.github.com/en/pages', 'What is GitHub Pages', 'static', 'pages docs', M*10),
  S('https://developers.cloudflare.com/pages', 'Deploy a SvelteKit site on Cloudflare Pages', 'static', 'cloudflare', M*20),
  S('https://docs.fly.io/volumes/overview', 'Fly Volumes overview', 'hosting', 'persistence', M*5),
  S('https://neon.com/docs/connect/connection-pooling', 'Neon connection pooling', 'hosting', 'pooling', M*15),
  S('https://neon.com/docs/plans', 'Neon plans', 'hosting', 'plans', M*25),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*30, true),
], 2);

// Generate many distinct scenarios across domains
const domains = [
  { kw: 'React', pages: ['react.dev/learn', 'react.dev/reference', 'nextjs.org/docs', 'vite.dev/guide'] },
  { kw: 'Python', pages: ['docs.python.org/tutorial', 'docs.python.org/library', 'pypi.org/project', 'realpython.com/guide'] },
  { kw: 'Docker', pages: ['docs.docker.com/get-started', 'docs.docker.com/compose', 'hub.docker.com/image', 'kubernetes.io/docs'] },
  { kw: 'Travel', pages: ['tripadvisor.com/paris', 'booking.com/hotels', 'lonelyplanet.com/france', 'seat61.com/eurostar'] },
  { kw: 'Cooking', pages: ['seriouseats.com/recipe', 'bonappetit.com/dish', 'food52.com/recipe', 'nytimes.com/cooking'] },
  { kw: 'Fitness', pages: ['mayoclinic.org/exercise', 'healthline.com/workout', 'nike.com/training', 'strava.com/segments'] },
  { kw: 'Finance', pages: ['investopedia.com/etf', 'morningstar.com/funds', 'bogleheads.org/wiki', 'sec.gov/filing'] },
  { kw: 'Gardening', pages: ['gardenersworld.com/plants', 'rhs.org.uk/advice', 'almanac.com/garden', 'extension.org/compost'] },
];
for (const d of domains) {
  for (let g = 0; g < 12; g++) {
    const pages = d.pages.map((p, i) => S('https://example.com/' + d.kw.toLowerCase() + '/' + g + '/' + i, `${d.kw} ${g} source ${i}`, d.kw.toLowerCase(), `${d.kw} research`, i * 5));
    pages.push(S('https://en.wikipedia.org/wiki/Unrelated' + g, `Unrelated wiki ${g}`, null, 'distraction', 100, true));
    add(`${d.kw.toLowerCase()}-research-${g}`, pages, 1);
  }
}

export default scenarios;