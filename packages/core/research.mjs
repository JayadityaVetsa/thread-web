import {casingFrom,shortTitle,titleCase,asQuestion,branchLabel,keyPoints,disagreement,changedPage,connectProjects} from './recap.mjs';
import {similarity} from './embeddings.mjs';
import {compareThreads,threadText,maybeRelated,supportedByGroup,relatedThreads,isAmbiguous} from './relate.mjs';
import {questionKey,planTree,joinRequirements,specificQuery,comparedOption} from './research-tree.mjs';

// No topic catalogue. Searches express questions, links describe routes and
// semantic similarity supplies supporting evidence across differently named pages.
const filler=new Set(('the and or for from how what who when where with have this that are why which your into using use best top most guide simple introduction learn start getting better good new page index buy shop sale cheapest affordable online search google free review reviews official website home compare comparison versus vs between difference differences near help documentation docs tutorial tips ways beginner beginners').split(' '));
const terms=text=>new Set((text.toLowerCase().match(/\p{L}[\p{L}\p{N}]+/gu)??[]).filter(x=>!filler.has(x)&&x.length>2));
const unique=xs=>[...new Set(xs)];
const label=e=>e.query||e.pageTitle||e.headings?.[0]||e.title||'';
const pageUrl=e=>e?.reopenUrl||e?.url||'';
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const minutes=60000;
function describe(e,encode){
 const url=new URL(pageUrl(e));
 // A publisher repeated on every tab is not the subject of each article.
 const labels=url.hostname.split('.').slice(0,-1).filter(s=>s.length>2);
 const stripSite=s=>{
   const parts=s.split(/\s+[|–—:-]\s+/);
   const publisher=p=>labels.includes(p.toLowerCase().replace(/^the\s+|[^a-z\d]/g,''))||labels.some(l=>p.toLowerCase().split(/[\s,.]+/)[0]===l);
   if(parts.length>1&&publisher(parts.at(-1)))parts.pop();
   if(parts.length>1&&publisher(parts[0]))parts.shift();
   const title=parts.join(' ').trim();
   return title===url.hostname||labels.some(l=>title.toLowerCase()===l||title.toLowerCase().startsWith(l+','))?'':title;
 };
 const primary=e.query||[e.pageTitle,...e.headings??[],e.title].filter(Boolean).map(stripSite).find(Boolean)||'';
 const extra=unique([...(e.headings??[]),e.description].filter(Boolean).map(stripSite).filter(s=>s&&s!==primary)).join(' ');
 const host=url.hostname.replace(/^(www|docs|shop)\./,'').split('.')[0];
 const text=e.query||[primary,extra].filter(Boolean).join(' ');
 const tokens=terms(text);
 const opaque=!tokens.size&&!e.query;
 return {e,tokens,subject:primary,primary:terms(primary),question:e.query?questionKey(e.query):null,specific:e.query&&specificQuery(e.query),
   opaque,vector:encode?.(primary),details:extra?encode?.(text):null,host};
}
function evidence(a,b){
 let shared=0,headline=0;
 for(const word of a.tokens)if(b.tokens.has(word)){
   shared++;
   if(a.primary.has(word)&&b.primary.has(word))headline++;
 }
 // Boilerplate can repeat on every page of a site. Give it less weight
 // than a title or query and never compare two descriptions in isolation.
 const semantic=Math.max(similarity(a.vector,b.vector),similarity(a.details,b.vector)*.88,similarity(a.vector,b.details)*.88);
 return {shared,headline,semantic};
}
function titleFor(queries,rows){
 const seeds=queries.length?queries:rows;
 const tally=new Map();
 for(const row of seeds)for(const w of row.primary)tally.set(w,(tally.get(w)??0)+1);
 const common=[...tally].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).map(([w])=>w);
 const first=seeds.find(r=>r.subject&&r.primary.size)?.subject||'Linked sources';
 const ordered=common.filter(w=>terms(first).has(w));
 if(queries.length>1&&ordered.length>=2&&ordered.length<5){
   if(ordered.length===2&&queries.some(r=>r.e.query.toLowerCase().includes(' for '+ordered[1])))
     return cap(ordered.join(' for '));
   const phrase=ordered.join(' ');
   if(first.toLowerCase().includes(phrase))return cap(first.slice(first.toLowerCase().indexOf(phrase),first.toLowerCase().indexOf(phrase)+phrase.length));
 }
 return cap(first.slice(0,84));
}
function summarize(group,titles,notes,semantic,points={}){
 const rows=group.rows.sort((a,b)=>a.e.time-b.e.time);
 const searches=rows.filter(r=>r.e.query);
 const pages=rows.filter(r=>!r.e.query);
 const id=group.fixed||'research-'+(searches[0]??rows[0]).e.id;
 const tree=planTree(rows);
 const distinct=[...new Map(searches.map(r=>[questionKey(r.e.query),r])).values()];
 const casing=casingFrom(pages.flatMap(r=>[r.e.pageTitle,...r.e.headings??[]]));
 const lead=tree.goal?.query??distinct[0]?.e.query;
 // Three or more searches can agree on a theme that none states alone.
 const theme=distinct.length>2&&/ for /.test(titleFor(distinct,rows))&&!/ for /.test(lead)?titleFor(distinct,rows):null;
 const auto=theme?titleCase(theme,casing):tree.title&&tree.title!==lead?titleCase(tree.title,casing):null;
 const title=titles[id]||(tree.shift||!auto?lead?shortTitle(lead,casing):titleCase(titleFor(distinct,rows),casing):auto);
 const latest=rows.at(-1).e;
 const queries=distinct.map(r=>r.e.query);
 const root=searches[0]?.e.query;
 const sections=tree.sections.map(s=>s.query?{...s,title:s.queryCount>1||s.role==='Comparison'?titleCase(s.title,casing):branchLabel(s.query,s.id===searches[0].e.id?null:root,casing)}:s),byId=new Map(rows.map(r=>[r.e.id,r]));
 const verdicts=new Map(),rank=new Map();
 for(const {e} of pages){
   const n=notes[e.id];
   if(['Chosen','Rejected'].includes(n?.role)&&(verdicts.get(pageUrl(e))?.updated??-1)<=(n.updated??e.time))
     verdicts.set(pageUrl(e),{role:n.role,updated:n.updated??e.time});
   const earlier=rank.get(pageUrl(e));
   const attention=(earlier?.attention??0)+Math.min(4,(e.activeMs??0)/30000)+Math.min(2,e.switches??0)+(earlier?2:0);
   const row=byId.get(e.id),root=byId.get(row.branch);
   const relevance=root?Math.max(0,evidence(row,root).semantic):0;
   const direct=root&&e.linkParentId===root.e.id;
   const current=tree.shift&&tree.shift===root?.e.id;
   const topical=root&&[...row.primary].some(w=>root.primary.has(w));
   const score=(current?12:0)+Math.min(7,attention)+relevance*4+(topical?1.5:0)+(direct?1:0)+
     3*Math.exp((e.time-latest.time)/(15*minutes));
   rank.set(pageUrl(e),{e,attention,score:Math.max(score,earlier?.score??0)});
 }
 const candidates=[...rank.values()].filter(r=>verdicts.get(pageUrl(r.e))?.role!=='Rejected');
 const chosen=candidates.filter(r=>verdicts.get(pageUrl(r.e))?.role==='Chosen')
   .sort((a,b)=>verdicts.get(pageUrl(b.e)).updated-verdicts.get(pageUrl(a.e)).updated)[0];
 candidates.sort((a,b)=>b.score-a.score||b.e.time-a.e.time);
 const resume=unique([chosen,...candidates].filter(Boolean).map(r=>r.e.id)).slice(0,2);
 if(!resume.length&&latest.query&&notes[latest.id]?.role!=='Rejected'){
   resume.unshift(latest.id);
   resume.splice(2);
 }
 const summary=tree.summary?[tree.summary]:[];
 if(!tree.summary){
   const labels=unique(pages.map(r=>r.e.pageTitle?.split(' | ')[0]).filter(Boolean)).slice(0,2);
   if(labels.length)summary.push('You explored '+new Intl.ListFormat('en').format(labels.map(s=>'“'+s.slice(0,66)+'”'))+'.');
   else if(queries.length>1)summary.push('You returned to “'+searches.at(-1).e.query.slice(0,90)+'”.');
 }
 if(chosen)summary.push('You marked “'+label(chosen.e)+'” as your choice.');
 else if(tree.compared&&!tree.focus)summary.push('No choice recorded.');
 const connected=new Set(),parents=new Map();
 for(const {e} of rows)if(byId.has(e.linkParentId)&&byId.get(e.linkParentId).e.time<e.time){
   connected.add(e.id);connected.add(e.linkParentId);parents.set(e.id,e.linkParentId);
 }
 // A decision is only ever something the person marked or wrote down.
 const written=points[id]??[],decision=written.findLast(x=>x.kind==='Decision');
 const asked=written.findLast(x=>x.kind==='Question');
 const planned=rows.map(r=>notes[r.e.id]).filter(n=>n?.next&&n.role!=='Rejected').sort((a,b)=>(b.updated??0)-(a.updated??0))[0];
 const branchQuery=e=>byId.get(byId.get(e.id).branch)?.e.query??lead;
 const ranked=candidates.map(r=>r.e);
 const visits=new Map();
 for(const {e} of pages)visits.set(pageUrl(e),[...(visits.get(pageUrl(e))??[]),e]);
 // The latest visit can lack details that an earlier one had.
 const complete=ranked.map(e=>({...visits.get(pageUrl(e)).findLast(v=>v.description),...e,description:e.description||visits.get(pageUrl(e)).findLast(v=>v.description)?.description}));
 const unread=distinct.findLast(r=>r.e.query!==lead&&!pages.some(p=>p.branch===r.e.id||questionKey(byId.get(p.branch)?.e.query??'')===r.question));
 const status=decision||chosen?'decided':tree.leaning?'leaning':tree.compared&&!tree.shift?'undecided':'open';
 const connections=[];
 for(const s of tree.sections){
   const differ=s.query&&disagreement(complete.filter(e=>s.sourceIds.includes(e.id)),s.query);
   if(differ&&connections.length<2)connections.push(differ);
 }
 for(const list of visits.values()){const changed=changedPage(list);if(changed&&connections.length<3)connections.push(changed);}
 const openQuestion=asked?.text??planned?.next??(status==='decided'?null:tree.question&&!/^(?:Which option fits your needs better|How does .+ compare with )/.test(tree.question)?tree.question:(unread?asQuestion(unread.e.query,casing):
   tree.latestQuery&&tree.latestQuery!==lead?asQuestion(tree.latestQuery,casing):
     tree.compared&&!tree.shift?'What would settle it between '+tree.compared.match.pair.map(x=>titleCase(x,casing)).join(' and ')+'?':null));
 const recap={goal:lead?asQuestion(lead,casing):null,status,
   statusText:decision?decision.text:chosen?'You chose “'+label(chosen.e)+'”.':tree.leaning?'Possibly leaning toward '+tree.leaning+'. Your later searches focus on it.':
     status==='undecided'?'No choice recorded between '+tree.compared.match.pair.map(x=>titleCase(x,casing)).join(' and ')+'.':'',
   found:keyPoints(complete,branchQuery),question:openQuestion,
   questionWhy:asked||planned?'You wrote this down.':unread&&!tree.question?'You searched for this but opened nothing.':'',
   shift:tree.shift?'Shifted from “'+shortTitle(root,casing)+'” to “'+shortTitle(lead,casing)+'”.':null,connections,options:status==='decided'||!tree.compared?[]:tree.compared.match.pair.map(x=>titleCase(x,casing))};
 // Coming back to a known page is not new research. Keep the list steady.
 const firsts=new Map();
 for(const {e} of rows){const key=e.query?questionKey(e.query):pageUrl(e);if(!firsts.has(key))firsts.set(key,e.time);}
 return {id,title,kind:'research-memory',fixed:!!group.fixed,titleFixed:Object.hasOwn(titles,id),recap,keyIds:ranked.slice(0,5).map(e=>e.id),researched:Math.max(...firsts.values()),
   pageIndex:new Map(complete.map(e=>[pageUrl(e),e])),options:[],sections,sourceIds:rows.map(r=>r.e.id).reverse(),
   lastSeen:latest.time,days:unique(rows.map(r=>new Date(r.e.time).toISOString().slice(0,10))),nextQuestion:null,
   links:connected.size?rows.filter(r=>connected.has(r.e.id)).map(({e})=>({id:e.id,from:parents.get(e.id)??null})):undefined,
   searchCount:tree.searches,pageCount:rank.size,
   reason:(group.bridge?'The requirements and the comparison both refer to '+group.bridge+'. ':'')+
     (tree.focus?'The later search names '+tree.focus+' from the comparison. ':'')+
     'Branches are inferred from '+(semantic?'on-device text similarity, ':'')+'shared terms and browsing relationships. Repeats are folded. A visit cannot establish a decision.',
   openQuestion:chosen?null:tree.question,questionSource:chosen?null:tree.questionSource,
   journey:{summary:summary.join(' '),focus:chosen?label(chosen.e):null,confirmed:!!chosen,alternatives:[],resumeIds:resume,setupIds:[]}};
}

// Compare each search and its results with the earlier threads of every group.
// A person can alternate between goals, so recency only breaks near ties.
// Calibrate against the rest of the day. Distinctive, reciprocal matches
// can connect paraphrases even when neither search repeats the same terms.
// Use multiple independent views so a single off-topic result cannot win.
function localNeighbors(threads,encode){
 const pairs=new Map();
 if(!encode||threads.length<5||threads.length>180)return pairs;
 const profiles=threads.map(t=>({
   t,query:encode(t.lines[0]),pages:t.lines.length>1?encode(t.lines.slice(1).join(' ')):null,
   topic:encode([...t.words.values()].join(' ')),scores:[]
 }));
 for(let i=0;i<profiles.length;i++)for(const b of profiles.slice(i+1)){
   const a=profiles[i];
   if(!a.pages||!b.pages)continue;
   const pages=similarity(a.pages,b.pages),query=similarity(a.query,b.query);
   const cross=[similarity(a.query,b.pages),similarity(b.query,a.pages)];
   const score=(pages+query+cross[0]+cross[1]+similarity(a.topic,b.topic))/5;
   a.scores.push({peer:b,score});b.scores.push({peer:a,score});
 }
 for(const p of profiles)p.scores.sort((a,b)=>b.score-a.score);
 for(const p of profiles){
   const [first,second]=p.scores;
   if(!second||first.score<.24||first.score-second.score<.08)continue;
   const q=first.peer;
   if(q.scores[0].peer!==p||first.score-q.scores[1].score<.08)continue;
   const r=compareThreads(p.t,q.t,encode);
   if(r.siblings||r.typed.length&&r.typed.every(isAmbiguous))continue;
   if(r.context>=.1||r.rare.length||r.bare&&r.both.length)pairs.set(p.t,q.t);
 }
 return pairs;
}
function joinThreads(groups,anchor,encode){
 const thread=(group,query)=>{
   const key=questionKey(query.e.query);
   const same=new Set(group.rows.filter(r=>r.e.query&&questionKey(r.e.query)===key).map(r=>r.e.id));
   const pages=group.rows.filter(r=>!r.e.query&&same.has(r.branch)&&anchor(r));
   return {row:query,time:query.e.time,ids:new Set([...same,...pages.map(r=>r.e.id)]),last:Math.max(query.e.time,...pages.map(r=>r.e.time)),
     hosts:new Set(pages.map(r=>new URL(pageUrl(r.e)).hostname)),pages,...threadText(query.e.query,pages.map(r=>r.subject),pages.flatMap(r=>[...r.e.headings??[],r.e.description]))};
 };
 const threads=new Map(groups.map(g=>[g,[...new Map(g.rows.filter(r=>r.e.query&&anchor(r)).map(r=>[questionKey(r.e.query),r])).values()].map(r=>thread(g,r))]));
 const ordered=groups.filter(g=>threads.get(g).length).sort((a,b)=>threads.get(a)[0].time-threads.get(b)[0].time);
 const all=[...threads.values()].flat().sort((a,b)=>a.time-b.time);
 const neighbors=localNeighbors(all,encode);
 for(const next of ordered){
   // A named or hand-made project keeps its boundary. It can only receive.
   if(next.fixed)continue;
   const [query]=threads.get(next);
   const before=all.findLast(t=>t.time<query.time);
   let best,high=0;
   for(const group of ordered){
     if(group===next||!group.rows.length)continue;
     for(const prior of threads.get(group)){
       if(prior.time>=query.time)continue;
       const gap=Math.max(0,query.time-prior.last);
       const option=gap<=90*minutes&&comparedOption(prior.row.e.query,query.row.e.query);
       const sameTab=prior.ids.has(query.row.e.sameTabParentId);
       let weight=relatedThreads(prior,query,gap,encode,{sameTab,next:prior===before});
       if(!weight&&gap<=15*minutes&&prior===before&&neighbors.get(prior)===query)weight=.25;
       // Typing one side of the comparison straight afterwards continues it.
       if(!weight&&option&&(prior===before&&gap<=15*minutes||!ambiguousOnly(prior,query)))weight=.4;
       if(!weight&&aliasOf(prior,query))weight=.3;
       if(!weight&&gap<=30*minutes&&dedicatedSite(prior,query))weight=.3;
       if(weight&&gap<=30*minutes)weight+=.1*Math.exp(-gap/(10*minutes));
       if(weight>high){high=weight;best=group;}
     }
   }
   if(!best)for(const group of ordered){
     const recent=group===next||!group.rows.length?[]:threads.get(group).filter(t=>t.time<query.time&&query.time-t.last<=30*minutes);
     const weight=supportedByGroup(recent,query,encode);
     if(weight>high){high=weight;best=group;}
   }
   if(!best){
     const host=before&&ordered.find(g=>g.rows.length&&threads.get(g).includes(before));
     if(host&&host!==next&&maybeRelated(before,query,Math.max(0,query.time-before.last),encode))next.suggest=host;
     continue;
   }
   best.rows.push(...next.rows);
   threads.get(best).push(...threads.get(next));
   next.rows=[];
 }
}
const ambiguousOnly=(a,b)=>{
 const common=[...a.query].filter(w=>b.query.has(w));
 return common.length>0&&common.every(isAmbiguous);
};
// A small spelling shift (Lisbon, Lisboa) needs a result confirming the name.
function aliasOf(prior,query){
 return [...prior.query].some(w=>w.length>=6&&[...query.query].some(k=>k!==w&&k.length===w.length&&k.slice(0,-1)===w.slice(0,-1)&&
   query.pages.some(p=>p.primary.has(k)&&p.host.startsWith(w))));
}

// Both searches led to a site made for the subject, as rust-lang.org is for
// Rust. A company's own name (apple.com) covers too much to count.
function dedicatedSite(a,b){
 const site=host=>host.split('.').slice(-2).join('.');
 const known=new Set([...a.hosts].map(site));
 return [...b.hosts].map(site).some(s=>known.has(s)&&[...a.query].some(w=>w.length>=4&&s.split('.')[0].split('-').length>1&&s.split('.')[0].split('-').includes(w)));
}

const assignmentValues=value=>(Array.isArray(value)?value:value==null?[]:[value]).filter(item=>typeof item==='string');
const researchAssignments=value=>assignmentValues(value).filter(id=>/^research-/.test(id)).sort((a,b)=>a<b?-1:a>b?1:0);
export function inferResearch(events,assignments,titles,notes,encode,{visitOnly=new Set(),points={},branches={}}={}){
 // An older, address-only page can share a hand-made project with newer ones.
 const rows=events.filter(e=>researchAssignments(assignments[e.id]).length>0||
     e.rich&&pageUrl(e)&&!Object.hasOwn(assignments,e.id))
   .sort((a,b)=>a.time-b.time||(a.id<b.id?-1:a.id>b.id?1:0)).map(e=>describe(e,encode));
 const groups=[],owner=new Map(),seen=new Map();
 // A page someone moved by hand is not a seed for automatic grouping. A
 // search moved together with its results still speaks for its project.
 const anchor=r=>{const raw=assignments[r.e.id];if(!raw)return true;const values=assignmentValues(raw);const research=researchAssignments(raw);return research.length===1&&values.length===1&&research[0]==='research-'+r.e.id||!visitOnly.has(r.e.id)&&(!!r.e.query||values.some(id=>named.has(id)));};
 const named=new Set(Object.keys(titles));
 function add(row,group,branch){
   if(!group){const fixed=researchAssignments(assignments[row.e.id])[0]||null;group={rows:[],fixed,id:fixed||'research-'+row.e.id};groups.push(group);}
   group.rows.push(row);
   owner.set(row.e.id,group);
   if(!assignments[row.e.id]||assignmentValues(assignments[row.e.id]).some(id=>named.has(id)))seen.set(pageUrl(row.e),row);
   row.branch=row.e.query?row.e.id:branch;
 }
 // Every distinct question starts its own thread. Threads join only after
 // their results are known, so one shared word cannot weld two goals.
 for(const row of rows.filter(r=>r.e.query)){
   const fixed=researchAssignments(assignments[row.e.id])[0]||null;
   const best=fixed?groups.find(g=>g.id===fixed):
     groups.find(g=>g.rows.some(p=>p.e.query&&anchor(p)&&(pageUrl(p.e)===pageUrl(row.e)||p.question===row.question)))??
     groups.find(g=>g.id==='research-'+row.e.id);
   add(row,best);
 }
 for(const row of rows.filter(r=>!r.e.query)){
   const {e}=row,fixed=researchAssignments(assignments[e.id])[0]||null;
   if(fixed){
     const target=groups.find(g=>g.id===fixed);
     const parent=target?.rows.findLast(r=>r.e.query&&r.e.time<=e.time);
     add(row,target,parent?.e.id);continue;
   }
   const repeated=seen.get(pageUrl(e));
   const parent=owner.get(e.linkParentId)?.rows.find(r=>r.e.id===e.linkParentId);
   if(parent?.e.query&&anchor(parent)&&e.time>=parent.e.time&&e.time-parent.e.time<=90*minutes){
     add(row,owner.get(parent.e.id),parent.branch);continue;
   }
   let best,branch,score=0;
   for(const group of groups){
     if(parent&&owner.get(parent.e.id)!==group)continue;
     for(const prior of group.rows){
       if(!anchor(prior)||parent&&parent!==prior)continue;
       const gap=e.time-prior.e.time;
       const backward=gap<0&&!!prior.e.query&&-gap<=15*minutes;
       if((gap<0&&!backward)||gap>90*minutes)continue;
       const link=e.linkParentId===prior.e.id;
       const inferred=!parent&&prior.e.query&&e.searchHint===prior.e.id&&gap<=15*minutes;
       const same=e.sameTabParentId===prior.e.id&&gap<3*minutes&&gap>=0;
       const {semantic,headline,shared}=evidence(row,prior);
       const result=!!prior.e.query;
       const domain=result&&prior.tokens.has(row.host);
       // A page visited shortly before the search can be one of its options.
       // Use the same evidence bar as a page visited after the search.
       const rawText=String(label(row.e)??''),queryText=String(prior.e.query??'');
       const rawWords=new Set([...threadText(rawText).words.keys()].filter(w=>w.length>=3));
       const queryWords=new Set([...threadText(queryText).words.keys()].filter(w=>w.length>=3));
       const rawShared=[...rawWords].filter(w=>queryWords.has(w));
       const rawSupport=(encode?similarity(encode(rawText),encode(queryText)):0)+.16*Math.min(rawShared.length,2)+.12*(rawShared.length/Math.max(1,queryWords.size));
       const coverage=shared/Math.max(1,prior.tokens.size);
       const support=Math.max(semantic+.16*Math.min(shared,2)+.12*coverage,rawSupport);
       const backwardMatch=backward&&support>=(-gap<=5*minutes ? .30 : .57);
       // A common word in an old search must not attract a new, independently
       // opened page after the user has moved on. Links and repeats survive.
       if(!link&&gap>15*minutes&&headline<2&&semantic<.6)continue;
       // Article links need support from the referring article. An
       // independent short title can be a different sense of the same phrase.
       const subset=row.primary.size<=2&&headline===row.primary.size&&prior.primary.size>headline;
       const matching=!subset&&(headline>=2||semantic>=.67||domain&&headline&&semantic>=.35);
       const linked=link&&!subset&&(headline>=2||semantic>=.19||row.opaque||
         headline&&(!encode||semantic>=.15));
       if(!linked&&!matching&&!inferred&&!backwardMatch&&!(same&&result&&row.opaque))continue;
       const weight=(link?2:inferred?.45:0)+semantic+Math.min(3,headline)*.15+(same&&result?.42:0)+(result?.08:0)+(domain?.2:0)+(backwardMatch?support:0);
       if(weight>score){score=weight;best=group;branch=prior.branch;}
     }
   }
   if(repeated&&!best){best=owner.get(repeated.e.id);branch=repeated.branch;}
   add(row,best,branch);
 }
 joinThreads(groups,anchor,encode);
 joinRequirements(groups,evidence);
 // Two distinct related searches are recoverable even when the pages they
 // led to were excluded. A refresh of a single address is insufficient.
 // A page dragged onto another branch stays there.
 for(const g of groups)for(const row of g.rows){
   const target=!row.e.query&&branches[row.e.id];
   if(target&&g.rows.some(r=>r.e.id===target&&r.e.query))row.branch=target;
 }
 const kept=groups.filter(g=>g.fixed&&g.rows.length||new Set(g.rows.map(r=>r.e.query?questionKey(r.e.query):pageUrl(r.e))).size>=2);
 // Two pages glanced at, with no search and no link between them, are
 // coincidence rather than research.
 const glance=g=>!g.fixed&&g.rows.length<3&&g.rows.every(r=>!r.e.query&&!r.e.linkParentId&&r.e.activeMs!=null&&r.e.activeMs<8000&&!notes[r.e.id]);
 for(let i=kept.length;i--;)if(glance(kept[i]))kept.splice(i,1);
 const projects=kept.map(g=>summarize(g,titles,notes,!!encode,points));
 for(const [i,g] of kept.entries()){
   const target=g.suggest&&kept.indexOf(g.suggest);
   if(target>=0&&target!==i)projects[i].suggest={id:projects[target].id,title:projects[target].title};
 }
 const links=projects.map(p=>({id:p.id,title:p.title,question:p.recap.question,pages:p.pageIndex,links:[]}));
 connectProjects(links,encode);
 for(const [i,p] of projects.entries()){p.recap.connections.push(...links[i].links);delete p.pageIndex;}
 return projects;
}
