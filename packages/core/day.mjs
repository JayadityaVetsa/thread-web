import {researchAddress,cleanText,isInterstitial} from '../../apps/extension/projects-capture.mjs';
import {similarity} from './embeddings.mjs';
import {inferProjects} from './projects.mjs';
import {compareGroups,label} from './merge.mjs';
import {threadText} from './relate.mjs';

export function dayKey(time){
 const d=new Date(time);
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
export function readDay(data,hosts=[],native=false){
 const raw=Array.isArray(data)?data:data?.['Browser History']??data?.events;
 if(!Array.isArray(raw))throw Error('Choose a Thread JSON file or Chrome Browser History.json.');
 if(raw.length>150000)throw Error('Choose a smaller export with fewer than 150,000 visits.');
 const events=[],ids=new Map();
 for(const row of raw){
   if(!row||typeof row!=='object')continue;
   const url=row.reopenUrl||row.url;
   const time=Number(row.time_usec?row.time_usec/1000:row.visitTime??row.time);
   if(typeof url!=='string'||url.length>4000||!/^https:\/\//i.test(url)||!Number.isFinite(time)||time<=0||time>=8640000000000000)continue;
   let info;
   try{info=researchAddress(url,hosts)}catch{continue}
   if(!info?.reopenUrl)continue;
   const text=cleanText(row.pageTitle||row.title);
   const id='v'+events.length;
   if(row.id!=null)ids.set(row.id,id);
   events.push({...info,id,...(native?{captureId:row.id}:{}),time:Math.round(time),pageTitle:!info.query&&text&&!isInterstitial(text)?text:info.title,
     description:cleanText(row.description,300),linkParentId:row.linkParentId,sameTabParentId:row.sameTabParentId});
 }
 for(const e of events)for(const key of ['linkParentId','sameTabParentId'])e[key]=ids.get(e[key]);
 if(!events.length)throw Error('No eligible pages. Check for HTTPS addresses and visit times. Private or unrecognized links are skipped.');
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
 const recent=[];
 const describe=e=>{
   const text=label(e),words=threadText(text).words;
   return {e,words,vector:encode(text),subject:encode([...words.values()].join(' '))};
 };
 return events.map(e=>{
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
export function analyzeDay(events,encode){
 if(!events.length||events.length>2000)throw Error('Select between 1 and 2,000 visits.');
 const byId=new Map(events.map(e=>[e.id,e]));
 const {projects,unassigned}=inferProjects(contextualize(events,encode),{},encode);
 const groups=projects.map((p,i)=>({id:'g'+i,title:p.title,ids:p.sourceIds.slice().sort((a,b)=>byId.get(a).time-byId.get(b).time)}));
 // Keep individual questions distinct even without supporting pages.
 const loose=new Set(unassigned),extra=new Map();
 for(const e of events)if(loose.has(e.id)&&e.query){
   const key=e.query.toLowerCase();
   if(!extra.has(key))extra.set(key,{id:'q'+e.id,title:e.query,ids:[]});
   extra.get(key).ids.push(e.id);loose.delete(e.id);
 }
 groups.push(...extra.values());
 groups.sort((a,b)=>b.ids.length-a.ids.length);
 const links=suggestLinks(groups,byId,encode);
 if(loose.size)groups.push({id:'loose',title:'Other pages',ids:[...loose]});
 return {groups,links};
}

export function insights(events,groups,links=[]){
 const freq=new Map(),questions=new Map();
 const owner=new Map(groups.flatMap(g=>g.ids.map(id=>[id,g.id])));
 let run=[],longest=[];
 for(const e of events){
   for(const w of threadText(label(e)).words.values())freq.set(w,(freq.get(w)||0)+1);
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
 const questionsById=new Set(events.filter(e=>e.query).map(e=>e.id));
 const covered=new Set(),last=new Map();
 for(const e of events){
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
   const sources=events.filter(e=>!e.query&&g.ids.includes(e.id));
   if(sources.length>1)prompts.push('Do “'+label(sources[0])+'” and “'+label(sources[1])+'” disagree?');
 }
 return {words:[...freq].sort((a,b)=>b[1]-a[1]).slice(0,10),repeated:all.filter(q=>q.ids.length>1),
  open,detour:longest,prompts:prompts.slice(0,4)};
}
