import {researchAddress,cleanText} from '../../apps/extension/projects-capture.mjs';
import {MAP_LIMITS} from './limits.mjs';

// Parse pasted URLs and optional titles without visiting any of the addresses.
export function linksFromText(text,now=Date.now()){
 const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(lines.length>2000)throw Error('Paste up to 2,000 addresses at once.');
 const events=[];let skipped=0;
 for(const line of lines){
   const match=line.match(/https:\/\/[^\s<>"]+/i);
   if(!match){skipped++;continue}
   const url=match[0].replace(/[.,;]+$/,'');
   let info;
   try{info=researchAddress(url)}catch{}
   if(!info?.reopenUrl){skipped++;continue}
   const u=new URL(info.reopenUrl);
   const title=cleanText(line.replace(match[0],'').replace(/^[\s|:–—-]+|[\s|:–—-]+$/gu,''))||
     cleanText(u.pathname.split('/').filter(Boolean).at(-1)?.replace(/[-_]+/g,' '))||u.hostname;
   events.push({url:info.reopenUrl,title,time:now-lines.length+events.length});
 }
 if(!events.length)throw Error('Paste at least one eligible public HTTPS link. Private addresses and unknown parameters are skipped.');
 return {events,skipped};
}

const EVENT_FIELDS=['description','query','rich','headings','activeMs','switches','exactKind','titleOverride'];

function backupEvent(e){
 const out={id:e.id,url:e.url??e.reopenUrl??null,reopenUrl:e.reopenUrl??null,
   title:e.pageTitle??e.title??'',time:e.time,failed:e.failed===true};
 for(const key of ['linkParentId','sameTabParentId',...EVENT_FIELDS])if(e[key]!==undefined)out[key]=e[key];
 const captureId=e.captureId;
 if((typeof captureId==='string'&&captureId.length>0&&captureId.length<=100)||
   (typeof captureId==='number'&&Number.isFinite(captureId)))out.captureId=captureId;
 return out;
}

const eventKey=e=>{
 // A failed page has no reopen address, but keeps its safe base address.
 const url=e.reopenUrl===undefined?e.url:e.reopenUrl??e.url;
 return Math.round(Number(e.time))+'|'+String(url??'null');
};

export function mapFile(state){
 const {events,groups,notes,hidden,expanded,links,positions,name}=state;
 return {format:'thread-map',version:2,events:events.map(backupEvent),groups,
   notes,hidden,expanded,links,positions,name,steps:state.steps??[],pasted:!!state.pasted};
}

// All URLs come from the freshly filtered visits. Treat every imported label
// as plain text and remap all identifiers, including references in notes.
// Backups can hold every research field the app shows, not just titles.
export function restoreMap(file,events){
 const invalid=()=>{throw Error('Invalid or incomplete Thread map. Open a complete Thread map backup.')};
 if(file?.format!=='thread-map'||![1,2].includes(file.version)||!Array.isArray(file.events)||!Array.isArray(events))invalid();
 if(!events.length||file.events.length!==events.length||events.length>2000)invalid();
 const list=(v,max=2000)=>{if(!Array.isArray(v)||v.length>max)invalid();return v};
 const optionalList=(v,max=2000)=>v===undefined?[]:list(v,max);
 const text=(s,n=600)=>typeof s==='string'&&s.length<=n?s:invalid();
 const finite=(n,max=1000000)=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=max;
 const ids=new Map(),eventIds=new Set();
 function remember(old,id){
   if(typeof old!=='string'||!/^[-a-zA-Z0-9]{1,80}$/.test(old)||ids.has(old))invalid();
   ids.set(old,id);
 }
 // Match backup events to the freshly filtered visits by time and address.
 // Array position is not trusted because the import sorts rows by visit time.
 const fresh=new Map(events.map(e=>[e.id,e]));
 if(fresh.size!==events.length)invalid();
 const slots=new Map();
 for(const e of events){
   if(!e||typeof e!=='object'||typeof e.id!=='string'||!e.id||!Number.isFinite(Number(e.time)))invalid();
   const key=eventKey(e);
   if(!slots.has(key))slots.set(key,[]);
   slots.get(key).push(e.id);
 }
 for(const e of file.events){
   if(!e||typeof e!=='object')invalid();
   const key=eventKey(e);
   const id=slots.get(key)?.shift();
   if(!id)invalid();
   const witness=fresh.get(id);
   if(!!witness.failed!==(e.failed===true))invalid();
   remember(e.id,id);
   eventIds.add(e.id);
 }
 for(const rest of slots.values())if(rest.length)invalid();
 const visit=id=>typeof id==='string'&&eventIds.has(id)?ids.get(id):invalid();
 const ref=id=>typeof id==='string'?ids.get(id)||invalid():invalid();
 const occupied=new Set();
 const fileGroups=list(file.groups,Math.max(2000,events.length*2));
 // Register every group id before reading recap connections so a connection
 // can point to a theme that appears later in the backup.
 const groupIds=fileGroups.map((g,i)=>{
   if(!g||typeof g!=='object')invalid();
   const id=g.id==='loose'?'loose':'g'+i;
   remember(g.id,id);
   return id;
 });
 const groups=fileGroups.map((g,i)=>{
   const id=groupIds[i];
   const members=list(g.ids,events.length).map(visit);
   if(!members.length)invalid();
   for(const v of members){if(occupied.has(v)||fresh.get(v)?.failed)invalid();occupied.add(v)}
   const title=text(g.title??g.titleOverride,MAP_LIMITS.groupTitle);
   const result={id,title,ids:members};
   if(g.titleOverride!==undefined)result.titleOverride=text(g.titleOverride);
   if(g.kind!==undefined){
     const kind=text(g.kind,40);
     if(!/^[a-z][a-z0-9-]*$/.test(kind))invalid();
     result.kind=kind;
   }
   if(g.reason!==undefined)result.reason=text(g.reason,1000);
   if(g.days!==undefined)result.days=list(g.days,4000).map(day=>{
     if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))invalid();
     return day;
   });
   if(g.goal!==undefined)result.goal=text(g.goal,2000);
   if(g.sources!==undefined)result.sources=list(g.sources,events.length).map(visit);
   if(g.facts!==undefined)result.facts=list(g.facts,MAP_LIMITS.facts).map(f=>{
     if(!f||typeof f!=='object')invalid();
     return {text:text(f.text,1500),ids:list(f.ids,events.length).map(visit)};
   });
   if(g.sections!==undefined)result.sections=list(g.sections,MAP_LIMITS.sections).map(s=>{
     if(!s||typeof s!=='object')invalid();
     const section={id:text(s.id??'',80),title:text(s.title??'',300),ids:list(s.sourceIds??s.ids??[],events.length).map(visit)};
     if(s.detail!==undefined&&s.detail!==null)section.detail=text(s.detail,1000);
     if(typeof s.query==='string')section.query=text(s.query,240);
     else if(typeof s.query==='boolean')section.query=s.query;
     return section;
   });
   if(g.nextQuestion!==undefined&&g.nextQuestion!==null){
     const q=g.nextQuestion;
     if(typeof q!=='object'||Array.isArray(q))invalid();
     const next={text:text(q.text,600),ids:list(q.ids??[],events.length).map(visit)};
     if(typeof q.from==='string')next.from=text(q.from,80);
     result.nextQuestion=next;
   }
   if(g.recap!==undefined&&g.recap!==null){
     const r=g.recap;
     if(typeof r!=='object'||Array.isArray(r))invalid();
     const recap={};
     for(const key of ['goal','statusText','question','shift']){
       if(r[key]!==undefined&&r[key]!==null)recap[key]=text(r[key],1200);
     }
     if(typeof r.status==='string')recap.status=text(r.status,40);
     if(r.found!==undefined)recap.found=list(r.found,MAP_LIMITS.recapFound).map(f=>{
       if(!f||typeof f!=='object')invalid();
       return {text:text(f.text,1200),sourceId:visit(f.sourceId)};
     });
     if(r.connections!==undefined)recap.connections=list(r.connections,MAP_LIMITS.recapConnections).map(c=>{
       if(typeof c==='string')return {text:text(c,1000)};
       if(!c||typeof c!=='object')invalid();
       const out={text:text(c.text??'',1000)};
       if(typeof c.kind==='string')out.kind=text(c.kind,40);
       if(c.other!==undefined)out.other=ref(c.other);
       if(c.sourceIds!==undefined)out.sourceIds=list(c.sourceIds,events.length).map(visit);
       return out;
     });
     result.recap=recap;
   }
   if(g.options!==undefined)result.options=list(g.options,MAP_LIMITS.options).map(o=>{
     if(Array.isArray(o)&&o.length===2)return {id:text(o[0],80),title:text(o[1],300)};
     if(!o||typeof o!=='object')invalid();
     const out={id:text(o.id,80),title:text(o.title,300)};
     if(o.sourceIds!==undefined)out.sourceIds=list(o.sourceIds,events.length).map(visit);
     return out;
   });
   return result;
 });
 const required=events.filter(e=>!e.failed).length;
 if(occupied.size!==required)invalid();
 const notes=list(file.notes,2000).map((n,i)=>{
   if(!n||typeof n!=='object')invalid();
   const id='n'+i;remember(n.id,id);
   const out={id,title:text(n.title??'',600),kind:n.kind==='word'?'word':'note'};
   if(n.titleOverride!==undefined)out.titleOverride=text(n.titleOverride,600);
   return out;
 });
 const links=list(file.links,6000).map(l=>{
   if(!l||typeof l!=='object')invalid();
   const out={a:ref(l.a),b:ref(l.b),user:!!l.user,reason:text(l.reason??'',200),ids:list(l.ids??[],events.length).map(visit)};
   if(l.score!==undefined){if(!finite(l.score,1000000))invalid();out.score=l.score}
   return out;
 });
 const hidden=list(file.hidden,6000).flatMap(key=>{
   const parts=text(key,200).split(':');
   return parts.length===2&&parts.every(id=>ids.has(id))?[parts.map(ref).sort().join(':')]:[];
 });
 if(file.positions!==undefined&&(typeof file.positions!=='object'||file.positions===null||Array.isArray(file.positions)))invalid();
 const positions={};
 for(const [key,pos] of Object.entries(file.positions??{})){
   if(!ids.has(key))continue;
   if(!pos||typeof pos!=='object'||!finite(pos.x)||!finite(pos.y))invalid();
   positions[ref(key)]={x:pos.x,y:pos.y};
 }
 const steps=list(file.steps??[],2000).map(s=>{
   if(!s||typeof s!=='object')invalid();
   const target=ref(s.target),body=text(s.body,280).trim();
   if(!body||typeof s.done!=='boolean')invalid();
   return {target,body,done:s.done};
 });
 return {events,groups,notes,links,positions,hidden,steps,pasted:file.pasted===true,
   expanded:optionalList(file.expanded,4000).map(ref),name:text(file.name??'',100)};
}
