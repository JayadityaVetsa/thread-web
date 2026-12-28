export const EVENT_LIMIT = 2000;
// Long enough to come back weeks later. Settings can shorten it.
export const DEFAULT_DAYS = 90;
export const MAX_AGE_MS = DEFAULT_DAYS * 86400000;
const privateHost = /(?:^|\.)(?:accounts?|auth|sso|login|signin|mail|webmail|outlook|teams|slack|discord|chat|chatgpt|claude|gemini|copilot|grok|perplexity|messenger|whatsapp|telegram|signal|bank|banking|chase|wellsfargo|bankofamerica|capitalone|paypal|venmo|robinhood|coinbase|fidelity|schwab|health|healthcare|mychart|patient|epic|insurance|healthgrades|mayoclinic|webmd|plannedparenthood|notion|dropbox|okta|onelogin|onedrive|sharepoint|icloud|proton|vault|intranet|portal|admin)(?:\.|$)/i;
const privateProvider = /(?:^|\.)(?:(?:drive|docs|calendar|contacts|myaccount|photos)\.google\.com|login\.microsoftonline\.com|my\.utexas\.edu|canvas\.utexas\.edu|x\.com|twitter\.com|facebook\.com|instagram\.com)(?:\.|$)/i;
const privatePath = /(?:^|[\W_])(?:login|log[-_]?in|log[-_]?out|signin|sign[-_]?in|signup|register|sso|oauth2?|auth|account|profile|settings|checkout|payment|billing|order|orders|prescription|patient|insurance|health|medical|password|reset|personal|wallet|balances?|transactions?|verify|verification|token|secret|invite|invitation|private|messages?|inbox|mail|chat|dm|admin|dashboard|callback|users?)(?:[\W_]|$)/i;
// One of these means the page is about a person's own affairs.
const personal=/(?:^|[-_])(?:my|your|results?|records?|appointments?|claims?|history|visits?|tests?|confirmation|status|policy|forms?|summary|requests?|refills?|customer|statement|invoice|receipt)(?:[-_]|$)/i;
// A readable article slug ("knee-pain-running") names a topic. An account screen
// uses a short name ("order-history"). Only a slug this long is a public title.
// "How to choose" or "guide" reads as an article. Without such a word, only
// broad topics (health, insurance) pass, never accounts, orders or patients.
const grammar=/(?:^|[-_])(?:how|what|why|when|which|best|guide|vs|tips|ways|explained|should|does)(?:[-_]|$)/i;
const topical=/(?:^|[\W_])(?:health|medical|insurance|personal|chat|mail|users?)(?=[\W_]|$)/gi;
const articleSlug=(segment,least=4)=>{
  if(personal.test(segment)||/(?:^|[-_])\d{5,}/.test(segment))return false;
  if(!grammar.test(segment)&&privatePath.test(segment.replace(topical,'-')))return false;
  const parts=segment.replace(/\.(?:html?|php|aspx?)$/i,'').split(/[-_]/).filter(Boolean);
  return parts.length>=least&&parts.filter(p=>/^[a-z]{2,22}$/i.test(p)).length>=least&&parts.every((p,i)=>p.length<=22&&(i===parts.length-1||!/\d{7,}/.test(p)));
};
// Words for signing in, paying and private messages stay blocked everywhere.
const credential=/(?:^|[\W_])(?:login|log[-_]?in|log[-_]?out|signin|sign[-_]?in|signup|sso|oauth2?|token|secret|invite|invitation|callback|checkout|inbox|wallet|password[-_]?reset|reset[-_]?password)(?:[\W_]|$)/i;
// A newspaper section can be called Health. A patient record can't.
const section=/^(?:health(?:[-_][a-z]+){0,3}|[a-z]+[-_]health|medical[-_][a-z]+|insurance|personal[-_]finance|users?[-_]guide)$/i;
export function privateAddressPath(path){
  if(!privatePath.test(path))return false;
  if(credential.test(path))return true;
  const segments=path.split('/').filter(Boolean),
    article=segments.some(s=>articleSlug(s,grammar.test(s)||segments.some(x=>/^health[-_][a-z]/i.test(x))?3:/[a-z]\d{8,}$/i.test(s)?4:5))&&!segments.some(s=>personal.test(s));
  return segments.some(s=>privatePath.test(s)&&!articleSlug(s)&&!(article&&section.test(s)));
}
// Normalize one user-supplied site to a bare host name. Accept URLs, paths
// and a leading www. so that one rule covers the whole site. Return '' when
// the input is not a public domain name.
export function normalizeHost(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim().toLowerCase();
  if (!text) return '';
  let host = '';
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(text)) {
    try {
      const u = new URL(text);
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return '';
      host = u.hostname;
    } catch { return ''; }
  } else {
    if (text.includes('@')) return '';
    const first = text.split(/[/?#]/)[0];
    host = first.replace(/:\d+$/, '');
  }
  host = host.replace(/^\*\./, '').replace(/\.$/, '').replace(/^www\./, '');
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  if (!host || host.length > 253 || !new RegExp('^(?:' + label + '\\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$').test(host)) return '';
  return host;
}
export function exclusions(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  for (const value of input) {
    const host = normalizeHost(value);
    if (!host || seen.has(host)) continue;
    seen.add(host);
    out.push(host);
    if (out.length >= 100) break;
  }
  return out;
}
export function excluded(url, hosts) {
  const name = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  return (Array.isArray(hosts) ? hosts : []).some(raw => {
    const host = normalizeHost(raw) || String(raw ?? '').trim().toLowerCase();
    return host && (name === host || name.endsWith('.'+host));
  });
}
function stripTracking(u){
  for(const key of [...u.searchParams.keys()]){
    if(/^(utm_[a-z0-9_]+|srsltid|gclid|fbclid|msclkid|dclid|mc_eid|mc_cid|gbraid|wbraid)$/i.test(key))u.searchParams.delete(key);
  }
}
// A few public sites keep the page's identity in one well-known parameter.
function publicParameter(u){
  const one=[...u.searchParams.keys()].length===1&&!u.hash;
  if(/(?:^|\.)youtube\.com$/.test(u.hostname)&&u.pathname==='/watch'&&/^[\w-]{11}$/.test(u.searchParams.get('v')??'')){
    // Drop playlist, time and sharing details. The video is the page.
    return '?v='+u.searchParams.get('v');
  }
  if(one&&u.hostname==='news.ycombinator.com'&&u.pathname==='/item'&&/^\?id=\d{1,10}$/.test(u.search))return u.search;
  return one&&/^\?(?:page|p)=\d{1,5}$/.test(u.search)?u.search:'';
}
export function isInterstitial(title){
  const t=String(title??'').trim();
  return /^(?:just a moment|checking your browser(?: before accessing .+)?|verify (?:that )?you are human|attention required!?\s*\|\s*cloudflare|performing security verification|access denied|403 forbidden|page not found)[.!…\s]*$/i.test(t);
}
export function sanitizeProjectUrl(raw, hosts = []) {
  try {
    const u = new URL(raw);
    if (!['https:','http:'].includes(u.protocol) || u.username || u.password || u.port) return null;
    const name = u.hostname, path = decodeURIComponent(u.pathname);
    if (!name.includes('.') || /\.$|\.(?:local|internal|localhost|onion|lan|corp)$/.test(name) || /^(?:\d+\.){3}\d+$/.test(name)) return null;
    const transactionDoc=/^(www\.)?sqlite\.org$/.test(name)&&path==='/lang_transaction.html';
    // A named reference topic ending in "_settings" is distinct from a settings screen.
    const screened=/^docs\./i.test(name)||/^\/docs\//i.test(path)
      ?path.replace(/(\/(?:concepts|reference|api)\/[a-z][\w-]*_)settings(?=\/?$)/i,'$1topic'):path;
    if (privateHost.test(name) || privateProvider.test(name) || excluded(u.href,hosts) || (!transactionDoc&&privateAddressPath(screened)) || path.length > 230) return null;
    // Path slugs can contain personal identifiers or escaping designed to hide them.
    if (!/^[a-zA-Z0-9/_.~+()-]*$/.test(path) || u.pathname !== path || /[a-f0-9]{24,}|[a-zA-Z0-9]{40,}/.test(path)) return null;
    // Long, readable product and article slugs used to trip the token filter.
    for(const [segment] of path.matchAll(/[a-zA-Z0-9_-]{40,}/g)){
      if(segment.split(/[-_]/).some(part=>part.length>22) ||
        segment.split(/[-_]/).filter(part=>/^[a-zA-Z]{3,}$/.test(part)).length<3)return null;
    }
    if(/\/(?:cdn-cgi|captcha|blocked|access[-_]denied|challenge|sorry)(?:[/.]|$)/i.test(path))return null;
    // Never capture a raw query, fragment, DOM, tab title or referrer. Opaque addresses
    // provide at most a generic label, and are never focus/reopen verified by partial URL.
    stripTracking(u);
    const known=publicParameter(u);
    if(known){
      const url=u.origin+u.pathname;
      return {url,reopenUrl:url+known,exactKind:'Page',title:name.replace(/^www\./,'')};
    }
    if (u.search || u.hash || /(^|\.)google\.[a-z.]+$/.test(name) && /^\/(?:search|webhp)?$/.test(path)) {
      const isSearch = /(^|\.)google\.[a-z.]+$/.test(name) && /^\/(?:search|webhp)?$/.test(path);
      return {url:u.origin+(isSearch?'/search':'/'),reopenUrl:null,
        redactionReason:isSearch?'Search terms were withheld by your capture settings or the sensitive text filter.':
          u.search?'Privacy filter withheld unrecognized URL parameters.':'Privacy filter withheld the link fragment.',
        title:isSearch?'Google search (query not saved)':name+' (address not saved)'};
    }
    const url = u.origin+u.pathname;
    const slug = path.split('/').filter(Boolean).at(-1)?.replace(/\.(?:html?|php|aspx?|pdf|md)$/i,'').replace(/[_+-]+/g,' ').trim();
    return {url,reopenUrl:url,title: slug || name};
  } catch {return null;}
}
// Called only on a deliberate request for a live visit. Never generalize this
// to arbitrary parameters, text fragments, or a host-only fallback link.
export function reviewableAddress(raw,hosts=[]){
  const redacted=sanitizeProjectUrl(raw,hosts);
  if(!redacted || redacted.reopenUrl)return null;
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.href!==raw)return null;
  const base=sanitizeProjectUrl(u.origin+u.pathname,hosts);
  if(!base?.reopenUrl)return null;
  const doc=/^(?:(?:www\.)?sqlite\.org|docs\.python\.org|developer\.mozilla\.org|docs\.scipy\.org|[a-z0-9-]+\.readthedocs\.io)$/.test(u.hostname);
  if(doc && !u.search && /^#[a-z][\w.-]{0,70}$/i.test(u.hash) && !privatePath.test(u.hash))
    return {...base,reopenUrl:raw,title:base.title+' · '+u.hash.slice(1),exactKind:'Section'};
  if(/^\/products\/[\w-]+\/?$/.test(u.pathname) && !u.hash && /^\?variant=\d{1,18}$/.test(u.search))
    return {...base,reopenUrl:raw,title:base.title+' · Variant '+u.search.slice(9),exactKind:'Variant'};
  return null;
}
// Rich capture is a separate opt-in. Never generalize Google query access to
// other hosts, nested redirects, or arbitrary parameters on a results page.
const google=/^(?:www\.)?google\.(?:com|net|org|cat|gal|[a-z]{2}|(?:com|co)\.[a-z]{2})$/i;
export function cleanText(value,limit=180){
  const text=String(value??'').replace(/\s+/g,' ').trim();
  if(!text||/https?:\/\/|@|(?:\d[\s-]?){10,}|[a-z\d_-]{32,}|\b(?:otp|password|api key|access token|verification code|recovery phrase|social security)\b/i.test(text))return '';
  return text.slice(0,limit);
}
export function researchAddress(raw,hosts=[]){
  const base=sanitizeProjectUrl(raw,hosts);
  if(!base)return null;
  const u=new URL(raw);
  const publicThread=/^forums?\./i.test(u.hostname)&&/^\/threads\/[a-z0-9-]+\.\d+\/?$/i.test(u.pathname);
  if(/(^|\.)(?:poe|deepseek|grok|character|meta|mistral|you|pi|qwen|notebooklm|aistudio|huggingchat)\./i.test(u.hostname)||
    !publicThread&&/\/(?:chat|chats|conversation|conversations|assistant|messages|threads)(?:\/|$)/i.test(u.pathname))return null;
  if(u.protocol!=='https:')return {...base,rich:true};
  if(google.test(u.hostname)&&u.pathname==='/search'){
    const queries=u.searchParams.getAll('q');
    const query=queries.length===1&&queries[0].length<=240&&cleanText(queries[0],240);
    if(!query)return base;
    const url=u.origin+'/search?'+new URLSearchParams({q:query});
    return {url,reopenUrl:url,title:query,query,rich:true,basic:base};
  }
  if(base.reopenUrl)return {...base,rich:true};
  // Strip only known advertising fields. An unknown parameter can change
  // identity or hold private data. Leave those addresses redacted.
  stripTracking(u);
  if(u.search&&!/^\?variant=\d{1,18}$/.test(u.search))return base;
  if(u.hash&&(!/^#[a-z][\w.-]{0,64}$/i.test(u.hash)||privatePath.test(u.hash)||!cleanText(u.hash)))return base;
  const safe=sanitizeProjectUrl(u.origin+u.pathname,hosts);
  if(!safe?.reopenUrl)return base;
  return {...safe,reopenUrl:u.href,exactKind:u.hash?'Section':u.search?'Variant':'Clean link',rich:true,basic:base};
}
export function forgetResearch(event){
  if(!event||typeof event!=='object')return event;
  let search=!!event.query;
  if(!search){try{const u=new URL(event.reopenUrl||event.url||'');search=/(^|\.)google\.[a-z.]+$/i.test(u.hostname)&&u.pathname==='/search'&&u.searchParams.has('q')}catch{}}
  if(search)return null;
  if(!event.rich&&event.exactKind!=='Section'&&event.exactKind!=='Variant'&&!event.basic)return event;
  const base=sanitizeProjectUrl(event.url||event.reopenUrl,[]);
  if(!base?.reopenUrl)return null;
  const {rich,basic,query,pageTitle,description,headings,activeMs,switches,exactKind,...rest}=event;
  return {...rest,...base,pageTitle:cleanText(pageTitle??'',180)||base.title,...(event.failed?{reopenUrl:null}:{})};
}
// Visits someone named, noted, moved or decided on stay until they delete
// them. Only untouched visits follow the retention period and the size limit.
export const RETENTION_DAYS=[1,3,7,14,30,90];
export function keptIds(corrections){
  const {assignments={},notes={}}=corrections??{};
  // A page moved out of every project was still moved by hand.
  return new Set([...Object.keys(notes),...Object.keys(assignments)]);
}
export function retain(events,now,days=DEFAULT_DAYS,keep=new Set()) {
  const age=RETENTION_DAYS.includes(days)?days*86400000:MAX_AGE_MS;
  const fresh=events.filter(event=>!keep.has(event.id)&&Number.isFinite(event.time)&&event.time>=now-age).slice(-EVENT_LIMIT);
  const ids=new Set([...fresh.map(event=>event.id),...keep]);
  return events.filter(event=>ids.has(event.id)&&Number.isFinite(event.time)).map(event=>{
    const keptEvent={...event};
    for(const field of ['sameTabParentId','linkParentId']){
      if(!ids.has(event[field]))delete keptEvent[field];
    }
    return keptEvent;
  });
}
// Say which rule kept a page out, without keeping anything about the page.
export function withheldRule(raw,hosts=[]){
  try{
    const u=new URL(raw);
    if(!/^https?:$/.test(u.protocol))return null;
    if(excluded(u.href,hosts))return 'excluded';
    const path=decodeURIComponent(u.pathname);
    if(/(?:^|\.)(?:health|healthcare|mychart|patient|healthgrades|mayoclinic|webmd|plannedparenthood)\./i.test(u.hostname+'.')||
      privateAddressPath(path)&&/health|medical|patient|prescription/i.test(path))return 'health';
    if(privateHost.test(u.hostname)||privateProvider.test(u.hostname)||privateAddressPath(path))return 'account';
    return 'address';
  }catch{return null;}
}
