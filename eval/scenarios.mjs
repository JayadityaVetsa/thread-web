const M = 60000;
const S = (url, title, desc = '', off = 0) => ({ url, title, description: desc, timeOffset: off });

const scenarios = [];
function add(name, rows, detours = [], expectedGroupCount = null, threshold = 0.9) {
  scenarios.push({ name, rows, detours, expectedGroupCount, threshold });
}

add('sqlite-debugging', [
  S('https://sqlite.org/wal.html', 'Write-Ahead Logging — SQLite', 'multiple readers one writer', 0),
  S('https://docs.python.org/3/library/sqlite3.html#sqlite3.connect', 'sqlite3.connect — Python docs', 'timeout waiting for locks', M*4),
  S('https://sqlite.org/isolation.html', 'Isolation In SQLite', 'read transaction upgrades to write', M*8),
  S('https://sqlite.org/forum/forumpost/12345', 'busy handler discussion', 'forum thread', M*12),
  S('https://en.wikipedia.org/wiki/SQLite', 'SQLite — Wikipedia', 'unrelated', M*40),
], ['SQLite — Wikipedia'], 2);

add('quiet-keyboard', [
  S('https://www.google.com/search?q=quiet+mechanical+keyboard', 'quiet mechanical keyboard', 'search', 0),
  S('https://nuphy.com/products/air75-v3', 'nuphy air75 v3', 'product', M*2),
  S('https://nuphy.com/products/air75-v3?variant=123', 'nuphy air75 v3 blush', 'variant', M*3),
  S('https://www.rtings.com/keyboard/reviews/nuphy/air75-v3', 'air75 v3 rtings', 'review', M*5),
  S('https://lofree.com/products/flow-lite84', 'lofree flow lite84', 'alternative', M*8),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', 'distraction', M*30),
], ['Sourdough'], 1);

add('interleaved-hosting', [
  S('https://svelte.dev/docs/kit/adapter-static', 'SvelteKit adapter-static', 'prerendered output', 0),
  S('https://docs.github.com/en/pages', 'What is GitHub Pages', 'pages docs', M*10),
  S('https://developers.cloudflare.com/pages', 'Deploy a SvelteKit site on Cloudflare Pages', 'cloudflare', M*20),
  S('https://docs.fly.io/volumes/overview', 'Fly Volumes overview', 'persistence', M*5),
  S('https://neon.com/docs/connect/connection-pooling', 'Neon connection pooling', 'pooling', M*15),
  S('https://neon.com/docs/plans', 'Neon plans', 'plans', M*25),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', 'distraction', M*30),
], ['Sourdough'], 2);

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
  for (let g = 0; g < 14; g++) {
    const pages = d.pages.map((p, i) => S('https://' + p + '/' + g, `${d.kw} ${g} source ${i}`, `${d.kw} research`, i * 5));
    pages.push(S('https://en.wikipedia.org/wiki/Unrelated' + g, `Unrelated wiki ${g}`, 'distraction', 100));
    add(`${d.kw.toLowerCase()}-research-${g}`, pages, [`Unrelated wiki ${g}`], 1);
  }
}

export default scenarios;