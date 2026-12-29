import { MAP_LIMITS } from './limits.mjs';
export const EVENT_LIMIT = 2000;
// Long enough to come back weeks later. Settings can shorten it.
export const DEFAULT_DAYS = 90;
export const MAX_AGE_MS = DEFAULT_DAYS * 86400000;
// Split camelCase, letter-digit, hyphen, and underscore forms into words so
// private names cannot hide behind separators or digits.
const splitWords = value => String(value ?? '')
  .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
  .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
  .replace(/([\p{L}])(\p{N})/gu, '$1 $2')
  .replace(/(\p{N})([\p{L}])/gu, '$1 $2')
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(token => token.toLowerCase());
const privateHostLabels = new Set((
  'accounts account profiles profile myaccount myprofile userprofile accountlogin userlogin accountsettings usersettings '+
  'billingdetails paymentmethods orderhistory customerportal employeeportal billingportal payrollportal ordersportal '+
  'hrportal accountportal userportal memberportal clientportal adminportal dashboard dash console '+
  'auth sso login signin mail webmail outlook gmail googlemail hotmail aol '+
  'teams slack discord chat chatgpt claude gemini copilot grok perplexity messenger whatsapp telegram signal '+
  'bank banks banking mybank chase wellsfargo bankofamerica capitalone paypal venmo robinhood coinbase fidelity schwab '+
  'health healthcare mychart patient epic insurance healthgrades mayoclinic webmd plannedparenthood '+
  'notion dropbox okta onelogin onedrive sharepoint icloud proton vault intranet portal admin billing payroll hr members vpn orders invoices'
).split(' '));
const restrictedHostTlds = new Set(['bank', 'insurance']);
// Croatian-language Wikimedia projects are public encyclopedia pages even
// though "hr" is also a private human-resources host label.
const publicHrHost = /^hr\.(?:m\.)?(?:wikipedia|wiktionary|wikibooks|wikinews|wikiquote|wikisource|wikiversity|wikivoyage|wikimedia)\.org$/i;
function privateHostMatch(name) {
  const host = String(name ?? '').toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  const labels = host.split('.');
  const tld = labels.at(-1);
  // Only explicitly sensitive restricted TLDs apply to the final label.
  if (restrictedHostTlds.has(tld)) return true;
  for (const label of labels.slice(0, -1)) {
    for (const token of splitWords(label)) {
      if (token === 'hr' && publicHrHost.test(host)) continue;
      if (privateHostLabels.has(token)) return true;
    }
  }
  return false;
}
const privateProvider = /(?:^|\.)(?:(?:drive|docs|calendar|contacts|myaccount|photos|pay|myactivity|takeout|passwords|one|keep|tasks|meet|messages|wallet|security|classroom|hangouts|script|timeline|analytics|ads|search|mybusiness|voice)\.google\.com|console\.firebase\.google\.com|console\.aws\.amazon\.com|console\.cloud\.google\.com|console\.cloudflare\.com|dashboard\.stripe\.com|dash\.cloudflare\.com|dashboard\.render\.com|app\.supabase\.com|my\.cigna\.com|my\.uhc\.com|my\.aetna\.com|my\.anthem\.com|my\.kaiserpermanente\.org|my\.humana\.com|cloud\.digitalocean\.com|app\.netlify\.com|login\.microsoftonline\.com|my\.utexas\.edu|canvas\.utexas\.edu|x\.com|twitter\.com|facebook\.com|instagram\.com)(?:\.|$)/i;
const privatePathToken = /^(?:login|logout|signin|signup|register|sso|oauth2?|auth(?:entication)?|accounts?|profiles?|settings|checkouts?|payments?|billing|orders?|prescriptions?|patients?|appointments?|claims?|invoices?|receipts?|statements?|banking|refills?|hospital|clinic|pharmacy|portals?|insurance|health|medical|password|reset|personal|wallet|balances?|transactions?|verify|verification|notifications?|token|secret|invite|invitation|private|messages?|inbox|mail|chat|dm|admin|dashboards?|callback|users?|(?:account|user)login|(?:account|user|customer|employee|billing|payroll|orders|hr|member|client|admin)portal|myaccount|myprofile|userprofile|accountsettings|usersettings|billingdetails|paymentmethods|orderhistory)$/;
const privatePairToken = /^(?:login|logout|signin|signup|oauth2?)$/;
function privatePathMatch(value) {
  const tokens = splitWords(value);
  if (tokens.some(token => privatePathToken.test(token))) return true;
  for (let i = 0; i + 1 < tokens.length; i++) {
    if (privatePairToken.test(tokens[i] + tokens[i + 1])) return true;
  }
  return false;
}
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
  if(!grammar.test(segment)&&privatePathMatch(segment.replace(topical,'-')))return false;
  const parts=segment.replace(/\.(?:html?|php|aspx?)$/i,'').split(/[-_]/).filter(Boolean);
  return parts.length>=least&&parts.filter(p=>/^[a-z]{2,22}$/i.test(p)).length>=least&&parts.every((p,i)=>p.length<=22&&(i===parts.length-1||!/\d{7,}/.test(p)));
};
// Credential actions stay blocked everywhere, including documentation contexts.
const credential=/(?:^|[\W_])(?:login|log[-_]?in|log[-_]?out|signin|sign[-_]?in|signup|sso|token|secret|invite|invitation|callback|inbox|wallet|password[-_]?reset|reset[-_]?password)(?:[\W_]|$)/i;
// A newspaper section can be called Health. A patient record can't.
const section=/^(?:health(?:[-_][a-z]+){0,3}|[a-z]+[-_]health|medical[-_][a-z]+|insurance|personal[-_]finance|users?[-_]guide)$/i;
// AI assistants hold private conversations, not research pages. Use exact
// domains so public hosts such as meta.stackexchange.com still work.
const aiAssistantHosts=new Set(['poe.com','deepseek.com','grok.com','character.ai','meta.ai','mistral.ai','you.com','pi.ai','qwen.ai','qwenlm.ai','notebooklm.google.com','aistudio.google.com','huggingchat.com','huggingchat.huggingface.co','phind.com','blackbox.ai']);
function isAiAssistantHost(hostname){
  const host=String(hostname??'').toLowerCase().replace(/\.$/,'');
  return [...aiAssistantHosts].some(domain=>host===domain||host.endsWith('.'+domain));
}
const aiAssistantWords = new Set(['chat','chats','conversation','conversations','assistant','messages','threads']);
function isAiAssistantPath(path){
  return String(path??'').split('/').filter(Boolean).some(segment=>{
    const tokens=splitWords(segment);
    return tokens.length>0&&aiAssistantWords.has(tokens[0]);
  });
}
const publicThreadPath=/(?:^|\/)(?:forums?\/)?threads\/[a-z0-9][a-z0-9-]*\.\d+\/?$/i;
const docChatTerm=/^(?:chats?|conversations?|messages?|assistant|threads?)(?:[-_].*)?$/i;
// Public documentation vocabulary, including topics inside hyphenated article slugs.
const docPublicTerm=/(?:^|[-_])(?:chats?|conversations?|messages?|messaging|assistant|threads?|settings|users?|auth(?:entication)?|oauth2?|accounts?|profiles?|payments?|billing|orders?|dashboards?|checkouts?)(?=[-_]|$)/i;
// Generic public anchors are safe to drop; named or sensitive fragments stay redacted.
const safePublicFragment=/^#(?:history|readme|comments|overview|introduction|examples?|usage|faq|details|top|contents|resources|summary|background|references?|see-also|further-reading|notes|installation|configuration|options|parameters|returns?|methods?|description|syntax|gallery|reviews?|specs?|specifications?|section|content)$/i;
const docSegment=/^(?:docs?|documentation|reference|manual|api-reference)$/i;
const publicContentSegment=/^(?:wiki|blogs?|articles?|news|stories|story|posts?|magazine|learn|academy|help|library|topics?)(?:[-_].*)?$/i;
const docFileExtension=/\.(?:x?html?|php|aspx?|md|rst|txt)$/i;
function isDocsHost(name){
  const host=String(name??'').toLowerCase().replace(/\.$/,'');
  return /^docs\./i.test(host)||host==='docs.python.org'||host==='developer.mozilla.org'||host==='docs.scipy.org'||host==='sqlite.org'||host==='www.sqlite.org'||/\.readthedocs\.io$/i.test(host);
}
function docTermMatch(segment,pattern=docChatTerm){
  return pattern.test(String(segment??'').replace(docFileExtension,''));
}
function isDocsContext(name,path){
  if(isDocsHost(name))return true;const segs=path.split('/').filter(Boolean);let seen=false;for(const s of segs){if(docSegment.test(s))seen=true;if(docTermMatch(s,docPublicTerm))return seen}return false
}
function screenedPath(name,path){
  return isDocsHost(name)||/^\/docs\//i.test(path)
    ?path.replace(/(\/(?:concepts|reference|api)\/[a-z][\w-]*_)settings(?=\/?$)/i,'$1topic'):path;
}
function privateRouteBlocked(segments,docsHost=false){
  let docsSeen=docsHost;
  for(let i=0;i<segments.length;i++){
    const s=segments[i];
    if(docSegment.test(s))docsSeen=true;
    if(docsSeen)continue;
    const publicContent=segments.slice(0,i).some(x=>publicContentSegment.test(x));
    if(!publicContent&&/^(?:bank|console)$/i.test(s))return true;
    if(/^(?:u|members?|people)$/i.test(s)){
      const next=segments[i+1];
      // A profile route needs an explicit public article signal. A long
      // hyphenated personal name is still a profile, not an article.
      const publicArticle=!!next&&grammar.test(next)&&articleSlug(next,3);
      if(next&&!publicArticle&&!publicContent)return true;
    }
  }
  return false;
}
// Host-specific profile, activity, and private-message routes that are not safe public pages.
function profileHostPath(name,path){
  const host=String(name??'').toLowerCase().replace(/^www\./,'');
  if((host==='linkedin.com'||host.endsWith('.linkedin.com'))&&/^\/(?:in|messaging|feed|pub)(?:\/|$)/i.test(path))return true;
  const on=domain=>host===domain||host.endsWith('.'+domain);
  if(on('youtube.com')&&/^\/feed\/(?:history|subscriptions|library)(?:\/|$)/i.test(path))return true;
  if(on('netflix.com')&&/^\/(?:viewingactivity|youraccount)(?:\/|$)/i.test(path))return true;
  if(on('amazon.com')&&/^\/gp\/history(?:\/|$)/i.test(path))return true;
  if(on('spotify.com')&&/^\/collection(?:\/|$)/i.test(path))return true;
  if(on('airbnb.com')&&/^\/(?:trips|wishlists)(?:\/|$)/i.test(path))return true;
  if(on('booking.com')&&/^\/mybookings(?:\.html?)?(?:\/|$)/i.test(path))return true;
  if(on('etsy.com')&&/^\/your\/favorites(?:\/|$)/i.test(path))return true;
  if(on('figma.com')&&/^\/files(?:\/|$)/i.test(path))return true;
  if(on('canva.com')&&/^\/folder(?:\/|$)/i.test(path))return true;
  return false;
}
export function privateAddressPath(path,docContext=false,docsHost=false){
  if(privateRouteBlocked(path.split('/').filter(Boolean),docsHost))return true;
  if(!privatePathMatch(path))return false;
  if(credential.test(path))return true;
  const segments=path.split('/').filter(Boolean);
  const article=segments.some(s=>articleSlug(s,grammar.test(s)||segments.some(x=>/^health[-_][a-z]/i.test(x))?3:/[a-z]\d{8,}$/i.test(s)?4:5))&&!segments.some(s=>personal.test(s));
  let docsSeen=docsHost||false;
  for(const s of segments){
    if(docSegment.test(s))docsSeen=true;
    if(/^~[A-Za-z0-9._-]+$/.test(s))continue;
    if(!privatePathMatch(s)||articleSlug(s)||(article&&section.test(s)))continue;
    if(docContext&&docsSeen&&docPublicTerm.test(s.replace(docFileExtension,''))&&!credential.test(s))continue;
    return true;
  }
  return false;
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
    if (!name.includes('.') || name.includes('_') || /\.$|\.(?:local|internal|localhost|localdomain|onion|lan|corp)$/.test(name) || /(?:^|\.)home\.arpa$/.test(name) || /^(?:\d+\.){3}\d+$/.test(name)) return null;
    const transactionDoc=/^(www\.)?sqlite\.org$/.test(name)&&path==='/lang_transaction.html';
    const docsHost=isDocsHost(name), docContext=isDocsContext(name,path);
    if(isAiAssistantHost(name)||(!docContext&&!publicThreadPath.test(path)&&isAiAssistantPath(path)))return null;
    // A named reference topic ending in "_settings" is distinct from a settings screen.
    const screened=screenedPath(name,path);
    if (privateHostMatch(name) || privateProvider.test(name) || profileHostPath(name,path) || excluded(u.href,hosts) || (!transactionDoc&&privateAddressPath(screened,docContext,docsHost)) || path.length > 230) return null;
    // Path slugs can contain personal identifiers or escaping designed to hide them.
    if (/(?:%2f|%5c|%0[0-9a-f]|%1[0-9a-f]|%7f)/i.test(u.pathname)) return null;
    if (/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\\]/.test(path)) return null;
    if (!/^[\p{L}\p{N}\p{M}/_.~+()@:,!'’ ;-]*$/u.test(path) || /[a-f0-9]{24,}|[a-zA-Z0-9]{40,}/.test(path)) return null;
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
    const isGoogleRoot=isGoogleSearchHost(name)&&/^\/(?:search|webhp)?$/.test(path);
    const safeAnchor=!!u.hash&&!u.search&&!isGoogleRoot&&!isDocsHost(name)&&safePublicFragment.test(u.hash)&&!privatePathMatch(u.hash)&&!credential.test(u.hash);
    if (u.search || (u.hash && !safeAnchor) || isGoogleRoot) {
      return {url:u.origin+(isGoogleRoot?'/search':'/'),reopenUrl:null,
        redactionReason:isGoogleRoot?'Search terms were withheld by your capture settings or the sensitive text filter.':
          u.search?'Privacy filter withheld unrecognized URL parameters.':'Privacy filter withheld the link fragment.',
        title:isGoogleRoot?'Google search (query not saved)':name+' (address not saved)'};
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
  const doc=isDocsHost(u.hostname);
  if(doc && !u.search && /^#[a-z][\w.-]{0,70}$/i.test(u.hash) && !privatePathMatch(u.hash))
    return {...base,reopenUrl:raw,title:base.title+' · '+u.hash.slice(1),exactKind:'Section'};
  if(/^\/products\/[\w-]+\/?$/.test(u.pathname) && !u.hash && /^\?variant=\d{1,18}$/.test(u.search))
    return {...base,reopenUrl:raw,title:base.title+' · Variant '+u.search.slice(9),exactKind:'Variant'};
  return null;
}
// Rich capture is a separate opt-in. Never generalize Google query access to
// other hosts, nested redirects, or arbitrary parameters on a results page.
// Use an explicit list of Google search hosts. A pattern like google.xx could
// match a look-alike host that Google does not own.
const googleSearchDomains=new Set((
'google.com google.ad google.ae google.com.af google.com.ag google.com.ai google.al google.am google.co.ao google.com.ar google.as google.at google.com.au google.az google.ba google.com.bd google.be google.bf google.bg google.com.bh google.bi google.bj google.com.bn google.com.bo google.com.br google.bs google.bt google.co.bw google.by google.com.bz google.ca google.cd google.cf google.cg google.ch google.ci google.co.ck google.cl google.cm google.cn google.com.co google.co.cr google.com.cu google.cv google.com.cy google.cz google.de google.dj google.dm google.com.do google.dz google.com.ec google.ee google.com.eg google.es google.com.et google.fi google.com.fj google.fm google.fr google.ga google.ge google.gg google.com.gh google.com.gi google.gl google.gm google.gr google.com.gt google.gy google.com.hk google.hn google.hr google.ht google.hu google.co.id google.ie google.co.il google.im google.co.in google.iq google.is google.it google.je google.com.jm google.jo google.co.jp google.co.ke google.com.kh google.ki google.kg google.co.kr google.com.kw google.kz google.la google.com.lb google.li google.lk google.co.ls google.lt google.lu google.lv google.com.ly google.co.ma google.md google.me google.mg google.mk google.ml google.com.mm google.mn google.com.mt google.mu google.mv google.mw google.com.mx google.com.my google.co.mz google.com.na google.com.nf google.com.ng google.com.ni google.ne google.nl google.no google.com.np google.nr google.nu google.co.nz google.com.om google.com.pa google.com.pe google.com.pg google.com.ph google.com.pk google.pl google.pn google.com.pr google.ps google.pt google.com.py google.com.qa google.ro google.ru google.rw google.com.sa google.com.sb google.sc google.se google.com.sg google.sh google.si google.sk google.com.sl google.sn google.so google.sm google.sr google.st google.com.sv google.td google.tg google.co.th google.com.tj google.tl google.tm google.tn google.to google.com.tr google.tt google.com.tw google.co.tz google.com.ua google.co.ug google.co.uk google.com.uy google.co.uz google.com.vc google.co.ve google.co.vi google.com.vn google.vu google.ws google.co.za google.co.zm google.co.zw google.cat google.gal'
).split(' '));
export function isGoogleSearchHost(hostname){
  const host=String(hostname??'').toLowerCase().replace(/^www\./,'');
  return googleSearchDomains.has(host);
}
export function cleanText(value,limit=180){
  const text=String(value??'').replace(/\s+/g,' ').trim();
  if(!text||/https?:\/\/|@|(?:\d[\s-]?){10,}|[a-z\d_-]{32,}|\b(?:otp|password|api key|access token|verification code|recovery phrase|social security)\b/i.test(text))return '';
  return text.slice(0,limit);
}
export function researchAddress(raw,hosts=[]){
  const base=sanitizeProjectUrl(raw,hosts);
  if(!base)return null;
  const u=new URL(raw);
  if(u.protocol!=='https:')return {...base,rich:true};
  if(isGoogleSearchHost(u.hostname)&&u.pathname==='/search'){
    const queries=u.searchParams.getAll('q');
    const query=queries.length===1&&queries[0].length<=240&&cleanText(queries[0],240);
    if(!query)return base;
    const url=u.origin+'/search?'+new URLSearchParams({q:query});
    return {url,reopenUrl:url,title:query,query,rich:true,basic:base};
  }
  if(base.reopenUrl)return {...base,rich:true};
  // Strip only known advertising fields. Unknown parameters and fragments
  // stay redacted unless the strict reviewable rules accept the address.
  stripTracking(u);
  if(u.search||u.hash){
    const reviewed=reviewableAddress(u.href,hosts);
    return reviewed?{...reviewed,rich:true,basic:base}:base;
  }
  const safe=sanitizeProjectUrl(u.origin+u.pathname,hosts);
  if(!safe?.reopenUrl)return base;
  return {...safe,reopenUrl:u.href,exactKind:'Clean link',rich:true,basic:base};
}
// Turn a rich event back into a safe basic event. Keep a safe public parameter
// from reopenUrl (video, item or page identity); otherwise fall back to the
// clean base address. Sections and variants become their base page. A blocked
// row keeps its failed marker and never regains a reopen address.
export function redactResearch(event){
  if(!event||typeof event!=='object')return null;
  let safe=null,reopenUrl=null;
  const candidates=[event.reopenUrl,event.url].filter(value=>typeof value==='string'&&value);
  for(const candidate of candidates){
    const info=sanitizeProjectUrl(candidate,[]);
    if(!info?.url)continue;
    if(event.failed){safe=info;break;}
    if(info.reopenUrl){safe=info;reopenUrl=info.reopenUrl;break;}
  }
  if(!safe)return null;
  const {rich,basic,query,pageTitle,description,headings,activeMs,switches,exactKind,reopenUrl:ignoredReopen,url:ignoredUrl,failed,...rest}=event;
  if(event.failed){
    return {...rest,...safe,url:safe.url,reopenUrl:null,failed:true,pageTitle:safe.title};
  }
  const title=cleanText(pageTitle??'',180)||safe.title;
  return {...rest,...safe,url:safe.url,reopenUrl,pageTitle:title};
}
export function forgetResearch(event){
  if(!event||typeof event!=='object')return event;
  let search=!!event.query;
  if(!search){try{const u=new URL(event.reopenUrl||event.url||'');search=isGoogleSearchHost(u.hostname)&&u.pathname==='/search'&&u.searchParams.has('q')}catch{}}
  if(search&&!event.failed)return null;
  if(!event.rich&&event.exactKind!=='Section'&&event.exactKind!=='Variant'&&!event.basic&&!event.failed)return event;
  return redactResearch(event);
}
// Visits someone named, noted, moved or decided on stay until they delete
// them. Only untouched visits follow the retention period and the size limit.
export const RETENTION_DAYS=[1,3,7,14,30,90];
export function keptIds(corrections){
  const assignments=corrections?.assignments&&typeof corrections.assignments==='object'?corrections.assignments:{};
  const notes=corrections?.notes&&typeof corrections.notes==='object'?corrections.notes:{};
  // A page moved out of every project was still moved by hand.
  return new Set([...Object.keys(notes),...Object.keys(assignments)]);
}
export function retain(events,now,days=DEFAULT_DAYS,keep=new Set()) {
  if(!Array.isArray(events))return [];
  const kept=keep instanceof Set?keep:new Set();
  const clean=events.filter(event=>event&&typeof event==='object'&&!Array.isArray(event));
  const age=RETENTION_DAYS.includes(days)?days*86400000:MAX_AGE_MS;
  const fresh=clean.filter(event=>!kept.has(event.id)&&Number.isFinite(event.time)&&event.time>=now-age)
    .sort((a,b)=>a.time-b.time).slice(-EVENT_LIMIT);
  const ids=new Set([...fresh.map(event=>event.id),...kept]);
  return clean.filter(event=>ids.has(event.id)&&Number.isFinite(event.time)).map(event=>{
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
    const path=decodeURIComponent(u.pathname), docsHost=isDocsHost(u.hostname), docContext=isDocsContext(u.hostname,path);
    const screened=screenedPath(u.hostname,path);
    const transactionDoc=/^(www\.)?sqlite\.org$/.test(u.hostname)&&path==='/lang_transaction.html';
    if(privateProvider.test(u.hostname))return 'account';
    if(/(?:^|\.)(?:health|healthcare|mychart|patient|healthgrades|mayoclinic|webmd|plannedparenthood)\./i.test(u.hostname+'.')||
      !transactionDoc&&privateAddressPath(screened,docContext,docsHost)&&/health|medical|patient|prescription/i.test(screened))return 'health';
    if(isAiAssistantHost(u.hostname)||(!docContext&&!publicThreadPath.test(path)&&isAiAssistantPath(path))||privateHostMatch(u.hostname)||profileHostPath(u.hostname,path)||(!transactionDoc&&privateAddressPath(screened,docContext,docsHost)))return 'account';
    return 'address';
  }catch{return null;}
}

// Shared saved-map URL contract: canonical HTTPS address accepted by capture/readDay.
export function canonicalPageAddress(value,{failed=false}={}){
  if(typeof value!=='string'||value.length>MAP_LIMITS.eventUrl||!/^https:\/\//i.test(value))return false;
  try{
    const info=researchAddress(value,[]);
    if(!info)return false;
    if(failed)return sanitizeProjectUrl(value,[])?.url===value;
    return info.reopenUrl===value;
  }catch{return false}
}
