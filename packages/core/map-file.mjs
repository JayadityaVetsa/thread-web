import {researchAddress,cleanText} from '../../apps/extension/projects-capture.mjs';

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

export function mapFile(state){
 const {events,groups,notes,hidden,expanded,links,positions,name}=state;
 const clean=events.map(({id,reopenUrl:url,pageTitle:title,time,linkParentId,sameTabParentId,description})=>
   ({id,url,title,time,linkParentId,sameTabParentId,description}));
 return {format:'thread-map',version:1,events:clean,groups,notes,hidden,expanded,links,positions,name,steps:state.steps??[],pasted:!!state.pasted};
}

// All URLs come from the freshly filtered visits. Treat every imported label
// as plain text and remap all identifiers, including references in notes.
export function restoreMap(file,events){
 const invalid=()=>{throw Error('Invalid or incomplete Thread map. Open a complete version 1 backup.')};
 if(file?.format!=='thread-map'||file.version!==1||file.events?.length!==events.length||!events.length)invalid();
 const list=(v,max=2000)=>Array.isArray(v)&&v.length<=max?v:invalid();
 const text=(s,n=600)=>typeof s==='string'&&s.length<=n?s:invalid();
 const ids=new Map();
 function remember(old,id){
   if(typeof old!=='string'||!/^[-a-zA-Z0-9]{1,80}$/.test(old)||ids.has(old))invalid();
   ids.set(old,id);
 }
 file.events.forEach((e,i)=>remember(e.id,'v'+i));
 const visit=id=>ids.get(id)?.startsWith('v')?ids.get(id):invalid();
 const occupied=new Set();
 const groups=list(file.groups).map((g,i)=>{
   const id=g.id==='loose'?'loose':'g'+i;remember(g.id,id);
   const members=list(g.ids).map(visit);
   if(!members.length)invalid();
   for(const v of members){if(occupied.has(v))invalid();occupied.add(v)}
   const result={id,title:text(g.titleOverride||g.title),ids:members};
   if(g.goal){
     result.goal=text(g.goal);
     result.sources=list(g.sources).map(visit);
     result.facts=list(g.facts,20).map(f=>({text:text(f.text,1200),ids:list(f.ids).map(visit)}));
   }
   return result;
 });
 if(occupied.size!==events.length)invalid();
 const notes=list(file.notes).map((n,i)=>{
   const id='n'+i;remember(n.id,id);
   return {id,title:text(n.titleOverride||n.title),kind:n.kind==='word'?'word':'note'};
 });
 const ref=id=>ids.get(id)||invalid();
 const links=list(file.links,6000).map(l=>({a:ref(l.a),b:ref(l.b),user:!!l.user,reason:text(l.reason??'',130),ids:list(l.ids??[]).map(visit)}));
 const hidden=list(file.hidden,6000).flatMap(key=>{
   const parts=text(key,200).split(':');
   return parts.length===2&&parts.every(id=>ids.has(id))?[parts.map(ref).sort().join(':')]:[];
 });
 const positions={};
 for(const [key,{x,y}] of Object.entries(file.positions??{})){
   if(!ids.has(key))continue;
   if(!Number.isFinite(x)||!Number.isFinite(y)||Math.max(Math.abs(x),Math.abs(y))>1000000)invalid();
   positions[ref(key)]={x,y};
 }
 const steps=list(file.steps??[]).map(s=>{
   const target=ref(s.target),body=text(s.body,280).trim();
   if(!body||typeof s.done!=='boolean')invalid();
   return {target,body,done:s.done};
 });
 return {events,groups,notes,links,positions,hidden,steps,pasted:file.pasted===true,expanded:list(file.expanded).map(ref),name:text(file.name??'',100)};
}
