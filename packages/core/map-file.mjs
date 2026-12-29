import {researchAddress,cleanText,canonicalPageAddress} from './capture.mjs';
import {MAP_LIMITS,SAFE_MAP_ID} from './limits.mjs';

// Remove sentence punctuation, quotes, and unmatched closing brackets from a
// pasted URL. Balanced parentheses stay so titles such as Wikipedia's
// "Python_(programming_language)" keep their address.
function cleanPastedUrl(raw){
 let url=raw.trim();
 const trimPunctuation=()=>{url=url.replace(/[.,;:!?'"`]+$/u,'')};
 trimPunctuation();
 let changed=true;
 while(changed){
   changed=false;
   for(const [open,close] of [['(',')'],['[',']'],['{','}']]){
     if(!url.endsWith(close))continue;
     const opens=url.split(open).length-1,closes=url.split(close).length-1;
     if(closes>opens){
       url=url.slice(0,-1);
       trimPunctuation();
       changed=true;
     }
   }
 }
 return url;
}
// Remove leftover title wrappers after the URL is stripped. Return an empty
// string for punctuation-only leftovers so the slug or host becomes the title.
function cleanPastedTitle(value){
 let title=String(value??'').trim().replace(/^[\s|:–—-]+|[\s|:–—-]+$/gu,'');
 title=title.replace(/^\[/,'').replace(/\]\(\s*$/,'');
 title=title.replace(/^[<"'`]+/u,'').replace(/[>"'`]+$/u,'');
 let changed=true;
 while(changed){
   changed=false;
   for(const [open,close] of [['(',')'],['[',']'],['{','}']]){
     if(title.startsWith(open)&&!title.includes(close)){title=title.slice(1).trim();changed=true;}
     if(title.endsWith(close)&&!title.includes(open)){title=title.slice(0,-1).trim();changed=true;}
     if(title.endsWith(open)&&title.split(open).length>title.split(close).length){title=title.slice(0,-1).trim();changed=true;}
   }
 }
 title=title.replace(/^[\s|:–—-]+|[\s|:–—-]+$/gu,'');
 return /[\p{L}\p{N}]/u.test(title)?title:'';
}
// Parse pasted URLs and optional titles without visiting any of the addresses.
export function linksFromText(text,now=Date.now()){
 const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(lines.length>2000)throw Error('Paste up to 2,000 addresses at once.');
 const parsed=lines.map(line=>({line,matches:[...line.matchAll(/https?:\/\/[^\s<>"]+/gi)]}));
 if(parsed.reduce((total,{matches})=>total+matches.length,0)>2000)throw Error('Paste up to 2,000 addresses at once.');
 const events=[];let skipped=0;
 for(const {line,matches} of parsed){
   if(!matches.length){skipped++;continue}
   const httpsMatches=matches.filter(match=>/^https:\/\//i.test(match[0]));
   skipped+=matches.length-httpsMatches.length;
   if(!httpsMatches.length)continue;
   const leftover=httpsMatches.length===1?line.replace(/https?:\/\/[^\s<>"]+/gi,''):'';
   for(const match of httpsMatches){
     const url=cleanPastedUrl(match[0]);
     let info;
     try{info=researchAddress(url)}catch{}
     if(!info?.reopenUrl){skipped++;continue}
     const u=new URL(info.reopenUrl);
     const pastedTitle=httpsMatches.length===1?leftover:'';
     const title=cleanText(cleanPastedTitle(pastedTitle))||
       cleanText(u.pathname.split('/').filter(Boolean).at(-1)?.replace(/[-_]+/g,' '))||u.hostname;
     events.push({url:info.reopenUrl,title,time:now-lines.length+events.length});
   }
 }
 if(!events.length)throw Error('Paste at least one eligible public HTTPS link. Private addresses and unknown parameters are skipped.');
 return {events,skipped};
}

const EVENT_FIELDS=['description','query','rich','headings','activeMs','switches','exactKind','titleOverride'];

function backupEvent(e){
 const out={id:e.id,url:e.url??e.reopenUrl??null,reopenUrl:e.reopenUrl??null,
   title:e.pageTitle??e.title??'',time:e.time,failed:e.failed===true};
 for(const key of ['linkParentId','sameTabParentId',...EVENT_FIELDS])if(e[key]!==undefined)out[key]=e[key];
 if(typeof e.tabId==='number'&&Number.isFinite(e.tabId)&&e.tabId>=0&&e.tabId<=Number.MAX_SAFE_INTEGER)out.tabId=e.tabId;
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

function copy(value){
 if(value===undefined)return value;
 return typeof structuredClone==='function'?structuredClone(value):JSON.parse(JSON.stringify(value));
}

export function mapFile(state){
 const {events,groups,notes,hidden,expanded,links,positions,name}=state;
 // A backup is an independent snapshot. Mutating it must not change the live map.
   return {format:'thread-map',version:2,events:events.map(e=>copy(backupEvent(e))),
    groups:copy(groups),notes:copy(notes),hidden:copy(hidden),expanded:copy(expanded),
    links:copy(links),positions:copy(positions),name,steps:copy(state.steps??[]),
    sources:copy(state.sources??[]),demo:state.demo===true,pasted:!!state.pasted};
}

// All URLs come from the freshly filtered visits. Treat every imported label
// as plain text and remap all identifiers, including references in notes.
// Backups can hold every research field the app shows, not just titles.
export function restoreMap(file,events){
 const invalid=()=>{throw Error('Invalid or incomplete Thread map. Open a complete Thread map backup.')};
 if(file?.format!=='thread-map'||![1,2].includes(file.version)||!Array.isArray(file.events)||!Array.isArray(events))invalid();
 if(!events.length||file.events.length!==events.length||events.length>MAP_LIMITS.events)invalid();
 const list=(v,max=MAP_LIMITS.events)=>{if(!Array.isArray(v)||v.length>max)invalid();return v};
 const optionalList=(v,max=MAP_LIMITS.events)=>v===undefined?[]:list(v,max);
 const text=(s,n=MAP_LIMITS.groupTitle)=>typeof s==='string'&&s.length<=n?s:invalid();
 const finite=(n,max=1000000)=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=max;
 const validTime=t=>typeof t==='number'&&Number.isInteger(t)&&t>0&&t<8640000000000000;
 const ids=new Map(),eventIds=new Set();
 function remember(old,id){
   if(typeof old!=='string'||!SAFE_MAP_ID.test(old)||ids.has(old))invalid();
   ids.set(old,id);
 }
 // Match backup events to the freshly filtered visits by time and address.
 // Array position is not trusted because the import sorts rows by visit time.
 for(const e of events){
   if(!e||typeof e!=='object'||Array.isArray(e)||typeof e.id!=='string'||!e.id||!validTime(e.time))invalid();
 }
 const fresh=new Map(events.map(e=>[e.id,e]));
 if(fresh.size!==events.length)invalid();
 const slots=new Map();
 for(const e of events){
   const key=eventKey(e);
   if(!slots.has(key))slots.set(key,[]);
   slots.get(key).push(e.id);
 }
 for(const e of file.events){
   if(!e||typeof e!=='object'||!validTime(e.time))invalid();
   const key=eventKey(e);
   const id=slots.get(key)?.shift();
   if(!id)invalid();
   const witness=fresh.get(id);
   if(!!witness.failed!==(e.failed===true))invalid();
   if(e.tabId!==undefined){
     if(typeof e.tabId!=='number'||!Number.isFinite(e.tabId)||e.tabId<0||e.tabId>Number.MAX_SAFE_INTEGER)invalid();
     witness.tabId=e.tabId;
   }
   remember(e.id,id);
   eventIds.add(e.id);
 }
 for(const rest of slots.values())if(rest.length)invalid();
 const visit=id=>typeof id==='string'&&eventIds.has(id)?ids.get(id):invalid();
 const ref=id=>typeof id==='string'?ids.get(id)||invalid():invalid();
 // Failed backup rows stay in events but cannot be theme evidence or targets.
 const eventRef=id=>{const mapped=ref(id);return fresh.get(mapped)?.failed?null:mapped};
 const usableVisits=(value,max=MAP_LIMITS.events)=>list(value,max).map(visit).filter(mapped=>!fresh.get(mapped)?.failed);
 // Read both reference aliases accepted by save validation and normalization.
 const refLists=(obj,max=events.length)=>{
   const hasIds=obj.ids!==undefined,hasSourceIds=obj.sourceIds!==undefined;
   const idList=hasIds?usableVisits(obj.ids,max):[];
   const sourceList=hasSourceIds?usableVisits(obj.sourceIds,max):[];
   const rawRefs=(hasIds&&obj.ids.length>0)||(hasSourceIds&&obj.sourceIds.length>0);
   return {hasIds,hasSourceIds,rawRefs,idList,sourceList};
 };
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
 const groupIdSet=new Set(groupIds);
 const groups=fileGroups.map((g,i)=>{
   const id=groupIds[i];
   const members=list(g.ids,events.length).map(visit);
   if(!members.length)invalid();
   for(const v of members){if(occupied.has(v)||fresh.get(v)?.failed)invalid();occupied.add(v)}
   const title=text(g.title??g.titleOverride,MAP_LIMITS.groupTitle);
   const result={id,title,ids:members};
   if(g.titleOverride!==undefined)result.titleOverride=text(g.titleOverride,MAP_LIMITS.groupTitleOverride);
   if(g.kind!==undefined){
     const kind=text(g.kind,MAP_LIMITS.groupKind);
     if(!/^[a-z][a-z0-9-]*$/.test(kind))invalid();
     result.kind=kind;
   }
   if(g.reason!==undefined)result.reason=text(g.reason,MAP_LIMITS.groupReason);
   if(g.days!==undefined)result.days=list(g.days,MAP_LIMITS.days).map(day=>{
     if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))invalid();
     return day;
   });
   if(g.goal!==undefined)result.goal=text(g.goal,MAP_LIMITS.groupGoal);
   if(g.sources!==undefined)result.sources=usableVisits(g.sources,events.length);
   if(g.facts!==undefined)result.facts=list(g.facts,MAP_LIMITS.facts).flatMap(f=>{
     if(!f||typeof f!=='object')invalid();
     const refs=refLists(f);
     if(!refs.hasIds&&!refs.hasSourceIds)invalid();
     const empty=!refs.idList.length&&!refs.sourceList.length;
     if(refs.rawRefs&&empty)return [];
     const fact={text:text(f.text,MAP_LIMITS.factText),ids:refs.hasIds?refs.idList:[...refs.sourceList]};
     if(refs.hasSourceIds)fact.sourceIds=refs.sourceList;
     return [fact];
   });
   if(g.sections!==undefined)result.sections=list(g.sections,MAP_LIMITS.sections).flatMap(s=>{
     if(!s||typeof s!=='object')invalid();
     const refs=refLists(s);
     const empty=!refs.idList.length&&!refs.sourceList.length;
     if(refs.rawRefs&&empty)return [];
     const section={id:text(s.id??'',MAP_LIMITS.sectionId),title:text(s.title??'',MAP_LIMITS.sectionTitle)};
     if(refs.hasIds||refs.hasSourceIds){
       section.ids=refs.hasIds?refs.idList:[...refs.sourceList];
       if(refs.hasSourceIds)section.sourceIds=refs.sourceList;
     }
     if(s.detail!==undefined&&s.detail!==null)section.detail=text(s.detail,MAP_LIMITS.sectionDetail);
     if(typeof s.query==='string')section.query=text(s.query,MAP_LIMITS.sectionQuery);
     else if(typeof s.query==='boolean')section.query=s.query;
     return [section];
   });
   if(g.nextQuestion!==undefined&&g.nextQuestion!==null){
     const q=g.nextQuestion;
     if(typeof q!=='object'||Array.isArray(q))invalid();
     const refs=refLists(q);
     const next={text:text(q.text,MAP_LIMITS.nextQuestion),ids:refs.hasIds?refs.idList:[]};
     if(refs.hasSourceIds)next.sourceIds=refs.sourceList;
     if(typeof q.from==='string')next.from=text(q.from,MAP_LIMITS.nextQuestionFrom);
     result.nextQuestion=next;
   }
   if(g.recap!==undefined&&g.recap!==null){
     const r=g.recap;
     if(typeof r!=='object'||Array.isArray(r))invalid();
     const recap={};
     for(const key of ['goal','statusText','question','shift']){
       if(r[key]!==undefined&&r[key]!==null)recap[key]=text(r[key],MAP_LIMITS.recapText);
     }
     if(typeof r.status==='string')recap.status=text(r.status,MAP_LIMITS.recapStatus);
     if(r.found!==undefined)recap.found=list(r.found,MAP_LIMITS.recapFound).flatMap(f=>{
       if(!f||typeof f!=='object')invalid();
       const mapped=visit(f.sourceId);
       if(fresh.get(mapped)?.failed)return [];
       const item={text:text(f.text,MAP_LIMITS.recapText),sourceId:mapped};
       if(f.ids!==undefined)item.ids=usableVisits(f.ids,events.length);
       if(f.sourceIds!==undefined)item.sourceIds=usableVisits(f.sourceIds,events.length);
       return [item];
     });
     if(r.connections!==undefined)recap.connections=list(r.connections,MAP_LIMITS.recapConnections).map(c=>{
       if(typeof c==='string')return {text:text(c,MAP_LIMITS.connectionText)};
       if(!c||typeof c!=='object')invalid();
       const out={text:text(c.text??'',MAP_LIMITS.connectionText)};
       if(typeof c.kind==='string')out.kind=text(c.kind,MAP_LIMITS.connectionKind);
       if(c.other!==undefined){
         const target=typeof c.other==='string'?ids.get(c.other):undefined;
         if(typeof target!=='string'||!groupIdSet.has(target)||target===id)invalid();
         out.other=target;
       }
       if(c.ids!==undefined)out.ids=usableVisits(c.ids,events.length);
       if(c.sourceIds!==undefined)out.sourceIds=usableVisits(c.sourceIds,events.length);
       return out;
     });
     if(r.options!==undefined)recap.options=list(r.options,MAP_LIMITS.options).map(option=>{
       if(typeof option!=='string')invalid();
       return text(option,MAP_LIMITS.optionTitle);
     });
     result.recap=recap;
   }
   if(g.options!==undefined)result.options=list(g.options,MAP_LIMITS.options).flatMap(o=>{
     if(Array.isArray(o)&&o.length===2)return [{id:text(o[0],MAP_LIMITS.optionId),title:text(o[1],MAP_LIMITS.optionTitle)}];
     if(!o||typeof o!=='object')invalid();
     const refs=refLists(o);
     const empty=!refs.idList.length&&!refs.sourceList.length;
     if(refs.rawRefs&&empty)return [];
     const out={id:text(o.id,MAP_LIMITS.optionId),title:text(o.title,MAP_LIMITS.optionTitle)};
     if(refs.hasIds)out.ids=refs.idList;
     if(refs.hasSourceIds)out.sourceIds=refs.sourceList;
     return [out];
   });
   return result;
 });
 const required=events.filter(e=>!e.failed).length;
 if(occupied.size!==required)invalid();
 const notes=optionalList(file.notes,MAP_LIMITS.notes).map((n,i)=>{
   if(!n||typeof n!=='object')invalid();
   if(n.id==='loose')invalid();
   const id='n'+i;remember(n.id,id);
   const out={id,title:text(n.title??'',MAP_LIMITS.noteTitle),kind:n.kind==='word'?'word':'note'};
   if(n.titleOverride!==undefined)out.titleOverride=text(n.titleOverride,MAP_LIMITS.noteTitleOverride);
   return out;
 });
 const links=optionalList(file.links,MAP_LIMITS.links).flatMap(l=>{
   if(!l||typeof l!=='object')invalid();
   const a=eventRef(l.a),b=eventRef(l.b);
   if(a===null||b===null||a===b)return [];
   const out={a,b,user:!!l.user,reason:text(l.reason??'',MAP_LIMITS.linkReason),ids:usableVisits(l.ids??[],Math.min(events.length,MAP_LIMITS.linkIds))};
   if(l.score!==undefined){if(!finite(l.score,1000000))invalid();out.score=l.score}
   return [out];
 });
 const hidden=[...new Set(optionalList(file.hidden,MAP_LIMITS.hidden).flatMap(key=>{
   const parts=text(key,MAP_LIMITS.hiddenKey).split(':');
   if(parts.length!==2||!parts.every(id=>ids.has(id)))return [];
   const mapped=parts.map(eventRef);
   if(mapped.some(id=>!id)||mapped[0]===mapped[1])return [];
   return [mapped.slice().sort().join(':')];
 }))].slice(0,MAP_LIMITS.hidden);
 if(file.positions!==undefined&&(typeof file.positions!=='object'||file.positions===null||Array.isArray(file.positions)))invalid();
 const positions={};
 for(const [key,pos] of Object.entries(file.positions??{})){
   if(!ids.has(key))continue;
   const mapped=eventRef(key);
   if(!mapped)continue;
   if(!pos||typeof pos!=='object'||!finite(pos.x)||!finite(pos.y))invalid();
   positions[mapped]={x:pos.x,y:pos.y};
 }
 const steps=optionalList(file.steps,MAP_LIMITS.steps).flatMap(s=>{
   if(!s||typeof s!=='object')invalid();
   const target=eventRef(s.target),body=text(s.body,MAP_LIMITS.stepBody).trim();
   if(!body||typeof s.done!=='boolean')invalid();
   return target?[{target,body,done:s.done}]:[];
 });
 const rawSources=file.sources===undefined?[]:file.sources;
 if(!Array.isArray(rawSources)||rawSources.length>Math.min(MAP_LIMITS.sources,events.length))invalid();
 const sources=rawSources.map(pair=>{
   if(!Array.isArray(pair)||pair.length!==2)invalid();
   const [captureId,address]=pair;
   const captureOk=captureId===undefined||captureId===null||
     (typeof captureId==='string'&&captureId.length>0&&captureId.length<=100)||
     (typeof captureId==='number'&&Number.isFinite(captureId));
   if(!captureOk||!canonicalPageAddress(address))invalid();
   return [captureId,address];
 });
 if(file.demo!==undefined&&typeof file.demo!=='boolean')invalid();
 return {events,groups,notes,links,positions,hidden,steps,sources,demo:file.demo===true,pasted:file.pasted===true,
   expanded:optionalList(file.expanded,MAP_LIMITS.expanded).map(eventRef).filter(Boolean).slice(0,1),name:text(file.name??'',MAP_LIMITS.name)};
}
