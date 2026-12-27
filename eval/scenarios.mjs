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

// --- Additional distinct scenarios (Phase 2 expansion) ---
const extra = [
  { name: 'multi-day-research', rows: [
    S('https://arxiv.org/abs/2301.00001', 'Transformer scaling paper', 'ml', 'paper', 0),
    S('https://huggingface.co/models', 'HF model hub', 'ml', 'models', M*5),
    S('https://pytorch.org/docs', 'PyTorch docs', 'ml', 'framework', M*60*24),
  ], detours: [], eg: 'ml' },
  { name: 'shopping-comparison', rows: [
    S('https://www.google.com/search?q=best+laptop+2026', 'best laptop 2026', 'shop', 'search', 0),
    S('https://www.apple.com/macbook', 'MacBook Pro', 'shop', 'product', M*2),
    S('https://www.dell.com/xps', 'Dell XPS', 'shop', 'product', M*4),
    S('https://www.lenovo.com/thinkpad', 'ThinkPad X1', 'shop', 'product', M*6),
    S('https://en.wikipedia.org/wiki/Laptop', 'Laptop Wikipedia', null, 'distraction', M*30, true),
  ], detours: ['Laptop Wikipedia'], eg: 'shop' },
  { name: 'troubleshooting-python', rows: [
    S('https://stackoverflow.com/q/importerror', 'ImportError numpy', 'debug', 'error', 0),
    S('https://docs.python.org/3/installing', 'Installing packages', 'debug', 'docs', M*3),
    S('https://github.com/numpy/numpy/issues/123', 'numpy issue 123', 'debug', 'issue', M*6),
  ], detours: [], eg: 'debug' },
  { name: 'travel-itinerary', rows: [
    S('https://www.google.com/search?q=tokyo+itinerary', 'tokyo itinerary', 'travel', 'search', 0),
    S('https://tripadvisor.com/tokyo', 'Tokyo attractions', 'travel', 'things', M*2),
    S('https://booking.com/tokyo', 'Tokyo hotels', 'travel', 'lodging', M*5),
    S('https://www.jrailpass.com', 'JR Pass', 'travel', 'transport', M*8),
    S('https://en.wikipedia.org/wiki/Tokyo', 'Tokyo Wikipedia', null, 'distraction', M*30, true),
  ], detours: ['Tokyo Wikipedia'], eg: 'travel' },
  { name: 'academic-research', rows: [
    S('https://scholar.google.com/scholar?q=transformers', 'transformer papers', 'academic', 'search', 0),
    S('https://arxiv.org/abs/1706.03762', 'Attention is all you need', 'academic', 'paper', M*2),
    S('https://arxiv.org/abs/2005.14165', 'GPT-3 paper', 'academic', 'paper', M*5),
    S('https://distill.pub/2021/understanding', 'Distill article', 'academic', 'article', M*8),
  ], detours: [], eg: 'academic' },
];
for (const e of extra) {
  const rows = e.rows.map(r => ({ ...r, expectedGroup: r.detour ? null : e.eg, detour: r.detour }));
  add(e.name, rows, 1);
}
// community-college-transfer: compare transfer pathways, prerequisite equivalencies, scholarship deadlines across institutions
add('community-college-transfer', [
  S('https://www.assist.org/transfer', 'ASSIST transfer agreements', 'transfer', 'articulation search', 0),
  S('https://www.smc.edu/transfer/uc-transfer', 'SMC to UC transfer pathway', 'transfer', 'pathway', M*4),
  S('https://www.smc.edu/counseling/prereq-equiv', 'SMC prerequisite equivalencies', 'transfer', 'prereq', M*8),
  S('https://www.csun.edu/transfer/scholarships', 'CSUN transfer scholarship deadlines', 'transfer', 'scholarship', M*12),
  S('https://www.calstate.edu/apply/transfer', 'Cal State transfer requirements', 'transfer', 'requirements', M*16),
  S('https://www.collegeboard.org/scholarships', 'College Board scholarship finder', 'transfer', 'scholarship', M*20),
  S('https://en.wikipedia.org/wiki/Community_college', 'Community college — Wikipedia', null, 'distraction', M*45, true),
], 1);

// development: diagnose python memory leak vs plan cloud hosting
add('python-memory-leak-hosting', [
  S('https://docs.python.org/3/library/tracemalloc.html', 'tracemalloc — Python docs', 'memory', 'profiler documentation', 0),
  S('https://aws.amazon.com/ec2/pricing/', 'EC2 pricing — AWS', 'hosting', 'compute pricing', M*2),
  S('https://github.com/python/cpython/issues/99999', 'cpython issue 99999 memory leak', 'memory', 'issue thread', M*4),
  S('https://cloud.google.com/run/docs/quickstarts', 'Cloud Run quickstart', 'hosting', 'serverless hosting', M*6),
  S('https://stackoverflow.com/q/python-memory-leak-repro', 'Minimal repro: Python memory leak', 'memory', 'minimal reproduction', M*8),
  S('https://vercel.com/docs/deployments', 'Vercel deployments', 'hosting', 'platform hosting', M*10),
  S('https://docs.python.org/3/library/gc.html', 'gc — Python docs', 'memory', 'garbage collector docs', M*12),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*40, true),
], 2);

// development: rooftop solar financing, net metering, installer warranties over four days, separate roof repair thread
add('rooftop-solar-financing-roof-repair', [
  S('https://www.energysage.com/solar/financing/', 'Rooftop solar financing options', 'solar', 'loan vs lease vs PPA', 0),
  S('https://www.dsireusa.org/', 'DSIRE solar incentives database', 'solar', 'rebates and tax credits', M*60*6),
  S('https://www.seia.org/net-metering', 'Net metering policy explainer', 'solar', 'export credit rules', M*60*24),
  S('https://www.energy.gov/eere/solar/homeowners-guide', 'Homeowners guide to going solar', 'solar', 'overview', M*60*24 + M*30),
  S('https://www.solarreviews.com/installers', 'Solar installer reviews', 'solar', 'installer comparison', M*60*24*2),
  S('https://www.tesla.com/solar', 'Tesla Solar panels', 'solar', 'equipment quote', M*60*24*2 + M*45),
  S('https://www.enphase.com/warranty', 'Enphase microinverter warranty', 'solar', 'inverter warranty terms', M*60*24*2 + M*90),
  S('https://www.sunpower.com/warranty', 'SunPower installer warranty', 'solar', 'system warranty coverage', M*60*24*3),
  S('https://www.angieslist.com/roof-repair', 'Roof repair cost guide', 'roof', 'repair pricing', M*60*4),
  S('https://www.homeadvisor.com/roof-leak', 'Roof leak inspection checklist', 'roof', 'leak diagnosis', M*60*24 + M*120),
  S('https://www.gaf.com/shingles', 'GAF shingle replacement', 'roof', 'materials', M*60*24*2 + M*15),
  S('https://www.owenscorning.com/roofing', 'Owens Corning roofing systems', 'roof', 'roofing systems', M*60*24*3 + M*10),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24*1 + M*200, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24*2 + M*200, true),
], 2);

// development: reconcile contradictory papers about battery degradation; track initial -> revised hypothesis
add('battery-degradation-hypothesis-revision', [
  S('https://scholar.google.com/scholar?q=battery+degradation+sei+growth', 'Scholar: SEI growth battery degradation', 'initial-hypothesis', 'literature search initial hypothesis', 0),
  S('https://www.nature.com/articles/s41560-021-sei-calendar', 'SEI growth drives calendar aging in NMC', 'initial-hypothesis', 'supports initial: SEI growth', M*5),
  S('https://pubs.acs.org/doi/10.1021/acsenergylett.2b0001', 'Capacity fade dominated by SEI thickening', 'initial-hypothesis', 'supports initial: SEI thickening', M*12),
  S('https://arxiv.org/abs/2203.00042', 'Electrolyte oxidation at cathode surface', 'initial-hypothesis', 'supports initial: cathode oxidation', M*20),
  S('https://www.sciencedirect.com/science/article/pii/S037877532100999', 'Contradiction: minimal SEI change in fast charge', 'revised-hypothesis', 'contradictory evidence', M*60*24),
  S('https://www.nature.com/articles/s41563-022-particle-cracking', 'Particle cracking dominates cycle aging', 'revised-hypothesis', 'revised: mechanical cracking', M*60*24 + M*30),
  S('https://pubs.rsc.org/en/content/article/particle-fracture', 'NMC particle fracture under high C-rate', 'revised-hypothesis', 'revised: fracture evidence', M*60*24 + M*60),
  S('https://www.science.org/doi/10.1126/science.abm6075', 'Reconciling SEI and cracking models', 'revised-hypothesis', 'reconciliation paper', M*60*24*2),
  S('https://www.osti.gov/biblio/battery-degradation-model', 'Integrated degradation model', 'revised-hypothesis', 'integrated model', M*60*24*2 + M*45),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24 + M*200, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24*2 + M*200, true),
], 2);

// development: plan a Japan trip with separate visa eligibility, flight purchase and rail itinerary decisions
add('japan-trip-visa-flight-rail', [
  S('https://www.mofa.go.jp/j_info/visit/visa/index.html', 'Japan visa eligibility overview', 'visa', 'eligibility overview', 0),
  S('https://www.mofa.go.jp/j_info/visit/visa/short.html', 'Japan short-term visa requirements', 'visa', 'short stay requirements', M*30),
  S('https://www.japan.travel/visa', 'Japan eVisa application portal', 'visa', 'application portal', M*60*6),
  S('https://www.mofa.go.jp/consulate/visa/processing.html', 'Visa processing times', 'visa', 'processing timeline', M*60*24),
  S('https://www.ana.co.jp/en/us/book/', 'ANA flight booking Tokyo', 'flight', 'airline booking', M*60*24 + M*15),
  S('https://www.jal.co.jp/en/inter/', 'JAL international flights', 'flight', 'airline comparison', M*60*24 + M*45),
  S('https://www.skyscanner.com/flights/tokyo', 'Skyscanner Tokyo fares', 'flight', 'fare aggregator', M*60*24*2),
  S('https://www.google.com/flights?q=NYC+to+Tokyo', 'Google Flights NYC to Tokyo', 'flight', 'price tracking', M*60*24*2 + M*30),
  S('https://www.jrailpass.com/buy', 'JR Pass purchase', 'rail', 'pass purchase', M*60*24*3),
  S('https://www.jrpass.com/map', 'JR network map', 'rail', 'route planning', M*60*24*3 + M*20),
  S('https://www.japan-guide.com/railpass', 'JR Pass eligibility and coverage', 'rail', 'coverage rules', M*60*24*3 + M*50),
  S('https://www.seat61.com/Japan.htm', 'Seat61 Japan rail guide', 'rail', 'itinerary guide', M*60*24*4),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24 + M*200, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24*2 + M*200, true),
], 3);

// development: choose a hearing-accessible venue for a student event based on floor plans and accommodation policies
add('hearing-accessible-student-event-venue', [
  S('https://www.university.edu/campus-maps/student-union-floor-plan', 'Student Union floor plan — Level 1', 'venue', 'floor plan accessibility', 0),
  S('https://www.university.edu/campus-maps/student-union-floor-plan-level2', 'Student Union floor plan — Level 2', 'venue', 'floor plan seating', M*4),
  S('https://www.university.edu/accessibility/assistive-listening', 'Assistive listening systems in Student Union', 'venue', 'hearing loop coverage', M*8),
  S('https://www.university.edu/accessibility/quiet-rooms', 'Quiet rooms and sensory spaces', 'venue', 'sensory accommodation', M*12),
  S('https://www.university.edu/policies/event-accessibility', 'Event accessibility policy', 'policy', 'accommodation requirements', M*20),
  S('https://www.university.edu/policies/sign-language-interpreting', 'Sign language interpreting request policy', 'policy', 'interpreting services', M*25),
  S('https://www.university.edu/policies/captioning', 'Live captioning and CART services policy', 'policy', 'captioning services', M*30),
  S('https://www.university.edu/events/room-booking', 'Student event room booking guide', 'policy', 'booking process', M*35),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*90, true),
], 2);

// development: investigate home router outage, distinguish DNS failure from Wi-Fi interference, track abandoned fixes
add('home-router-outage-dns-vs-wifi', [
  S('https://www.cloudflare.com/learning/dns/what-is-dns/', 'What is DNS — Cloudflare', 'dns', 'DNS basics', 0),
  S('https://1.1.1.1/help/', 'Cloudflare 1.1.1.1 DNS resolver help', 'dns', 'public resolver check', M*4),
  S('https://support.google.com/domains/answer/3290309', 'Flush DNS cache — Google', 'dns', 'flush DNS cache', M*8),
  S('https://www.isp.example/support/dns-outage', 'ISP DNS outage status page', 'dns', 'ISP status', M*12),
  S('https://superuser.com/q/router-dns-not-resolving', 'Router DNS not resolving for clients', 'dns', 'troubleshooting thread', M*16),
  S('https://www.tp-link.com/support/faq/607/', 'Change DNS server on TP-Link router', 'dns', 'router DNS settings', M*20),
  S('https://www.metageek.com/training/resources/wifi-channels/', 'Wi-Fi channels and interference', 'wifi', 'channel overlap basics', M*25),
  S('https://www.netspotapp.com/wifi-interference/', 'Diagnose Wi-Fi interference sources', 'wifi', 'interference diagnosis', M*30),
  S('https://www.extremetech.com/computing/wifi-2-4ghz-congestion', '2.4GHz congestion and neighboring APs', 'wifi', 'band congestion', M*35),
  S('https://www.howtogeek.com/microwave-wifi-interference/', 'Microwave ovens disrupting Wi-Fi', 'wifi', 'microwave interference', M*40),
  S('https://www.wi-fi.org/discover-wi-fi/wi-fi-6', 'Wi-Fi 6 and coexistence', 'wifi', 'standard coexistence', M*45),
  S('https://www.smallnetbuilder.com/wifi-analyzer-tools', 'Wi-Fi analyzer tools comparison', 'wifi', 'analyzer tools', M*50),
  S('https://www.reddit.com/r/HomeNetworking/comments/abc123/reboot-modem-fixed-nothing', 'Rebooted modem, no change (abandoned)', 'abandoned-fixes', 'reboot attempt', M*5),
  S('https://www.reddit.com/r/HomeNetworking/comments/def456/factory-reset-router', 'Factory reset router (abandoned)', 'abandoned-fixes', 'factory reset attempt', M*15),
  S('https://www.reddit.com/r/HomeNetworking/comments/ghi789/firmware-update-rollback', 'Firmware update then rollback (abandoned)', 'abandoned-fixes', 'firmware attempt', M*35),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*90, true),
], 3);

// development: compare open-source licenses for a project that incorporates a third-party dataset
add('open-source-license-third-party-dataset', [
  S('https://opensource.org/licenses', 'Open Source Initiative approved licenses', 'project-license', 'license catalog overview', 0),
  S('https://choosealicense.com/licenses/mit/', 'MIT License — choosealicense.com', 'project-license', 'permissive license option', M*4),
  S('https://choosealicense.com/licenses/apache-2.0/', 'Apache 2.0 — choosealicense.com', 'project-license', 'patent grant option', M*8),
  S('https://choosealicense.com/licenses/gpl-3.0/', 'GPL-3.0 — choosealicense.com', 'project-license', 'copyleft option', M*12),
  S('https://www.apache.org/licenses/LICENSE-2.0', 'Apache License 2.0 full text', 'project-license', 'full license text', M*16),
  S('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0 — Creative Commons', 'dataset-license', 'dataset attribution license', M*30),
  S('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0 — Creative Commons', 'dataset-license', 'share-alike dataset license', M*35),
  S('https://opendatacommons.org/licenses/odbl/', 'Open Data Commons Open Database License', 'dataset-license', 'database-specific terms', M*40),
  S('https://www.kaggle.com/datasets/example/third-party-dataset', 'Third-party dataset listing and terms', 'dataset-license', 'dataset provenance and terms', M*45),
  S('https://tldrlegal.com/license/mit-license', 'MIT License summary — TL;DR Legal', 'project-license', 'plain-language summary', M*50),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*90, true),
], 2);

// development: research archival newspaper sources to resolve conflicting dates in a family history without using actual personal data
add('archival-newspaper-conflicting-dates-family-history', [
  S('https://www.newspapers.com/clip/1000001/1880-census-enumeration-notice/', '1880 Census Enumeration Notice — Newark Daily Advertiser', 'birth-date', 'census listing gives birth year 1847', 0),
  S('https://www.newspapers.com/clip/1000002/birth-announcement-john-doe/', 'Birth announcement — Newark Daily Advertiser', 'birth-date', 'announces birth 14 Mar 1847', M*6),
  S('https://www.chroniclingamerica.loc.gov/lccn/sn83030214/1892-06-01/ed-1/seq-3/', 'Chronicling America: 1 Jun 1892 Newark Evening News', 'birth-date', 'obituary lists born 1846', M*60*24),
  S('https://www.newspapers.com/clip/1000003/1850-census-household/', '1850 Census Household Listing', 'birth-date', 'age implies birth 1846', M*60*24 + M*30),
  S('https://www.findagrave.com/memorial/12345678', 'Find a Grave memorial (synthetic)', 'death-date', 'death date 3 Sep 1891', M*60*24*2),
  S('https://www.newspapers.com/clip/1000004/obituary-john-doe-1891/', 'Obituary — Newark Evening News', 'death-date', 'death reported 4 Sep 1891', M*60*24*2 + M*15),
  S('https://www.chroniclingamerica.loc.gov/lccn/sn83030214/1891-09-05/ed-1/seq-2/', 'Chronicling America: 5 Sep 1891 notice', 'death-date', 'funeral notice 6 Sep 1891', M*60*24*2 + M*45),
  S('https://www.ancestry.com/search/collections/1880usfedcen/', '1880 U.S. Federal Census search', 'newspaper-archive', 'census index methodology', M*60*24*3),
  S('https://www.loc.gov/collections/chronicling-america/', 'Chronicling America collection guide', 'newspaper-archive', 'searching historic newspapers', M*60*24*3 + M*20),
  S('https://www.newspapers.com/help/search-tips/', 'Newspapers.com search tips', 'newspaper-archive', 'OCR and keyword tips', M*60*24*3 + M*40),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24 + M*200, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24*2 + M*200, true),
], 3);

// development: choose a used bicycle based on frame fit, repair cost, inspection advice and local commuting needs
add('used-bicycle-frame-fit-repair-commute', [
  S('https://www.bikecalc.com/frame_size.html', 'Bicycle frame size calculator', 'frame-fit', 'reach and standover sizing', 0),
  S('https://www.rei.com/learn/expert-advice/bike-fit.html', 'How to fit a bike — REI', 'frame-fit', 'fit basics for commuters', M*5),
  S('https://www.bikeforums.net/fitting-your-bike/', 'Bike fit thread: sizing a used frame', 'frame-fit', 'community sizing advice', M*12),
  S('https://www.sheldonbrown.com/frame-sizing.html', 'Frame sizing — Sheldon Brown', 'frame-fit', 'geometry and top tube', M*20),
  S('https://www.parktool.com/blog/repair-cost-guide', 'Bicycle repair cost guide', 'repair-cost', 'typical shop labor rates', M*30),
  S('https://www.bikeradar.com/advice/workshop/bike-service-costs/', 'Bike service costs explained', 'repair-cost', 'annual service pricing', M*45),
  S('https://www.reddit.com/r/bikewrench/comments/abc123/used-bike-repair-estimate', 'Used bike repair estimate thread', 'repair-cost', 'estimate for drivetrain rebuild', M*60),
  S('https://www.consumeraffairs.com/bicycle-inspection-checklist', 'Used bicycle inspection checklist', 'inspection', 'pre-purchase inspection steps', M*90),
  S('https://www.parktool.com/blog/pre-purchase-inspection', 'Pre-purchase bike inspection — Park Tool', 'inspection', 'frame and fork checks', M*105),
  S('https://www.bikeradar.com/advice/buyers-guide/used-bike-buying-guide/', 'Used bike buying guide', 'inspection', 'red flags and test ride', M*120),
  S('https://www.nyc.gov/dot/bike-maps', 'NYC bike lane map', 'commute', 'local route planning', M*60*24),
  S('https://www.transalt.org/commute-tips', 'Transportation Alternatives commute tips', 'commute', 'local commuting advice', M*60*24 + M*30),
  S('https://www.reddit.com/r/bikecommuting/comments/xyz789/best-commuter-bike-for-city', 'Best commuter bike for city', 'commute', 'local commuter discussion', M*60*24 + M*60),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24 + M*200, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24*2 + M*200, true),
], 4);

// development: compare water conservation options for a school garden under seasonal restrictions
add('school-garden-water-conservation-seasonal-restrictions', [
  S('https://www.epa.gov/watersense/water-efficient-landscaping', 'Water-efficient landscaping guide — EPA', 'drip-irrigation', 'overview of efficient irrigation', 0),
  S('https://www.dripworks.com/blog/drip-irrigation-for-school-gardens', 'Drip irrigation for school gardens', 'drip-irrigation', 'school-specific drip setup', M*5),
  S('https://www.irrigationtutorials.com/drip/scheduling', 'Drip scheduling and emitter sizing', 'drip-irrigation', 'emitter flow rates', M*12),
  S('https://extension.org/drip-maintenance', 'Maintaining drip lines in raised beds', 'drip-irrigation', 'maintenance and flushing', M*20),
  S('https://www.rainbarrelguide.com/collection/school-garden', 'Rain barrel collection for school gardens', 'rainwater-harvesting', 'barrel sizing and placement', M*30),
  S('https://www.epa.gov/soakuptherain/rainwater-harvesting', 'Rainwater harvesting systems', 'rainwater-harvesting', 'system design', M*45),
  S('https://www.gardeners.com/how-to/rainwater-collection/8740.html', 'Rainwater collection tanks and gutters', 'rainwater-harvesting', 'storage and filtration', M*60),
  S('https://www.permaculturenews.org/rain-garden-school', 'Rain garden runoff management', 'rainwater-harvesting', 'runoff reuse', M*75),
  S('https://www.gardenersworld.com/how-to/mulch-for-water-conservation/', 'Mulching to conserve soil moisture', 'mulching', 'mulch depth and materials', M*90),
  S('https://www.rhs.org.uk/garden-jobs/mulching', 'RHS mulching advice', 'mulching', 'organic mulch options', M*105),
  S('https://www.extension.org/straw-mulch-vegetable-garden', 'Straw mulch in vegetable beds', 'mulching', 'straw vs wood chips', M*120),
  S('https://www.almanac.com/content/mulching-guide', 'Mulching guide for hot climates', 'mulching', 'heat and evaporation control', M*135),
  S('https://www.waterdistrict.gov/seasonal-restrictions/school-gardens', 'Seasonal watering restrictions for school gardens', 'seasonal-restrictions', 'allowed days and hours', M*60*24),
  S('https://www.city.gov/water/ordinance/outdoor-watering', 'Outdoor watering ordinance', 'seasonal-restrictions', 'municipal rules', M*60*24 + M*20),
  S('https://www.extension.org/drought-tolerant-vegetables', 'Drought-tolerant vegetables for restricted watering', 'seasonal-restrictions', 'crop selection under limits', M*60*24 + M*40),
  S('https://www.garden.org/learn/articles/water-budget-school-garden', 'Building a water budget for a school garden', 'seasonal-restrictions', 'budgeting and compliance', M*60*24 + M*60),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24 + M*200, true),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24*2 + M*200, true),
  S('https://www.sports-reference.com/schools/garden-track', 'School track meet results', null, 'unrelated sports data', M*60*24*3, true),
], 4);

// development: investigate why a numerical solver diverges, contrasting step size and boundary condition hypotheses
add('numerical-solver-divergence-step-size-vs-boundary', [
  S('https://docs.scipy.org/doc/scipy/reference/integrate.solve_ivp.html', 'scipy solve_ivp documentation', 'step-size', 'ODE solver API and step control', 0),
  S('https://en.wikipedia.org/wiki/Numerical_stability', 'Numerical stability — Wikipedia', 'step-size', 'stability regions and step size limits', M*4),
  S('https://math.stackexchange.com/q/stiff-ode-step-size-divergence', 'StackExchange: solver diverges when step size too large', 'step-size', 'large step size hypothesis', M*9),
  S('https://www.mathworks.com/help/matlab/ref/ode45.html', 'MATLAB ode45 step size control', 'step-size', 'adaptive step size behavior', M*15),
  S('https://scicomp.stackexchange.com/q/cfl-condition-explained', 'SciComp: CFL condition and stability', 'step-size', 'CFL stability limit', M*22),
  S('https://fenicsproject.org/docs/dolfin/latest/python/demos/poisson.html', 'FEniCS Poisson demo', 'boundary-condition', 'Dirichlet/Neumann boundary setup', M*60*24),
  S('https://www.comsol.com/blogs/setting-boundary-conditions', 'COMSOL: setting boundary conditions', 'boundary-condition', 'boundary condition types', M*60*24 + M*10),
  S('https://math.stackexchange.com/q/neumann-bc-instability', 'StackExchange: Neumann BC causing solver blow-up', 'boundary-condition', 'boundary condition hypothesis', M*60*24 + M*20),
  S('https://docs.fenicsproject.org/dolfinx/latest/python/demos/demo_poisson.html', 'DOLFINx Poisson with Neumann BC', 'boundary-condition', 'Neumann implementation details', M*60*24 + M*35),
  S('https://www.sciencedirect.com/science/article/pii/S002199912030001', 'Discrete boundary condition consistency analysis', 'boundary-condition', 'consistency and convergence proof', M*60*24*2),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24 + M*200, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24*2 + M*200, true),
  S('https://www.sports-reference.com/numerical-methods/league-stats', 'Sports stats database', null, 'unrelated sports data', M*60*24*3, true),
], 2);

// development: plan an accessible museum visit with transit and temporary exhibition ticket decisions
add('accessible-museum-visit-transit-tickets', [
  S('https://www.citytransit.gov/museum-line-schedule', 'CityTransit museum line schedule', 'transit', 'line frequency and stops', 0),
  S('https://www.citytransit.gov/accessibility/elevators', 'Station elevator status — CityTransit', 'transit', 'elevator outages at museum stop', M*5),
  S('https://www.citytransit.gov/fares/day-pass', 'Transit day pass and reduced fare info', 'transit', 'fare options and accessibility discount', M*10),
  S('https://www.citytransit.gov/trip-planner?to=museum', 'Trip planner to museum district', 'transit', 'route planning with step-free path', M*15),
  S('https://www.museum.org/visit/accessibility', 'Museum accessibility overview', 'accessibility', 'wheelchair and companion policies', M*25),
  S('https://www.museum.org/visit/accessibility/sensory-friendly', 'Sensory-friendly hours and quiet spaces', 'accessibility', 'sensory accommodations', M*30),
  S('https://www.museum.org/visit/accessibility/assistive-listening', 'Assistive listening and audio description', 'accessibility', 'hearing and vision supports', M*35),
  S('https://www.museum.org/visit/accessibility/parking-dropoff', 'Accessible parking and drop-off', 'accessibility', 'arrival accessibility', M*40),
  S('https://www.museum.org/exhibitions/temporary/tickets', 'Temporary exhibition ticket tiers', 'tickets', 'timed entry and pricing', M*60*24),
  S('https://www.museum.org/exhibitions/temporary/member-preview', 'Member preview day for temporary exhibition', 'tickets', 'member early access', M*60*24 + M*20),
  S('https://www.museum.org/exhibitions/temporary/accessibility-accommodations', 'Accessibility accommodations for ticketed exhibition', 'tickets', 'companion tickets and priority entry', M*60*24 + M*40),
  S('https://www.museum.org/exhibitions/temporary/group-booking', 'Group and education booking for temporary exhibition', 'tickets', 'group rates and scheduling', M*60*24 + M*60),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*90, true),
  S('https://www.sports-reference.com/museums/league-stats', 'Sports stats database', null, 'unrelated sports data', M*60*24 + M*200, true),
], 3);

// development: compare citation managers for collaborative literature screening and duplicate detection
add('citation-managers-collaborative-screening-dedup', [
  S('https://www.zotero.org/support/collections_and_tags', 'Zotero collections and tags', 'managers', 'organizing references collaboratively', 0),
  S('https://www.zotero.org/support/groups', 'Zotero group libraries', 'managers', 'shared group library setup', M*5),
  S('https://www.mendeley.com/reference-management/mendeley-desktop', 'Mendeley Desktop reference management', 'managers', 'desktop reference manager features', M*12),
  S('https://www.mendeley.com/features/collaborate', 'Mendeley collaborative groups', 'managers', 'collaboration and sharing', M*18),
  S('https://endnote.com/product-details/basic/', 'EndNote basic features', 'managers', 'citation manager comparison baseline', M*25),
  S('https://endnote.com/product-details/collaborate/', 'EndNote shared libraries and groups', 'managers', 'team collaboration features', M*32),
  S('https://www.zotero.org/support/duplicate_items', 'Zotero duplicate item detection', 'dedup', 'automatic duplicate detection', M*40),
  S('https://www.mendeley.com/guides/desktop/06-deduplication', 'Mendeley deduplication guide', 'dedup', 'merge duplicate records', M*48),
  S('https://endnote.com/support/faqs/duplicate-references/', 'EndNote find duplicates tool', 'dedup', 'reference duplicate finder', M*55),
  S('https://www.crossref.org/documentation/retrieve-metadata/', 'CrossRef metadata retrieval for matching', 'dedup', 'DOI-based duplicate matching', M*62),
  S('https://rayyan.ai/users/sign_in', 'Rayyan systematic review screening', 'screening', 'collaborative title/abstract screening', M*60*24),
  S('https://www.covidence.org/reviews/screening', 'Covidence screening workflow', 'screening', 'team screening and conflict resolution', M*60*24 + M*20),
  S('https://www.rayyan.ai/blog/blinding', 'Rayyan blinding and conflict resolution', 'screening', 'blinded screening and consensus', M*60*24 + M*40),
  S('https://www.covidence.org/reviews/deduplication', 'Covidence automatic deduplication', 'screening', 'integrated duplicate removal', M*60*24 + M*60),
  S('https://www.zotero.org/support/kb/duplicate_library_merge', 'Merging duplicate Zotero libraries', 'dedup', 'library merge and dedup tips', M*60*24*2),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*90, true),
  S('https://www.sports-reference.com/citation-managers/league-stats', 'Sports stats database', null, 'unrelated sports data', M*60*24*3, true),
], 3);

// development: investigate noise from a fictional appliance (AeroBrew 3000) using manuals, recall notices and troubleshooting forums
add('aerobrew-3000-noise-manuals-recalls-forums', [
  S('https://www.aerobrew.example/manuals/ab3000-user-guide', 'AeroBrew 3000 User Guide — official manual', 'manual', 'noise section and normal operating sounds', 0),
  S('https://www.aerobrew.example/manuals/ab3000-service-manual', 'AeroBrew 3000 Service Manual — disassembly', 'manual', 'blower housing and fan blade inspection', M*8),
  S('https://www.aerobrew.example/manuals/ab3000-parts-diagram', 'AeroBrew 3000 parts diagram and exploded view', 'manual', 'exploded view of drive assembly', M*16),
  S('https://www.aerobrew.example/manuals/ab3000-maintenance-schedule', 'AeroBrew 3000 maintenance schedule', 'manual', 'lubrication and filter replacement intervals', M*24),
  S('https://www.cpsc.gov/recalls/aerobrew-3000-blower-housing', 'CPSC recall: AeroBrew 3000 blower housing crack', 'recall', 'recall notice for cracked housing', M*60*24),
  S('https://www.cpsc.gov/recalls/aerobrew-3000-fan-blade', 'CPSC recall: AeroBrew 3000 fan blade detachment', 'recall', 'recall notice for blade detachment', M*60*24 + M*30),
  S('https://www.aerobrew.example/recalls/ab3000-serial-check', 'AeroBrew 3000 recall serial number checker', 'recall', 'check if unit is affected', M*60*24 + M*60),
  S('https://www.aerobrew.example/recalls/ab3000-remedy', 'AeroBrew 3000 recall remedy and repair program', 'recall', 'free repair and replacement parts', M*60*24*2),
  S('https://www.reddit.com/r/appliances/comments/abc123/aerobrew-3000-loud-rattle-fix', 'AeroBrew 3000 loud rattle — troubleshooting thread', 'forum', 'rattle diagnosis and fixes', M*60*24*3),
  S('https://www.ifixit.com/answers/aerobrew-3000-grinding-noise', 'iFixit: AeroBrew 3000 grinding noise answer', 'forum', 'grinding bearing replacement', M*60*24*3 + M*20),
  S('https://www.doityourself.com/forum/aerobrew-3000-vibration', 'DIY forum: AeroBrew 3000 vibration at startup', 'forum', 'vibration isolation tips', M*60*24*3 + M*45),
  S('https://www.appliancepartspros.com/aerobrew-3000-blower-motor', 'AeroBrew 3000 replacement blower motor', 'forum', 'parts sourcing for repair', M*60*24*4),
  S('https://en.wikipedia.org/wiki/Sourdough', 'Sourdough', null, 'distraction', M*60*24 + M*200, true),
  S('https://www.allrecipes.com/recipe/pizza', 'Homemade Pizza', null, 'distraction', M*60*24*2 + M*200, true),
  S('https://www.sports-reference.com/appliances/league-stats', 'Sports stats database', null, 'unrelated sports data', M*60*24*3, true),
], 3);

add('db-migration-latency-password-reset', [
  S('https://www.postgresql.org/docs/current/ddl-schema.html', 'ALTER TABLE and online schema changes — PostgreSQL docs', 'migration', 'zero-downtime migration planning', 0),
  S('https://dev.mysql.com/doc/refman/8.4/en/locking-tables.html', 'Locking tables for DDL — MySQL docs', 'migration', 'row locks and long transactions during migration', M*3),
  S('https://www.postgresql.org/docs/current/runtime-config-connection.html', 'Server configuration — PostgreSQL docs', 'latency', 'idle_in_transaction_session_timeout', M*7),
  S('https://web.dev/articles/ttfb', 'Time to first byte — web.dev', 'latency', 'production TTFB and latency budget', M*11),
  S('https://www.postgresql.org/docs/current/sql-createindex.html', 'CREATE INDEX — PostgreSQL docs', 'migration', 'concurrent index backfill on the primary', M*18),
  S('https://idp.example.com/account/password-reset', 'Reset your password — identity provider', null, 'interrupted by password reset', M*24, true),
  S('https://news.ycombinator.com/item?id=12345678', 'Postgres migration postmortem: latency spike after cutover', 'latency', 'incident read and follow-up', M*30),
], 2);

add('conflicting-historical-interpretations', [
  S('https://www.loc.gov/item/2025000123/contemporary-chronicle-410/', 'Contemporary chronicle: the sack of Rome, 410 CE', 'primary-sources', 'eye-witness account written shortly after the event', 0),
  S('https://www.jstor.org/stable/10.7890/jlateantiquity.2024.0017', 'Recent scholarship: climate stress on the Danube frontier', 'scholarly-commentary', 'reinterprets barbarian migration as climate-driven', M*12),
  S('https://www.archives.gov/historical-documents/theodosian-code-408', 'Excerpt from the Theodosian Code, 408 CE', 'primary-sources', 'tax and military recruitment provisions', M*28),
  S('https://www.cambridge.org/core/journals/past-and-present/article/late-antique-environment/', 'Journal article: environmental change in late antiquity', 'scholarly-commentary', 'pollen sequences and ice-core data', M*45),
  S('https://www.britishlibrary.org/collection-items/letters-of-sidonius-apollinaris', 'Letters of Sidonius Apollinaris, 5th century CE', 'primary-sources', 'correspondence on Gothic settlement in Aquitaine', M*60),
  S('https://doi.org/10.1017/S0035880324000456', 'Review essay: toward a new consensus on the fall of Rome', 'scholarly-commentary', 'surveys monographs of the last decade', M*60*24),
  S('https://www.university.edu/parking/permits/fall-2026', 'Campus parking permit application — fall term', null, 'unrelated: student parking registration', M*60*24 + M*90, true),
], 2);

export default scenarios;
