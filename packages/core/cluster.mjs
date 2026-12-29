// General topic clustering for visits that are not covered by a search thread,
// a known rule or a link trail. Direct browsing is grouped by shared specific
// words, same-site sections, and on-device text similarity. Average linkage
// keeps two separate subjects from merging through one shared word.
import {similarity} from './embeddings.mjs';
import {stem,isAmbiguous,threadText} from './relate.mjs';
import {casingFrom,titleCase} from './recap.mjs';

const generic = new Set('guide guides review reviews best top price prices list lists example examples tutorial tutorials how what why when where which who whom whose this that these those with from into about over under more most less least very really just only also then than there their they them your yours our ours can could should would will shall may might must have has had been being does did doing done make makes made use uses used using get gets got page pages site sites web online free download official home blog post posts article articles news forum forums thread threads discussion question questions answer answers reddit wikipedia https http html www com org net info help support about contact privacy terms login sign'.split(' '));
const ignoredHost = new Set(['www','m','mobile','amp','en','www2']);
const genericSegments = new Set(['r','p','q','a','wiki','w','docs','en','articles','article','questions','question','comments','comment','index','home','pages','page','posts','post','blog','news','guides','guide','support','help','latest','stable','current','main','public','view','watch','search','results']);
const display = new Map(Object.entries({
  wifi:'Wi-Fi', dns:'DNS', sqlite:'SQLite', mit:'MIT', gpl:'GPL', cc:'CC', by:'BY', sa:'SA',
  api:'API', pdf:'PDF', css:'CSS', html:'HTML', sql:'SQL', ip:'IP', tv:'TV', us:'US',
  diy:'DIY', rss:'RSS', '2fa':'2FA', ios:'iOS', macos:'macOS', github:'GitHub',
}));

const prepared = text => String(text ?? '').replace(/\bwi[- ]?fi\b/gi, 'WiFi')
  .replace(/\be[- ]mail\b/gi, 'email').replace(/\be[- ]book\b/gi, 'ebook');

function words(text) {
  return threadText(prepared(text)).words;
}

function rawTokens(text) {
  return (prepared(text).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])
    .filter(w => !generic.has(w) && !/^\d+(?:gb|tb|mb|kg|lbs?|mm|cm|km|hz|mah|w|kw|mp|k|nd|rd|th|s)?$/.test(w));
}

const specificityCache = new WeakMap();
function specificity(encode, word) {
  const w = stem(String(word).toLowerCase());
  if (isAmbiguous(w)) return 0.35;
  if (!encode?.rarity) return 1;
  let cache = specificityCache.get(encode);
  if (!cache) specificityCache.set(encode, cache = new Map());
  if (!cache.has(w)) {
    const r = encode.rarity(w);
    cache.set(w, Math.min(1.4, Math.max(0.18, (r - 45) / 68)));
  }
  return cache.get(w);
}

function build(row, event, encode) {
  const title = event?.pageTitle || event?.title || row.phrase || '';
  const description = event?.description || (event?.headings ?? []).join(' ');
  const segments = [...(row.segments ?? [])];
  const pathText = segments.join(' ');
  const host = (row.host ?? '').replace(/^(?:www|m|mobile)\./,'');
  const hostWords = host.split('.').filter(s => s.length > 2 && !ignoredHost.has(s)).join(' ');
  const first = segments[0] ?? '';
  const section = genericSegments.has(first.toLowerCase()) ? (segments[1] ?? first) : first;

  const terms = new Map();
  const raw = new Map();
  const specs = new Map();
  const add = (map, weight) => {
    for (const [key, word] of map) {
      const spec = specificity(encode, word);
      const w = spec * weight;
      terms.set(key, Math.max(terms.get(key) ?? 0, w));
      specs.set(key, Math.max(specs.get(key) ?? 0, spec));
      if (!raw.has(key)) raw.set(key, word);
    }
  };
  add(words(title), 2.2);
  add(words(description), 0.95);
  add(words(pathText), 1.0);
  add(words(hostWords), 0.55);

  const titleTokens = rawTokens(title);
  const titleBigrams = new Set();
  for (let i = 1; i < titleTokens.length; i++) {
    const a = titleTokens[i - 1], b = titleTokens[i];
    if (a !== b) titleBigrams.add(a + ' ' + b);
  }
  const titleSet = new Set(titleTokens.map(stem));
  const descSet = new Set([...words(description)].map(([k]) => k));
  const titleWords = words(title);
  return {
    id: row.id, row, event, title, description, host, section, segments,
    terms, raw, specs, titleSet, descSet, titleWords, titleBigrams,
    titleVector: encode?.(title), fullVector: encode?.([title, description].filter(Boolean).join(' ')),
    time: row.time ?? 0, day: row.day ?? '',
  };
}

// Similarity between two candidate pages, 0..~2.
function affinity(a, b, encode) {
  let score = 0;
  let anchor = false;
  // Shared specific words. A word that is salient in both titles is strongest.
  for (const key of a.titleSet) {
    if (!b.titleSet.has(key)) continue;
    const wa = a.terms.get(key) ?? 0, wb = b.terms.get(key) ?? 0;
    if (!wa || !wb) continue;
    const spec = Math.min(a.specs.get(key) ?? 0, b.specs.get(key) ?? 0);
    if (spec < 0.3) continue;
    score += Math.min(wa, wb) * 0.2;
    if (spec >= 0.55) anchor = true;
  }
  for (const key of a.descSet) {
    if (!b.descSet.has(key) || (a.titleSet.has(key) && b.titleSet.has(key))) continue;
    const wa = a.terms.get(key) ?? 0, wb = b.terms.get(key) ?? 0;
    if (!wa || !wb) continue;
    const spec = Math.min(a.specs.get(key) ?? 0, b.specs.get(key) ?? 0);
    if (spec < 0.35) continue;
    score += Math.min(wa, wb) * 0.09;
    if (spec >= 0.7) anchor = true;
  }
  // Shared adjacent words in titles keep names and phrases together.
  let bigramHits = 0;
  for (const phrase of a.titleBigrams) {
    if (!b.titleBigrams.has(phrase)) continue;
    const parts = phrase.split(' ').map(p => specificity(encode, p));
    const weight = Math.min(...parts);
    if (weight < 0.25) continue;
    score += 0.24 * weight;
    if (weight >= 0.45) anchor = true;
    if (++bigramHits >= 2) break;
  }
  // Same site section: pages under one section are usually one activity.
  if (a.host && a.host === b.host) {
    if (a.section && a.section === b.section) { score += 0.30; anchor = true; }
    else score += 0.05;
  } else if (a.host && b.host && (a.host.endsWith('.' + b.host) || b.host.endsWith('.' + a.host))) {
    score += 0.08;
  }
  // Semantic text similarity is a supporting signal, not a verdict.
  if (encode) {
    const sim = Math.max(
      similarity(a.fullVector, b.fullVector),
      similarity(a.titleVector, b.titleVector) * 0.92,
    );
    const support = Math.min(0.28, Math.max(0, sim - 0.18) * (anchor ? 0.52 : 0.1));
    score += support;
  }
  // Visits close in time are more likely one stretch of work.
  if (a.time && b.time) {
    const gap = Math.abs(a.time - b.time);
    if (gap <= 6 * 3600000) score += 0.03;
    else if (gap <= 24 * 3600000) score += 0.015;
  }
  return score;
}

function clusterName(members, encode) {
  const texts = members.map(m => m.title);
  const casing = casingFrom(texts);
  for (const [k, v] of display) if (!casing.has(k)) casing.set(k, v);
  // A repeated phrase across titles names the topic best.
  const bigrams = new Map();
  for (const m of members) {
    for (const phrase of m.titleBigrams) {
      if (!bigrams.has(phrase)) bigrams.set(phrase, new Set());
      bigrams.get(phrase).add(m.id);
    }
  }
  // A phrase must cover more than half of the group. A two-of-four phrase
  // would name a mixed group after a minority of its pages.
  const rankedBigrams = [...bigrams].filter(([, ids]) => ids.size >= Math.max(2, Math.floor(members.length / 2) + 1))
    .map(([phrase, ids]) => ({
      phrase, count: ids.size,
      weight: phrase.split(' ').reduce((s, p) => s + specificity(encode, p), 0),
    })).sort((a, b) => b.count - a.count || b.weight - a.weight || a.phrase.localeCompare(b.phrase));
  if (rankedBigrams.length && rankedBigrams[0].weight >= 0.55) {
    const [first, second] = rankedBigrams[0].phrase.split(' ');
    const rawFirst = casing.get(first) ?? first;
    const rawSecond = casing.get(second) ?? second;
    return titleCase(rawFirst + ' ' + rawSecond, casing).replace(/\bcom\b/i, '').trim();
  }
  // Otherwise use the specific words present in several titles.
  const stems = new Map();
  for (const m of members) {
    for (const [key, word] of m.titleWords) {
      if (!stems.has(key)) stems.set(key, { word, count: 0, weight: specificity(encode, word) });
      stems.get(key).count++;
    }
  }
  const need = Math.max(2, Math.ceil(members.length * 0.5));
  const top = [...stems.values()].filter(s => s.count >= need && s.weight >= 0.3)
    .sort((a, b) => b.count - a.count || b.weight - a.weight || a.word.localeCompare(b.word));
  if (top.length) {
    const phrase = top.slice(0, top[0].count >= members.length ? 2 : 1).map(s => s.word).join(' ');
    return titleCase(phrase, casing);
  }
  // Fall back to the first descriptive title without the site suffix.
  const first = members.find(m => m.title)?.title ?? 'Related pages';
  return titleCase(first.split(/\s+[|–—]\s+|:\s+/)[0].slice(0, 60), casing);
}

export const _internals = { build, affinity, clusterName };

// rows: normalized rows from projects.mjs. known: event map. encode: optional.
export function clusterTopics(rows, known, encode) {
  const candidates = [];
  for (const row of rows) {
    const event = known.get(row.id);
    if (!event || event.query || event.failed) continue;
    const title = event.pageTitle || event.title || '';
    if (!title || title.length < 3) continue;
    // A Wikipedia page can support a topic when its title names a focused,
    // multi-word subject. A broad single-word overview ("SQLite — Wikipedia")
    // is a detour, not evidence for one thread.
    if (/wikipedia/i.test(row.host ?? '') || /wikipedia/i.test(row.phrase ?? '')) {
      if (rawTokens(title.replace(/\bwikipedia\b/gi, '')).length < 2) continue;
    }
    if (/^google search/i.test(title)) continue;
    candidates.push(build(row, event, encode));
  }
  if (candidates.length < 2) return [];
  const linked = (a, b) => affinity(a, b, encode);
  const clusters = candidates.map((item, i) => ({ members: [item], index: i }));
  const n = clusters.length;
  if (n < 2) return [];

  const THRESHOLD = 0.38;
  const RESCUE = 0.28;

  // Initial average affinity between clusters.
  const avg = new Map();
  const key = (a, b) => a < b ? a + ':' + b : b + ':' + a;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    avg.set(key(i, j), linked(clusters[i].members[0], clusters[j].members[0]));
  }
  let active = clusters.map(c => c.index);

  // Greedy best-first average linkage.
  while (true) {
    let best = null, bestScore = THRESHOLD;
    for (let x = 0; x < active.length; x++) for (let y = x + 1; y < active.length; y++) {
      const a = active[x], b = active[y];
      const score = avg.get(key(a, b)) ?? 0;
      if (score >= bestScore && (!best || score > bestScore + 1e-9)) { best = [a, b]; bestScore = score; }
    }
    if (!best) break;
    const [a, b] = best;
    const ca = clusters[a], cb = clusters[b];
    const sizeA = ca.members.length, sizeB = cb.members.length;
    ca.members = [...ca.members, ...cb.members];
    active = active.filter(x => x !== b);
    for (const other of active) {
      if (other === a) continue;
      const oldA = avg.get(key(a, other)) ?? 0, oldB = avg.get(key(b, other)) ?? 0;
      avg.set(key(a, other), (oldA * sizeA + oldB * sizeB) / (sizeA + sizeB));
    }
  }

  // Attach a lone visit with clear evidence to the single best cluster.
  for (const c of active) {
    if (clusters[c].members.length > 1) continue;
    const member = clusters[c].members[0];
    const options = active.filter(o => o !== c && clusters[o].members.length >= 2)
      .map(o => ({
        o,
        score: clusters[o].members.reduce((s, m) => s + linked(member, m), 0) / clusters[o].members.length,
      })).sort((a, b) => b.score - a.score);
    if (options.length && options[0].score >= RESCUE && (!options[1] || options[0].score - options[1].score >= 0.05)) {
      clusters[options[0].o].members.push(member);
      clusters[c].members = [];
    }
  }

  // Separate clusters can still share one strong subject term across
  // institutions (for example "transfer" across several college pages).
  // Merge such clusters when a specific title term appears on both sides and
  // covers at least half of their combined members, leaving detours outside.
  let merged = true;
  while (merged) {
    merged = false;
    const live = active.filter(x => clusters[x].members.length);
    let best = null;
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const ca = clusters[live[i]], cb = clusters[live[j]];
      const combined = [...ca.members, ...cb.members];
      if (combined.length < 3) continue;
      const counts = new Map();
      for (const m of combined) for (const key of m.titleSet) counts.set(key, (counts.get(key) ?? 0) + 1);
      const need = Math.max(2, Math.ceil(combined.length * 0.5));
      const shared = [...counts].filter(([key, count]) => {
        if (count < need || specificity(encode, key) < 0.55 || isAmbiguous(key)) return false;
        return ca.members.some(m => m.titleSet.has(key)) && cb.members.some(m => m.titleSet.has(key));
      }).sort((a, b) => b[1] - a[1] || specificity(encode, b[0]) - specificity(encode, a[0]));
      if (shared.length && (!best || shared[0][1] > best.count)) best = { a: live[i], b: live[j], count: shared[0][1] };
    }
    if (!best) break;
    clusters[best.a].members = [...clusters[best.a].members, ...clusters[best.b].members];
    clusters[best.b].members = [];
    active = active.filter(x => x !== best.b);
    merged = true;
  }

  const out = [];
  for (const c of active) {
    const members = clusters[c].members;
    if (members.length < 2) continue;
    if (members.every(m => !m.row.key)) continue;
    const ordered = [...members].sort((a, b) => b.time - a.time);
    const title = clusterName(members, encode);
    const days = [...new Set(members.map(m => m.day).filter(Boolean))].sort();
    out.push({
      id: 'cluster-' + members.slice().sort((a, b) => a.id.localeCompare(b.id))[0].id,
      title: title || 'Related pages',
      kind: 'topic',
      sourceIds: ordered.map(m => m.id),
      options: [],
      sections: [],
      days,
      lastSeen: Math.max(...members.map(m => m.time)),
      reason: 'Grouped by recurring terms and topics in saved titles and addresses.',
      nextQuestion: null,
    });
  }
  return out;
}

function featuresFor(project, known, encode) {
  const out = [];
  for (const id of project.sourceIds ?? []) {
    const e = known.get(id);
    if (!e) continue;
    const url = e.reopenUrl || e.url;
    if (!url) continue;
    let host = '', segments = [];
    try {
      const u = new URL(url);
      host = u.hostname;
      segments = u.pathname.split('/').filter(Boolean).map(s => s.replace(/\.(?:html?|php|aspx?|pdf|md)$/i, '').replace(/[-_+.]/g, ' '));
    } catch { continue; }
    out.push(build({ id, host, segments, time: e.time ?? 0, day: '', key: e.url || url, phrase: e.pageTitle || e.title || '' }, e, encode));
  }
  return out;
}

// Merge projects that are two halves of one topic. Only automatic topic,
// research-without-search and phrase projects take part. Every cross pair
// must be at least moderately related and the average must be strong.
export function mergeFragmentProjects(projects, known, encode) {
  const eligible = p => p && Array.isArray(p.sourceIds) && p.sourceIds.length >= 2 && (
    p.kind === 'topic' || (p.kind === 'research-memory' && !p.searchCount && !p.fixed) ||
    (p.kind === 'collection' && /^topic-/.test(p.id))
  );
  const cache = new Map();
  const features = p => {
    if (!cache.has(p)) cache.set(p, featuresFor(p, known, encode));
    return cache.get(p);
  };
  let changed = true;
  while (changed) {
    changed = false;
    const list = projects.filter(eligible);
    let best = null;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const fa = features(list[i]), fb = features(list[j]);
      if (!fa.length || !fb.length) continue;
      let sum = 0, close = 0, count = 0;
      for (const a of fa) for (const b of fb) {
        const value = affinity(a, b, encode);
        sum += value; count++;
        if (value >= 0.3) close++;
      }
      const avg = sum / count;
      if (avg >= 0.45 && close / count >= 0.4 && (!best || avg > best.avg)) best = { a: list[i], b: list[j], avg };
    }
    if (!best) break;
    const { a, b } = best;
    // Keep the richer research record, then the larger page set. This keeps a
    // search-backed recap when a direct-only cluster joins its topic.
    const depth = p => (p.kind === 'research-memory' ? 4 : 0) + (p.recap ? 2 : 0) +
      (p.nextQuestion?.text || p.recap?.question ? 1 : 0) +
      (p.recap?.found?.length ?? 0) + (p.recap?.goal ? 1 : 0);
    const depthA = depth(a), depthB = depth(b);
    const keep = depthA !== depthB ? (depthA > depthB ? a : b) :
      (a.sourceIds.length >= b.sourceIds.length ? a : b);
    const drop = keep === a ? b : a;
    const dropId = drop.id, keepId = keep.id;
    keep.sourceIds = [...new Set([...keep.sourceIds, ...drop.sourceIds])]
      .sort((x, y) => (known.get(y)?.time ?? 0) - (known.get(x)?.time ?? 0));
    keep.days = [...new Set([...(keep.days ?? []), ...(drop.days ?? [])])].sort();
    keep.lastSeen = Math.max(keep.lastSeen ?? 0, drop.lastSeen ?? 0);
    keep.researched = Math.max(keep.researched ?? 0, drop.researched ?? 0);
    // Combine every section, including when one side has no sections yet.
    const sections = [...(keep.sections ?? []), ...(drop.sections ?? [])];
    if (sections.length) {
      const seen = new Set();
      keep.sections = sections.filter(s => {
        const key = (s?.id ?? '') + '|' + (s?.title ?? '');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (!keep.nextQuestion?.text && drop.nextQuestion?.text) {
      keep.nextQuestion = structuredClone(drop.nextQuestion);
    }
    if (!keep.goal && drop.goal) keep.goal = drop.goal;
    if (drop.sources?.length) keep.sources = [...new Set([...(keep.sources ?? []), ...drop.sources])];
    if (drop.facts?.length) {
      const facts = [...(keep.facts ?? [])];
      const seenFacts = new Set(facts.map(f => f?.text ?? ''));
      for (const f of drop.facts) {
        if (!f || seenFacts.has(f.text ?? '')) continue;
        seenFacts.add(f.text ?? '');
        facts.push(structuredClone(f));
      }
      if (facts.length) keep.facts = facts.slice(0, 50);
    }
    if (!keep.recap && drop.recap) keep.recap = structuredClone(drop.recap);
    else if (keep.recap && drop.recap) {
      const merged = { ...keep.recap };
      for (const key of ['goal', 'question', 'status', 'statusText', 'shift', 'questionWhy']) {
        if ((merged[key] === undefined || merged[key] === null || merged[key] === '') && drop.recap[key]) {
          merged[key] = drop.recap[key];
        }
      }
      const found = Array.isArray(merged.found) ? [...merged.found] : [];
      const foundKey = f => typeof f === 'string' ? f.trim() : (f?.text ?? '').trim() || JSON.stringify(f);
      const seenFound = new Set(found.map(foundKey));
      for (const f of drop.recap.found ?? []) {
        const key = foundKey(f);
        if (!key || seenFound.has(key)) continue;
        seenFound.add(key);
        found.push(structuredClone(f));
      }
      if (found.length) merged.found = found.slice(0, 50);
      const recapOptions = Array.isArray(merged.options) ? [...merged.options] : [];
      const seenRecapOptions = new Set(recapOptions.map(o => JSON.stringify(o)));
      for (const o of drop.recap.options ?? []) {
        const key = JSON.stringify(o);
        if (seenRecapOptions.has(key)) continue;
        seenRecapOptions.add(key);
        recapOptions.push(structuredClone(o));
      }
      if (recapOptions.length) merged.options = recapOptions.slice(0, 50);
      // Merge extra connections, but never point at the project we absorb.
      const other = Array.isArray(merged.connections) ? [...merged.connections] : [];
      const seen = new Set(other.map(c => typeof c === 'string' ? c : c?.text ?? ''));
      for (const c of drop.recap.connections ?? []) {
        const text = typeof c === 'string' ? c : c?.text ?? '';
        if (text && !seen.has(text)) { other.push(structuredClone(c)); seen.add(text); }
      }
      merged.connections = other.slice(0, 3);
      keep.recap = merged;
    }
    if (keep.recap?.connections?.length) {
      keep.recap.connections = keep.recap.connections.filter(c =>
        !(c && typeof c === 'object' && (c.other === keepId || c.other === dropId)));
    }
    if (!keep.reason && drop.reason) keep.reason = drop.reason;
    const optionKey = o => Array.isArray(o) ? String(o[0]) : String(o?.id ?? JSON.stringify(o));
    if (drop.options?.length) {
      const options = [...(keep.options ?? [])];
      const seenOptions = new Set(options.map(optionKey));
      for (const o of drop.options) {
        const key = optionKey(o);
        if (seenOptions.has(key)) continue;
        seenOptions.add(key);
        options.push(structuredClone(o));
      }
      keep.options = options.slice(0, 50);
    }
    // Any connection held by another project now points at the merged record.
    // A connection from the merged record to itself is removed.
    for (const p of projects) {
      if (p === drop || !p.recap?.connections?.length) continue;
      const seen = new Set();
      if (p !== keep) {
        for (const c of p.recap.connections) {
          if (c && typeof c === 'object' && c.other && c.other !== dropId) seen.add('other|' + c.other);
        }
      }
      p.recap.connections = p.recap.connections.flatMap(c => {
        if (!c || typeof c !== 'object' || c.other !== dropId) return [c];
        if (p === keep) return [];
        const key = 'other|' + keepId;
        if (seen.has(key)) return [];
        seen.add(key);
        return [{ ...c, other: keepId }];
      });
    }
    const combined = featuresFor(keep, known, encode);
    const name = clusterName(combined, encode);
    if (drop.titleFixed && !keep.titleFixed && !keep.fixed) { keep.title = drop.title; keep.titleFixed = true; }
    if (name && name !== 'Related pages' && !keep.fixed && !keep.titleFixed) keep.title = name;
    projects.splice(projects.indexOf(drop), 1);
    cache.delete(a); cache.delete(b);
    changed = true;
  }
  // Connection targets are project IDs at this stage. Drop targets that no
  // longer exist and self-targets so later remapping only sees valid groups.
  const projectIds = new Set(projects.map(p => p.id));
  for (const p of projects) {
    if (!Array.isArray(p.recap?.connections)) continue;
    p.recap.connections = p.recap.connections.map(c => {
      if (!c || typeof c !== 'object' || c.other === undefined) return c;
      if (typeof c.other === 'string' && c.other !== p.id && projectIds.has(c.other)) return c;
      const copy = { ...c };
      delete copy.other;
      return copy;
    });
  }
  return projects;
}
