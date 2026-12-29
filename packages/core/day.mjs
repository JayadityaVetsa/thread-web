import {researchAddress,sanitizeProjectUrl,cleanText,isInterstitial,canonicalPageAddress} from './capture.mjs';
import {similarity} from './embeddings.mjs';
import {inferProjects} from './projects.mjs';
import {compareGroups,label} from './merge.mjs';
import {threadText,isAmbiguous} from './relate.mjs';
import {MAP_LIMITS,SAFE_MAP_ID} from './limits.mjs';

export function dayKey(time){
 const d=new Date(time);
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
export function readDay(data,hosts=[],native=false,rich=true){
 const raw=Array.isArray(data)?data:data?.['Browser History']??data?.events;
 if(!Array.isArray(raw))throw Error('Choose a Thread JSON file or Chrome Browser History.json.');
 if(raw.length>150000)throw Error('Choose a smaller export with fewer than 150,000 visits.');
 const roundedTime=(value,divisor=1)=>{
   const n=typeof value==='number'&&Number.isFinite(value)?Math.round(value/divisor):NaN;
   return n>0&&n<8640000000000000?n:NaN;
 };
 const events=[],ids=new Map();
 for(const row of raw){
   if(!row||typeof row!=='object')continue;
   const url=row.reopenUrl||row.url;
   let time=roundedTime(row.time_usec,1000);
   if(!Number.isFinite(time))time=roundedTime(row.visitTime);
   if(!Number.isFinite(time))time=roundedTime(row.time);
   if(typeof url!=='string'||url.length>4000||!/^https:\/\//i.test(url)||!Number.isFinite(time))continue;
   const sourceTitle=typeof row.pageTitle==='string'&&row.pageTitle?row.pageTitle:
     typeof row.title==='string'?row.title:'';
   const challenge=row.failed===true||(row.failed!==false&&isInterstitial(sourceTitle));
   let info;
   try{info=rich?researchAddress(url,hosts):sanitizeProjectUrl(url,hosts)}catch{continue}
   // Rich off imports follow basic capture: rows that need a query or fragment
   // are skipped instead of keeping private parameters. Failed rows keep only
   // a safe base address so backup matching stays stable.
   if(!info||(!info.reopenUrl&&!challenge))continue;
   const base=challenge?sanitizeProjectUrl(url,hosts):info;
   if(challenge&&!base?.url)continue;
   const text=cleanText(sourceTitle,MAP_LIMITS.eventTitle);
   const id='v'+events.length;
   // A repeated external id keeps its first row as the parent target, so a
   // later row can never become its own parent.
   if(row.id!=null&&!ids.has(row.id))ids.set(row.id,id);
   const captureId=native?row.id:row.captureId;
   const hasCaptureId=(typeof captureId==='string'&&captureId.length>0&&captureId.length<=100)||
     (typeof captureId==='number'&&Number.isFinite(captureId));
   const common={id,...(hasCaptureId?{captureId}:{}),time,linkParentId:row.linkParentId,sameTabParentId:row.sameTabParentId};
   let event;
   if(challenge){
     event={...common,url:base.url,reopenUrl:null,failed:true,pageTitle:base.title};
   }else if(!rich){
     event={...info,...common,pageTitle:(text||info.title||'').slice(0,MAP_LIMITS.eventTitle)};
   }else{
     event={...info,...common,pageTitle:(!info.query&&text?text:info.title||'').slice(0,MAP_LIMITS.eventTitle)};
     if(typeof row.description==='string')event.description=cleanText(row.description,300);
   }
   if(rich&&!challenge){
     // Keep safe metadata from Thread maps so restore and later analysis match.
     if(Array.isArray(row.headings)){
       const headings=row.headings.filter(h=>typeof h==='string').slice(0,8).map(h=>cleanText(h,180)).filter(Boolean);
       if(headings.length)event.headings=headings;
     }
     if(typeof row.titleOverride==='string'){
       const override=cleanText(row.titleOverride,600);
       if(override)event.titleOverride=override;
     }
     if(typeof row.activeMs==='number'&&Number.isFinite(row.activeMs)&&row.activeMs>=0)event.activeMs=Math.min(Math.round(row.activeMs),86400000);
     if(typeof row.switches==='number'&&Number.isFinite(row.switches)&&row.switches>=0)event.switches=Math.min(Math.round(row.switches),10000);
     if(!event.exactKind&&['Page','Section','Variant','Clean link'].includes(row.exactKind))event.exactKind=row.exactKind;
   }
   if(challenge&&rich&&typeof row.titleOverride==='string'){
     const override=cleanText(row.titleOverride,600);
     if(override)event.titleOverride=override;
   }
   events.push(event);
 }
 for(const e of events)for(const key of ['linkParentId','sameTabParentId']){
   const parent=ids.get(e[key]);
   if(parent&&parent!==e.id)e[key]=parent;else delete e[key];
 }
 if(!events.length)throw Error('No eligible pages. Check for HTTPS addresses and visit times. Private or unrecognized links are skipped.'+(!rich?' Turn on rich capture to keep searches and pages with extra URL details.':''));
 return {events:events.sort((a,b)=>a.time-b.time),skipped:raw.length-events.length};
}
const rows=(g,byId)=>g.ids.map(id=>byId.get(id)).filter(Boolean);
export function suggestLinks(groups,byId,encode){
 const links=[],index=new Map(),seen=new Set();
 for(const g of groups){
   const events=rows(g,byId).slice(0,12);
   const terms=new Set(events.flatMap(e=>[...threadText(label(e)).words.keys()]));
   const candidates=new Set();
   for(const term of terms){
     if(term.length<3)continue;
     const prior=index.get(term)??[];
     for(const other of prior.slice(-5))candidates.add(other);
     prior.push(g);index.set(term,prior);
   }
   for(const other of [...candidates].slice(-8)){
     const {shared,match,similarity,specific}=compareGroups(events,rows(other,byId).slice(0,12),encode);
     if(!specific||similarity<(match?.16:.26)||shared.length===1&&similarity<.4)continue;
     const why=match?[match]:shared.slice(0,2);
     links.push({a:other.id,b:g.id,reason:why.map(x=>x.text).join(' · '),ids:why.flatMap(x=>x.ids),score:similarity});
   }
 }
 return links.sort((a,b)=>b.score-a.score).filter(l=>{
   if(seen.has(l.a)&&seen.has(l.b))return false;
   seen.add(l.a);seen.add(l.b);return true;
 });
}

// Flat exports omit opener IDs. Use only recent matching searches and
// saved titles. A hint influences ranking but never becomes a recorded link.
export function contextualize(events,encode){
 if(!encode)return events;
 const ordered=[...events].sort((a,b)=>a.time-b.time||(a.id<b.id?-1:a.id>b.id?1:0));
 const recent=[];
 const describe=e=>{
   const text=String(label(e)??''),words=threadText(text).words;
   return {e,words,vector:encode(text),subject:encode([...words.values()].join(' '))};
 };
 return ordered.map(e=>{
   if(e.query){
     recent.unshift(describe(e));recent.length=Math.min(recent.length,8);
     return e;
   }
   if(e.linkParentId||!recent.length||e.time-recent[0].e.time>15*60000)return e;
   const page=describe(e);
   const matches=[];
   for(const q of recent){
     const age=e.time-q.e.time;
     if(age<0||age>15*60000)continue;
     const shared=[...q.words.keys()].filter(w=>page.words.has(w)&&w.length>=3);
     const semantic=Math.max(similarity(page.vector,q.vector),similarity(page.subject,q.subject));
     const coverage=shared.length/Math.max(1,q.words.size);
     const adjacent=q===recent[0]&&age<=5*60000;
     const support=semantic+.16*Math.min(shared.length,2)+.12*coverage;
     if(support<(adjacent?.30:.57))continue;
     matches.push({id:q.e.id,score:support+.14*Math.exp(-age/120000)});
   }
   matches.sort((a,b)=>b.score-a.score);
   if(!matches.length||matches[1]&&matches[0].score-matches[1].score<.06)return e;
   return {...e,searchHint:matches[0].id};
 });
}
// Pasted titles have no reliable visit order or click trail. Only add a page
// when it has both a distinctive word and a similar title. Never merge two
// existing themes or chain A to C just because both resemble B's neighbors.
function groupReadingList(events,groups,loose,encode,newGroupId){
 if(typeof encode!=='function')return;
 const generic=new Set('tutorial review report guide example list online free update test introduction overview news tips book price shop product video article part chapter'.split(' '));
 const index=new Map(),vectors=new Map(),near=new Map();
 for(const event of events){
   const {id}=event,text=String(label(event)??''),words=threadText(text).words;
   if(words.size<2)continue;
   const vector=encode(text),candidates=new Set();
   vectors.set(id,vector);
   for(const word of words.keys()){
     if(word.length<3||generic.has(word)||isAmbiguous(word)||!/[\p{L}]/u.test(word))continue;
     const prior=index.get(word)??[];
     for(const other of prior.slice(-24))candidates.add(other);
     prior.push(id);index.set(word,prior);
   }
   for(const other of candidates){
     if(!loose.has(id)&&!loose.has(other))continue;
     const score=similarity(vector,vectors.get(other));
     if(score<.51)continue;
     for(const [a,b] of [[id,other],[other,id]]){
       if(!near.has(a))near.set(a,new Map());
       near.get(a).set(b,score);
     }
   }
 }
 const owners=new Map(groups.flatMap(g=>g.ids.map(id=>[id,g])));
 const rank=new Map(events.map((e,i)=>[e.id,i]));
 for(const {id} of events){
   if(!loose.has(id)||!near.has(id))continue;
   const scores=new Map();
   for(const [other,score] of near.get(id)){
     const g=owners.get(other);
     if(g)scores.set(g,Math.max(scores.get(g)||0,score));
   }
   const [first,second]=[...scores].sort((a,b)=>b[1]-a[1]);
   if(!first||second&&first[1]-second[1]<.08)continue;
   first[0].ids.push(id);loose.delete(id);
 }
 for(const g of groups)g.ids.sort((a,b)=>rank.get(a)-rank.get(b));
 // Start at the best supported title so interleaved subjects stay separate.
 const seeds=events.filter(e=>loose.has(e.id)&&near.has(e.id));
 seeds.sort((a,b)=>near.get(b.id).size-near.get(a.id).size);
 for(const e of seeds){
   if(!loose.has(e.id))continue;
   const matches=[...near.get(e.id).keys()].filter(id=>loose.has(id));
   if(!matches.length)continue;
   const ids=[e.id,...matches].sort((a,b)=>rank.get(a)-rank.get(b));
   groups.push({id:newGroupId('g'+groups.length),title:String(label(e)??''),ids});
   for(const id of ids)loose.delete(id);
 }
}
function capSections(sections,byId){
 if(sections.length<=MAP_LIMITS.sections)return sections;
 return sections.map((section,index)=>({
   section,index,
   newest:Math.max(0,...section.ids.map(id=>byId.get(id)?.time??0)),
 })).sort((a,b)=>b.section.ids.length-a.section.ids.length||b.newest-a.newest||a.index-b.index)
   .slice(0,MAP_LIMITS.sections).map(entry=>entry.section);
}
// Map preliminary project connections to final theme IDs. Keep source pages
// that belong to either theme, including evidence in an "answers" target.
export function remapConnections(groups,projectGroupIds,usableIds){
 for(const group of groups){
   const connections=group.recap?.connections;
   if(!Array.isArray(connections)||!connections.length)continue;
   group.recap.connections=connections.map(c=>{
     const out={text:c.text};
     if(c.kind)out.kind=c.kind;
     if(c._otherProject&&projectGroupIds.has(c._otherProject)){
       const mapped=projectGroupIds.get(c._otherProject);
       if(mapped!==group.id)out.other=mapped;
     }
         if(c._sourceIds?.length){
      const sourceIds=[...new Set(c._sourceIds.filter(id=>usableIds.has(id)))].slice(0,MAP_LIMITS.events);
      if(sourceIds.length)out.sourceIds=sourceIds;
    }
    return out;
   }).slice(0,Math.min(3,MAP_LIMITS.recapConnections));
 }
}
function normalizeAnalyzeEvents(events){
 if(!Array.isArray(events)||!events.length||events.length>MAP_LIMITS.events)throw Error('Select between 1 and 2,000 visits.');
 const normalized=[],seen=new Set();
 for(const e of events){
   if(!e||typeof e!=='object'||Array.isArray(e)||typeof e.id!=='string'||!SAFE_MAP_ID.test(e.id)||
     typeof e.time!=='number'||!Number.isFinite(e.time)||e.time<=0||e.time>=8640000000000000){
     throw Error('Each visit needs a valid id, time, and page address.');
   }
   if(e.id==='loose')throw Error('Visit id "loose" is reserved for ungrouped pages.');
   if(seen.has(e.id))throw Error('Each visit needs a unique id.');
   seen.add(e.id);
   if(e.failed!==undefined&&typeof e.failed!=='boolean')throw Error('Each visit needs a valid failed flag.');
   for(const key of ['pageTitle','title','description','query'])if(e[key]!=null&&typeof e[key]!=='string')throw Error('Each visit needs valid text fields.');
   if(e.headings!==undefined&&(!Array.isArray(e.headings)||!e.headings.every(h=>typeof h==='string')))throw Error('Each visit needs valid text fields.');
   // Direct callers can pass metadata that readDay would have trimmed. Keep
   // the heuristics on the same bounded, typed event contract as saved maps.
   const clean={...e};
   for(const [key,limit] of [['pageTitle',MAP_LIMITS.eventTitle],['title',MAP_LIMITS.eventTitle],['description',MAP_LIMITS.eventDescription],['query',MAP_LIMITS.eventQuery]]){
     if(typeof clean[key]==='string')clean[key]=clean[key].slice(0,limit);
   }
   if(clean.headings!==undefined)clean.headings=clean.headings.slice(0,MAP_LIMITS.eventHeadings).map(h=>h.slice(0,MAP_LIMITS.eventHeading)).filter(h=>h.trim());
   if(typeof clean.activeMs==='number'&&Number.isFinite(clean.activeMs)&&clean.activeMs>=0)clean.activeMs=Math.min(Math.round(clean.activeMs),MAP_LIMITS.eventActiveMs);
   else delete clean.activeMs;
   if(typeof clean.switches==='number'&&Number.isFinite(clean.switches)&&clean.switches>=0)clean.switches=Math.min(Math.round(clean.switches),MAP_LIMITS.eventSwitches);
   else delete clean.switches;
   if(typeof clean.titleOverride==='string'){
     const override=cleanText(clean.titleOverride,MAP_LIMITS.eventTitle);
     if(override)clean.titleOverride=override;else delete clean.titleOverride;
   }else delete clean.titleOverride;
   if(typeof clean.exactKind!=='string'||!['Page','Section','Variant','Clean link'].includes(clean.exactKind))delete clean.exactKind;
   const captureOk=(typeof clean.captureId==='string'&&clean.captureId.length>0&&clean.captureId.length<=100)||
     (typeof clean.captureId==='number'&&Number.isFinite(clean.captureId));
   if(!captureOk)delete clean.captureId;
   if(typeof clean.rich!=='boolean')delete clean.rich;
   if(clean.failed===true){
     if(!canonicalPageAddress(clean.url,{failed:true})||(clean.reopenUrl!==undefined&&clean.reopenUrl!==null)){
       throw Error('Each visit needs a valid HTTPS page address.');
     }
     normalized.push({...clean,reopenUrl:null});
     continue;
   }
   const url=clean.url===undefined?null:canonicalPageAddress(clean.url)?clean.url:null;
   const reopen=clean.reopenUrl===undefined?null:canonicalPageAddress(clean.reopenUrl)?clean.reopenUrl:null;
   if((clean.url!==undefined&&!url)||(clean.reopenUrl!==undefined&&!reopen)||(!url&&!reopen)){
     throw Error('Each visit needs a valid HTTPS page address.');
   }
   // Direct callers may pass a rich event with only reopenUrl. Build a safe
   // copy for research helpers that expect parsed url and reopenUrl fields.
   normalized.push({...clean,url:url||reopen,reopenUrl:reopen||url});
 }
 return normalized;
}
// Cap and reference-check every field analyzeDay returns so its output can be
// normalized, saved, backed up, and restored without losing data or failing.
function cleanAnalysis(groups,links,usableIds,byId){
 const groupIds=new Set(groups.map(g=>g.id));
 const cleanGroups=groups.map(g=>{
   const out={id:g.id,title:typeof g.title==='string'?g.title.slice(0,MAP_LIMITS.groupTitle):'Untitled',ids:[...new Set(g.ids??[])].filter(id=>usableIds.has(id))};
   if(typeof g.titleOverride==='string')out.titleOverride=g.titleOverride.slice(0,MAP_LIMITS.groupTitleOverride);
   if(typeof g.kind==='string'&&/^[a-z][a-z0-9-]*$/.test(g.kind))out.kind=g.kind.slice(0,MAP_LIMITS.groupKind);
   if(typeof g.reason==='string')out.reason=g.reason.slice(0,MAP_LIMITS.groupReason);
   if(typeof g.goal==='string')out.goal=g.goal.slice(0,MAP_LIMITS.groupGoal);
   if(Array.isArray(g.days)){
     const days=[...new Set(g.days.filter(day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)))].slice(0,MAP_LIMITS.days);
     if(days.length)out.days=days;
   }
   if(Array.isArray(g.sources)){
     const sources=[...new Set(g.sources.filter(id=>usableIds.has(id)))];
     if(sources.length)out.sources=sources;
   }
   if(Array.isArray(g.facts)){
     const facts=[];
     for(const f of g.facts){
       if(!f||typeof f!=='object'||typeof f.text!=='string')continue;
       const ids=[...new Set((Array.isArray(f.ids)?f.ids:[]).filter(id=>usableIds.has(id)))];
       if(!ids.length)continue;
       facts.push({text:f.text.slice(0,MAP_LIMITS.factText),ids});
       if(facts.length>=MAP_LIMITS.facts)break;
     }
     if(facts.length)out.facts=facts;
   }
   if(Array.isArray(g.sections)){
     const sections=[];
     for(const s of g.sections){
       if(!s||typeof s!=='object')continue;
       const ids=[...new Set((Array.isArray(s.ids)?s.ids:[]).filter(id=>usableIds.has(id)))];
       if(!ids.length)continue;
       const section={id:typeof s.id==='string'?s.id.slice(0,MAP_LIMITS.sectionId):'',title:typeof s.title==='string'?s.title.slice(0,MAP_LIMITS.sectionTitle):'',ids};
       if(typeof s.detail==='string')section.detail=s.detail.slice(0,MAP_LIMITS.sectionDetail);
       if(typeof s.query==='boolean')section.query=s.query;
       else if(typeof s.query==='string')section.query=s.query.slice(0,MAP_LIMITS.sectionQuery);
       sections.push(section);
       if(sections.length>=MAP_LIMITS.sections)break;
     }
     if(sections.length)out.sections=sections;
   }
   if(Array.isArray(g.options)){
     const options=[];
     for(const o of g.options){
       if(!o||typeof o!=='object'||Array.isArray(o))continue;
       const id=typeof o.id==='string'?o.id.slice(0,MAP_LIMITS.optionId):'';
       const title=typeof o.title==='string'?o.title.slice(0,MAP_LIMITS.optionTitle):'';
       const sourceIds=[...new Set((Array.isArray(o.sourceIds)?o.sourceIds:[]).filter(id=>usableIds.has(id)))];
       if(!id||!title||!sourceIds.length)continue;
       options.push({id,title,sourceIds});
       if(options.length>=MAP_LIMITS.options)break;
     }
     if(options.length)out.options=options;
   }
   if(g.nextQuestion&&typeof g.nextQuestion==='object'){
     const q=g.nextQuestion;
     if(typeof q.text==='string'&&q.text){
       const next={text:q.text.slice(0,MAP_LIMITS.nextQuestion),ids:[...new Set((Array.isArray(q.ids)?q.ids:[]).filter(id=>usableIds.has(id)))]};
       if(typeof q.from==='string')next.from=q.from.slice(0,MAP_LIMITS.nextQuestionFrom);
       out.nextQuestion=next;
     }
   }
   if(g.recap&&typeof g.recap==='object'){
     const r=g.recap,recap={};
     for(const key of ['goal','statusText','question','shift'])if(typeof r[key]==='string'&&r[key])recap[key]=r[key].slice(0,MAP_LIMITS.recapText);
     if(typeof r.status==='string'&&r.status)recap.status=r.status.slice(0,MAP_LIMITS.recapStatus);
     const found=[];
     for(const f of Array.isArray(r.found)?r.found:[]){
       if(!f||typeof f!=='object'||typeof f.text!=='string'||!usableIds.has(f.sourceId))continue;
       found.push({text:f.text.slice(0,MAP_LIMITS.recapText),sourceId:f.sourceId});
       if(found.length>=MAP_LIMITS.recapFound)break;
     }
     if(found.length)recap.found=found;
     const connections=[];
     for(const c of Array.isArray(r.connections)?r.connections:[]){
       if(typeof c==='string'){
         if(c)connections.push({text:c.slice(0,MAP_LIMITS.connectionText)});
       }else if(c&&typeof c==='object'){
         const text=typeof c.text==='string'?c.text.slice(0,MAP_LIMITS.connectionText):'';
         if(!text)continue;
         const connection={text};
         if(typeof c.kind==='string'&&c.kind)connection.kind=c.kind.slice(0,MAP_LIMITS.connectionKind);
         if(typeof c.other==='string'&&groupIds.has(c.other)&&c.other!==g.id)connection.other=c.other;
         const sourceIds=[...new Set((Array.isArray(c.sourceIds)?c.sourceIds:[]).filter(id=>usableIds.has(id)))];
         if(sourceIds.length)connection.sourceIds=sourceIds;
         connections.push(connection);
       }
       if(connections.length>=Math.min(3,MAP_LIMITS.recapConnections))break;
     }
     if(connections.length)recap.connections=connections;
     if(Array.isArray(r.options)){
       const options=[...new Set(r.options.filter(o=>typeof o==='string'&&o).map(o=>o.slice(0,MAP_LIMITS.optionTitle)))].slice(0,MAP_LIMITS.options);
       if(options.length)recap.options=options;
     }
     if(Object.keys(recap).length)out.recap=recap;
   }
   return out;
 }).filter(g=>g.ids.length);
 const cleanLinks=[];
 for(const l of links){
   if(!l||typeof l!=='object'||!groupIds.has(l.a)||!groupIds.has(l.b)||l.a===l.b)continue;
   const link={a:l.a,b:l.b,reason:typeof l.reason==='string'?l.reason.slice(0,MAP_LIMITS.linkReason):'',ids:[...new Set((Array.isArray(l.ids)?l.ids:[]).filter(id=>usableIds.has(id)))]};
   if(typeof l.score==='number'&&Number.isFinite(l.score)&&Math.abs(l.score)<=1000000)link.score=l.score;
   cleanLinks.push(link);
   if(cleanLinks.length>=MAP_LIMITS.links)break;
 }
 return {groups:cleanGroups,links:cleanLinks};
}
export function analyzeDay(events,encode,pasted=false,corrections={}){
 const usableEvents=normalizeAnalyzeEvents(events).sort((a,b)=>a.time-b.time||(a.id<b.id?-1:a.id>b.id?1:0));
 const byId=new Map(usableEvents.map(e=>[e.id,e]));
 // A map needs at least one usable page. Failed rows stay in backups, but an
 // all-failed map cannot satisfy the save and restore invariants.
 if(!usableEvents.some(e=>e&&!e.failed))throw Error('No usable pages to map. Blocked pages stay in backups, but this day needs at least one usable page.');
 const usableIds=new Set(usableEvents.filter(e=>!e.failed).map(e=>e.id));
 const usedGroupIds=new Set(usableEvents.map(e=>e.id));
 const newGroupId=base=>{
   let id=String(base||'g').slice(0,MAP_LIMITS.idLength);
   if(!SAFE_MAP_ID.test(id))id='g';
   let candidate=id,index=1;
   while(usedGroupIds.has(candidate)){
     const suffix='-'+(++index);
     candidate=id.slice(0,MAP_LIMITS.idLength-suffix.length)+suffix;
   }
   usedGroupIds.add(candidate);
   return candidate;
 };
 const {projects}=inferProjects(contextualize(usableEvents,encode),corrections,encode);
 // Enforce one owner per usable event even if an upstream rule or merge
 // returns overlapping source ids. Empty groups are dropped.
 const claimed=new Set(),groups=[],projectGroupIds=new Map();
 for(const p of projects){
   const ids=[...new Set((p.sourceIds??[]).filter(id=>byId.has(id)&&!byId.get(id).failed&&!claimed.has(id)))].sort((a,b)=>byId.get(a).time-byId.get(b).time);
   if(!ids.length)continue;
   const idSet=new Set(ids);
   const group={id:newGroupId('g'+groups.length),title:String(p.title??'').slice(0,MAP_LIMITS.groupTitle),ids};
   projectGroupIds.set(p.id,group.id);
   if(p.kind)group.kind=p.kind;
   if(p.reason)group.reason=p.reason;
   if(p.days?.length)group.days=p.days;
   if(p.goal)group.goal=p.goal;
   const sources=(p.sources??[]).filter(id=>idSet.has(id));
   if(sources.length)group.sources=sources;
   const facts=(p.facts??[]).map(f=>({text:f.text,ids:(f.ids??[]).filter(id=>idSet.has(id))})).filter(f=>typeof f.text==='string'&&f.ids.length);
   if(facts.length)group.facts=facts.slice(0,MAP_LIMITS.facts);
   const sections=(p.sections??[]).map(s=>({
     id:s.id,title:s.title,ids:[...new Set((s.sourceIds??s.ids??[]).filter(id=>idSet.has(id)))],detail:s.detail,query:s.query,
   })).filter(s=>s.ids.length);
   if(sections.length)group.sections=capSections(sections,byId);
   const options=(p.options??[]).map(o=>{
     if(Array.isArray(o)&&o.length===2)return {id:String(o[0]),title:String(o[1]),sourceIds:[]};
     if(!o||typeof o!=='object')return null;
     return {
       id:typeof o.id==='string'?o.id:String(o.id??''),
       title:typeof o.title==='string'?o.title:String(o.title??''),
       sourceIds:[...new Set((o.sourceIds??o.ids??[]).filter(id=>idSet.has(id)))],
     };
   }).filter(o=>o&&o.id&&o.title&&o.sourceIds.length);
   if(options.length)group.options=options.slice(0,MAP_LIMITS.options);
   if(p.nextQuestion?.text)group.nextQuestion={text:p.nextQuestion.text,ids:(p.nextQuestion.sourceIds??[]).filter(id=>idSet.has(id)),from:p.nextQuestion.from??p.nextQuestion.id};
   if(p.recap){
     const r=p.recap;
     group.recap={goal:r.goal,status:r.status,statusText:r.statusText,question:r.question,shift:r.shift,
       found:(r.found??[]).filter(f=>f&&f.text&&idSet.has(f.sourceId)).map(f=>({text:f.text,sourceId:f.sourceId})),
       connections:(r.connections??[]).map(c=>{
         if(typeof c==='string')return c?{text:c}:null;
         if(!c||typeof c!=='object'||!c.text)return null;
         const out={text:String(c.text)};
         if(typeof c.kind==='string'&&c.kind)out.kind=c.kind;
         if(typeof c.other==='string'&&c.other)out._otherProject=c.other;
         if(Array.isArray(c.sourceIds))out._sourceIds=c.sourceIds.filter(id=>typeof id==='string');
         return out;
       }).filter(Boolean).slice(0,3)};
     if(Array.isArray(r.options)){
       const options=[...new Set(r.options.filter(o=>typeof o==='string'&&o).map(o=>o.slice(0,MAP_LIMITS.optionTitle)))].slice(0,MAP_LIMITS.options);
       if(options.length)group.recap.options=options;
     }
     if(r.question&&!group.nextQuestion)group.nextQuestion={text:r.question,ids:[p.questionSource].filter(id=>idSet.has(id))};
   }
   ids.forEach(id=>claimed.add(id));
   groups.push(group);
 }
 // Project IDs change when groups are finalized. Map connection targets to
 // final group IDs and keep source pages from either theme.
 remapConnections(groups,projectGroupIds,new Set(usableEvents.filter(e=>e&&!e.failed).map(e=>e.id)));
 // Every usable event must sit in exactly one group. Unassigned rows go to
 // loose, and query-only rows keep their own groups.
 const loose=new Set(usableEvents.filter(e=>e&&!e.failed&&!claimed.has(e.id)).map(e=>e.id)),extra=new Map();
 if(pasted&&loose.size&&!usableEvents.some(e=>e.query))groupReadingList(usableEvents,groups,loose,encode,newGroupId);
 for(const e of usableEvents)if(loose.has(e.id)&&e.query){
   const key=e.query.toLowerCase();
   if(!extra.has(key))extra.set(key,{id:newGroupId('q'+e.id),title:String(e.query).slice(0,MAP_LIMITS.groupTitle),ids:[]});
   extra.get(key).ids.push(e.id);loose.delete(e.id);
 }
 groups.push(...extra.values());
 groups.sort((a,b)=>b.ids.length-a.ids.length);
 const links=suggestLinks(groups,byId,encode);
 // Keep every loose visit in the map. Dropping duplicate addresses here left
 // events with no group, so backup restore rejected the map.
 const looseIds=usableEvents.filter(e=>loose.has(e.id)&&!claimed.has(e.id)).map(e=>e.id);
 if(looseIds.length)groups.push({id:newGroupId('loose'),title:'Other pages',ids:looseIds});
 return cleanAnalysis(groups,links,usableIds,byId);
}

// Rank distinct destinations, leaving exact title and URL matching to the
// immediate text search. No query or embedding is added to the saved map.
export function relatedPages(events,phrase,encode){
 const text=typeof phrase==='string'?phrase.trim().slice(0,180):'';
 if(!text||typeof encode!=='function'||!Array.isArray(events))return [];
 const needle=encode(text),best=new Map();
 for(const e of events){
   const url=e?.reopenUrl||e?.url;
   if(!e||e.failed||!url)continue;
   const text=String(label(e)??'');
   if(!text)continue;
   const score=similarity(needle,encode(text));
   if(score<.4||best.get(url)?.score>score)continue;
   best.set(url,{id:e.id,score});
 }
 return [...best.values()].sort((a,b)=>b.score-a.score).slice(0,8).map(x=>x.id);
}

export function insights(events,groups,links=[]){
 // Insights depend on visit order, not on the order of the saved array.
 const ordered=(Array.isArray(events)?events:[]).filter(e=>e&&typeof e==='object')
   .sort((a,b)=>(Number(a.time)||0)-(Number(b.time)||0)||(a.id<b.id?-1:a.id>b.id?1:0));
 const freq=new Map(),questions=new Map();
 const owner=new Map(groups.flatMap(g=>g.ids.map(id=>[id,g.id])));
 let run=[],longest=[];
 for(const e of ordered){
   const text=String(label(e)??'');
   if(text)for(const w of threadText(text).words.values())freq.set(w,(freq.get(w)||0)+1);
   if(e.query){
     const key=e.query.toLowerCase();
     if(!questions.has(key))questions.set(key,{text:e.query,ids:[]});
     questions.get(key).ids.push(e.id);
   }
   if(owner.get(e.id)==='loose'){
     run.push(e.id);if(run.length>longest.length)longest=run;
   }else run=[];
 }
 const all=[...questions.values()].sort((a,b)=>b.ids.length-a.ids.length);
 const pivots=[];
 const PIVOT_LIMIT=200;
 const qEvents=ordered.filter(e=>e.query).sort((a,b)=>a.time-b.time||(a.id<b.id?-1:a.id>b.id?1:0));
 // Tokenize each search once and index prior searches by word. A pivot needs
 // two shared words, so pairs with one shared word never enter the scan.
 const searchTokens=qEvents.map(q=>[...threadText(q.query).words.keys()].filter(w=>w.length>=3));
 const postings=new Map();
 for(let j=0;j<searchTokens.length;j++)for(const word of searchTokens[j]){
   if(!postings.has(word))postings.set(word,[]);
   postings.get(word).push(j);
 }
 for(let i=0;i<qEvents.length&&pivots.length<PIVOT_LIMIT;i++){
   const a=searchTokens[i];
   if(a.length<2)continue;
   const aSet=new Set(a),counts=new Map();
   for(const word of aSet){
     const list=postings.get(word);
     // Skip entries at or before i without scanning a long shared prefix.
     let low=0,high=list.length;
     while(low<high){const mid=(low+high)>>1;if(list[mid]<=i)low=mid+1;else high=mid}
     for(let k=low;k<list.length;k++)counts.set(list[k],(counts.get(list[k])||0)+1);
   }
   const candidates=[...counts].filter(([,n])=>n>=2).map(([j])=>j).sort((x,y)=>x-y);
   for(const j of candidates){
     if(qEvents[j].time-qEvents[i].time<60000)continue;
     const bSet=new Set(searchTokens[j]);
     const added=searchTokens[j].filter(w=>!aSet.has(w));
     if(!added.length)continue;
     const shared=a.filter(w=>bSet.has(w));
     pivots.push({from:qEvents[i].query,to:qEvents[j].query,shared,added});
     if(pivots.length>=PIVOT_LIMIT)break;
   }
 }
 const questionsById=new Set(qEvents.map(e=>e.id));
 const covered=new Set(),last=new Map();
 for(const e of ordered){
   const home=owner.get(e.id);
   if(e.query)last.set(home,e.id);
   else if(last.has(home))covered.add(owner.get(e.linkParentId)===home&&questionsById.has(e.linkParentId)?e.linkParentId:last.get(home));
 }
 const open=all.filter(q=>!q.ids.some(id=>covered.has(id)));
 const theme=id=>groups.find(g=>g.id===id);
 const name=g=>g.titleOverride||g.title;
 const prompts=links.filter(l=>l.reason&&theme(l.a)&&theme(l.b)).slice(0,2).map(l=>
   'How does “'+l.reason+'” connect '+name(theme(l.a))+' with '+name(theme(l.b))+'?');
 for(const q of all.filter(q=>q.ids.length>1))prompts.push('What did the later results add to “'+q.text+'”?');
 for(const g of groups.filter(g=>g.id!=='loose'&&g.ids.length>1).slice(0,3)){
   const sources=ordered.filter(e=>!e.query&&g.ids.includes(e.id));
   if(sources.length>1)prompts.push('Do “'+label(sources[0])+'” and “'+label(sources[1])+'” disagree?');
 }
 const nextActions=[];
 for(const q of open.slice(0,3)) nextActions.push({type:'question',text:'Revisit “'+q.text+'” — still open.',ids:q.ids});
 for(const p of pivots.slice(0,2)) nextActions.push({type:'pivot',text:'Compare “'+p.from+'” with “'+p.to+'”.',ids:[]});
 return {words:[...freq].sort((a,b)=>b[1]-a[1]).slice(0,10),repeated:all.filter(q=>q.ids.length>1),
  open,detour:longest,prompts:prompts.slice(0,4),pivots,nextActions};
}
