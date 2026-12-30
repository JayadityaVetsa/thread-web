import {archive,library,recall,discard} from './library.mjs';
import {linksFromText,mapFile,restoreMap} from '../../packages/core/map-file.mjs';
import {icon,motif} from './icons.mjs';
import {chromeVisits} from './history.mjs';
import {sample} from './sample.mjs';
import {readDay,dayKey,insights} from '../../packages/core/day.mjs';
import {label} from '../../packages/core/merge.mjs';
import {mapDisplayName,normalizeStoredMap,searchTitle,mergeThemeRecords,removeItemReferences,reviewPlan,storedMapInfo,storedMapRecord,researchSearchFields,remapThemeConnections,isLastUsablePage,remapHiddenLinks,WORKSPACE_LIMITS,workspaceLimitMessage,workspaceSaveProblem,groupQuestion,normalizeRevision} from './map-model.mjs';
import {MAP_LIMITS} from '../../packages/core/limits.mjs';

const $=s=>document.querySelector(s),main=$('main'),panel=$('aside'),dialog=$('dialog');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(op,text,ico='',id='',cls='')=>'<button type="button" class="'+cls+'" data-op="'+op+'" data-id="'+esc(id)+'" title="'+esc(text)+'" aria-label="'+esc(text)+'">'+(ico?icon(ico):'')+(cls.includes('only')?'':'<span>'+esc(text)+'</span>')+'</button>';
const mini=(op,text,ico,id)=>btn(op,text,ico,id,'only');
const captureKey='thread.day.capture';
const key='thread.day.v1',ext=location.protocol==='chrome-extension:';
async function importSettings(){
 if(!ext)return {hosts:[],rich:true};
 const r=await chrome.runtime.sendMessage({type:'projects:status'});
 if(!r?.ok||!Array.isArray(r.value?.excludedHosts)||typeof r.value.richCapture!=='boolean'){
   throw Error('Could not check your privacy settings. Reload Thread and try again.');
 }
 return {hosts:r.value.excludedHosts,rich:r.value.richCapture};
}
const fmt=time=>new Date(time).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const clock=time=>new Date(time).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
const limit=(n,a,b)=>Math.min(Math.max(n,a),b);
let captured=false;
let state,byId=new Map(),previous,view='map',focus='',pending,worker,noticeTimer,linkFrom='',linkOrigin='',zoom=1,x=0,y=0,drag,layout=[],review,loading=false;
let pendingSaves=0,saveFailed=false,lastSaveError='';
const touchPointers=new Map();let pinch=null;
let dialogToken=0,runSeq=0,activeRun=null,saveNoticeSeq=0,resizeFrame=0,bootRecovery=null,pendingHash='';
const group=id=>state.groups.find(g=>g.id===id);
const node=id=>group(id)||state.notes.find(n=>n.id===id)||byId.get(id);
const name=id=>node(id)?.titleOverride|| (byId.has(id)?label(node(id)):node(id)?.title) || 'Untitled';
const countText=(n,s)=>n+' '+s+(n===1?'':s==='search'?'es':'s');
const title=g=>g.titleOverride||g.title;
const pairKey=(a,b)=>[a,b].sort().join(':');
const eventUrl=e=>e?.reopenUrl||e?.url||'';
const safeHost=e=>{try{return new URL(eventUrl(e)).host}catch{return''}};
const eventUsable=e=>!!e&&!e.failed&&!!(e.reopenUrl||e.url);
const isRecordValue=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const pinnedPoint=id=>isRecordValue(state?.positions)&&Object.hasOwn(state.positions,id)?state.positions[id]:undefined;
function requireField(id,message){
 const field=$('#'+id);if(!field)return false;
 if(field.value.trim())return true;
 field.setCustomValidity(message);field.setAttribute('aria-invalid','true');field.reportValidity();field.focus();
 return false;
}
function limitReached(kind,fieldId){
 const message=workspaceLimitMessage(kind);
 const field=fieldId?$('#'+fieldId):null;
 if(field){field.setCustomValidity(message);field.reportValidity();field.focus();}
 toast(message,false,8000);
 return true;
}
function controlKey(el){
 if(!el?.dataset?.op)return null;
 const where=el.closest('#views')?'#views':el.closest('#actions')?'#actions':el.closest('main')?'main':null;
 if(!where)return null;
 const owner=el.closest('article.task')?.querySelector('[data-op="locate"]')?.dataset.id??'';
 return {where,op:el.dataset.op,id:el.dataset.id??'',target:el.dataset.target??'',index:el.dataset.index??'',owner};
}
const AUTO_EXPAND_LIMIT=12,MAX_EXPANDED_CHILDREN=36,LAYOUT_LARGE_NODES=320;
const denseLayout=()=>state.groups.length+state.notes.length>LAYOUT_LARGE_NODES;
const mergeTargets=id=>state.groups.filter(g=>g.id!==id&&g.id!=='loose');
const frame=(heading,body)=>'<div class="heading"><h2 id="dialogTitle">'+esc(heading)+'</h2>'+mini('close','Close','close')+'</div>'+body;
function modal(heading,body){
 dialogToken++;
 dialog.innerHTML=frame(heading,body);
 if(!dialog.open)dialog.showModal();
 const title=dialog.querySelector('h2');
 if(title)title.tabIndex=-1;
 const destructive=dialog.querySelector('.primary[data-op="clear"],.primary[data-op="confirmForget"],.primary[data-op="resetBroken"]');
 const target=dialog.querySelector('input:not([type=checkbox]),textarea')||(destructive?null:dialog.querySelector('.primary'))||dialog.querySelector('.heading button')||dialog.querySelector('button:not(.primary)')||dialog.querySelector('button')||title;
 target?.focus({preventScroll:true});
}
function showSaveProblem(message){
 const el=$('#saveWarning'),text=$('#saveWarningText');
 if(!el)return;
 if(text)text.textContent=message||'Your map is not saved. Download a copy before leaving.';
 el.hidden=false;
}
function clearSaveProblem(){
 const el=$('#saveWarning');
 if(el)el.hidden=true;
 saveFailed=false;lastSaveError='';
}
function markSaveFailed(message){
 saveFailed=true;lastSaveError=message;showSaveProblem(message);toast(message,false,10000);return false;
}
function toast(text,undo=false,ms=0){
 clearTimeout(noticeTimer);
 $('#toast').innerHTML=esc(text)+(undo?btn('undo','Undo','back'):'');
 if(undo){const button=$('#toast [data-op=undo]');if(button){button.setAttribute('aria-keyshortcuts','Control+Z');button.title='Undo (Ctrl+Z)'}}
 $('#toast').hidden=false;
 noticeTimer=setTimeout(()=>$('#toast').hidden=true,ms||(undo?10000:5000));
}
// The active map is shared across tabs. Keep draft text available for copying
// when a second tab saves, but never let this tab replace a newer snapshot.
let stored=null,revision=null,stale=false,clearing=false;
const writer=crypto.randomUUID();
function outdated(){
 if(stale)return;
 stale=true;dialogToken++;cancelAnalysis();
 const reloadActions=()=> (state?btn('backup','Download my map','download'):'')+btn('refresh','Reload latest map','back','','primary');
 if(!dialog.open||!dialog.querySelector('textarea,input[type=text],input:not([type])')){
   dialog.innerHTML='<div class="heading"><h2 id="dialogTitle">Thread changed in another tab</h2></div><p role="alert">'+
     (state?'Reloading now would discard edits in this tab. Download your map first if you want to keep them.':'Another tab saved a newer map. Reload to open the latest map.')+
     '</p><div class="row">'+reloadActions()+'</div>';
   if(!dialog.open)dialog.showModal();
   return;
 }
 for(const field of dialog.querySelectorAll('textarea,input'))field.readOnly=true;
 for(const b of dialog.querySelectorAll('button'))b.disabled=true;
 dialog.insertAdjacentHTML('afterbegin','<p role="alert">Thread changed in another tab. Copy any draft you want to keep before reloading.</p><div class="row">'+reloadActions()+'</div>');
 dialog.scrollTop=0;
}
function current(){
 if(stale)return false;
 if(!ext){
   let latest;
   try{latest=localStorage.getItem(key)}catch{return true}
   if(latest!==stored){outdated();return false}
 }
 return true;
}
// Extension saves run one at a time. The revision changes only after the
// background confirms a write, so a failed save cannot desync later writes.
let saveChain=Promise.resolve(true);
function save(){
 state.uid??=crypto.randomUUID();
 state.updated??=Date.now();
 try{
   if(ext&&!state.demo){
     try{localStorage.removeItem(key)}catch{}
     if(stale)return false;
     const snapshot=structuredClone(state);
     const task=async()=>{
       try{
         if(stale)return false;
         const expected=revision,nextRevision=crypto.randomUUID();
         let response;
         try{response=await chrome.runtime.sendMessage({type:'day:save',map:{...snapshot,writer,revision:nextRevision},expected});}
         catch{return markSaveFailed('Storage unavailable. Your map is not saved. Download a copy before leaving.')}
         if(response?.ok){revision=nextRevision;clearSaveProblem();return true;}
         const error=response?.error||'Could not save your map.';
         if(/changed in another tab/i.test(error)){outdated();return false}
         if(/invalid map/i.test(error))return markSaveFailed('Could not save this map: '+error+' Your map is not saved.');
         return markSaveFailed('Could not save to browser storage. Your map is not saved. Download a copy before leaving.');
       }finally{pendingSaves=Math.max(0,pendingSaves-1)}
     };
     pendingSaves++;
     saveChain=saveChain.then(task,task).catch(()=>false);
   }else{
     if(!current())return false;
     const problem=workspaceSaveProblem(state);
     if(problem)return markSaveFailed(problem+' Your map is not saved. Download a copy before leaving.');
     try{
       const data=JSON.stringify(state);
       localStorage.setItem(key,data);stored=data;clearSaveProblem();
     }catch(error){
       const full=error?.name==='QuotaExceededError'||/quota/i.test(error?.message||'');
       return markSaveFailed(full?'Browser storage is full. Your map is not saved. Download a copy before leaving.':'Browser storage is unavailable. Your map is not saved. Download a copy before leaving.');
     }
   }
   return true;
 }
 catch{return markSaveFailed('Browser storage is unavailable. Your map is not saved. Download a copy before leaving.')}
}
function notifySaved(msg,seq,undo=true){
 if(ext&&!state?.demo){
   // Show the confirmation only after the background worker confirms the write.
   saveChain.then(saved=>{if(saved&&seq===saveNoticeSeq&&!stale&&state&&!state.demo)toast(msg,undo)});
 }else toast(msg,undo);
}
function change(fn,msg){
 previous=structuredClone(state);fn();
 const seq=++saveNoticeSeq,ok=save();draw();
 if(ok&&msg)notifySaved(msg,seq);
}
function cancelAnalysis(){
 if(activeRun)activeRun.cancel();
}
function run(events,{pair,pasted=false,phrase}={}){
 if(loading)return Promise.reject(Error('Still analyzing this day.'));
 loading=true;
 const token=++runSeq;
 worker??=new Worker(new URL('./analysis.mjs',import.meta.url),{type:'module'});
 const current=worker;
 return new Promise((resolve,reject)=>{
   const job={token,settled:false,cancel(){
     if(job.settled)return;
     job.settled=true;if(activeRun===job)activeRun=null;loading=false;
     if(worker===current){worker.terminate();worker=null;}
     reject(Object.assign(Error('Analysis canceled.'),{canceled:true}));
   }};
   activeRun=job;
   const finish=(settle,value)=>{
     if(job.settled||token!==runSeq)return;
     job.settled=true;if(activeRun===job)activeRun=null;loading=false;
     settle(value);
   };
   current.onmessage=({data})=>finish(data.error?reject:resolve,data.error?Error(data.error):data.result);
   current.onerror=()=>finish(()=>{
     if(worker===current){worker.terminate();worker=null;}
     reject(Error('Could not start local analysis. Reload and try again.'));
   });
   try{current.postMessage({events,pair,pasted,phrase});}
   catch(error){finish(()=>{if(worker===current){worker.terminate();worker=null;}reject(error);});}
 });
}
function home(){
 clearSaveProblem();
 $('#views').innerHTML='';
 $('#actions').innerHTML=ext?btn('projects','Projects and privacy','layers'):btn('library','My maps','layers')+'<small>'+icon('lock')+' On this device</small>';
 panel.hidden=true;
 const source=ext?'Turn saved visits':'Turn links or a browser history file';
 main.innerHTML='<section class="welcome"><div class="intro"><div class="eyebrow">YOUR RESEARCH MAP</div>'+
   '<h1>Find the thread<br>you left open.</h1><p>'+source+' into a map of related ideas. Save a next step beside any source and come back right where you left off.</p>'+
   btn('sample','Explore a sample day','arrow','','primary hero')+
   '<div class="import">'+(ext?'':btn('paste','Paste links','link'))+btn('open','Open a file','upload')+
   (ext?btn('captured','Use saved visits','clock')+btn('history','Chrome history','search'):'')+'</div>'+
   '<small class="assurance">'+icon('lock')+'No account. Your map stays in this browser.</small></div>'+
   '<div class="art">'+illustration()+'</div></section>';
 if(!ext)library().then(rows=>{
   const candidates=(Array.isArray(rows)?rows:[]).map(m=>[m,m&&typeof m==='object'?storedMapInfo(m):null]).filter(([,info])=>info?.readable);
   const recentEntry=candidates.sort((a,b)=>(b[0].updated??0)-(a[0].updated??0))[0];
   if(state||!main.querySelector('.welcome')||!recentEntry)return;
   const [recent,info]=recentEntry,steps=info.pendingSteps;
   $('.assurance').insertAdjacentHTML('beforebegin','<div class="continueCard"><div class="eyebrow">CONTINUE WHERE YOU LEFT OFF</div>'+
     btn('recall',info.title,'arrow',recent.uid,'continueBtn')+'<small>'+countText(info.visits,'visit')+(steps?' · '+steps+' next '+(steps===1?'step':'steps')+' open':' · no next step yet')+'</small></div>');
 }).catch(()=>{});
}
function illustration(){
 let paths='';
 for(let i=0;i<26;i++){
   const r=55+i*10;
   let d='';
   for(let n=0;n<=180;n++){
     const a=n*Math.PI/90,t=r*(1+.11*Math.sin(3*a+i*.065)+.06*Math.cos(5*a)+.025*Math.sin(9*a));
     d+=(n?'L':'M')+(330+t*Math.cos(a)).toFixed(1)+' '+(308+t*.85*Math.sin(a)).toFixed(1);
   }
   paths+='<path d="'+d+'Z" opacity="'+(.52-i*.017)+'"/>';
 }
 return '<svg aria-hidden="true" viewBox="0 0 680 630" fill="none"><g stroke="#849dea">'+paths+'</g><path d="M110 380C275 411 201 145 345 213S360 481 498 420S439 222 563 149" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-dasharray="6 10"/>'+[[110,380],[345,213],[498,420],[563,149]].map(([a,b])=>'<circle cx="'+a+'" cy="'+b+'" r="10" fill="white" stroke="currentColor" stroke-width="5"/>').join('')+'</svg>'+['Milky Way photography','Joshua Tree camping','Desert hiking trails'].map((t,i)=>'<button type="button" data-op="tour" data-id="'+t+'" class="pin p'+i+'" aria-label="Explore '+t+' in the sample">'+icon(motif(t))+t+'</button>').join('');
}
function openFile(){
 modal('Open a day','<p>Choose a Thread map or Chrome’s Browser History.json from a Google Takeout export. Your file stays in this browser.</p><p>Review visits before saving. '+(ext?'Saving replaces the current extension map.':'Your previous map stays in My maps.')+'</p>'+btn('file','Choose JSON file','upload','','primary'));
}
function preview(data,hosts=[],native=false,all=false,pasted=false,target='',rich=true,warning=''){
 const checked=readDay(data,hosts,native,rich),events=checked.events,skipped=checked.skipped+(pasted?data.skipped:0);
 const backupFile=data.format==='thread-map',backup=backupFile&&!skipped;
 const failed=new Set(events.filter(e=>!eventUsable(e)).map(e=>e.id));
 pending={events,skipped,excluded:new Set(backup?[]:failed),failed,native,pasted,target,backup:backup?data:null,rich};
 if(backup)all=true;
 const dates=events.map(e=>dayKey(e.time));
 const first=all?dates[0]:dates.at(-1);
 const duplicates=new Set();
 if(pasted){
   const seen=new Set(target&&state?state.events.map(eventUrl):[]);
   for(const e of events){
     if(!eventUsable(e))continue;
     const url=eventUrl(e);
     if(seen.has(url))duplicates.add(e.id);
     seen.add(url);
   }
   for(const id of duplicates)pending.excluded.add(id);
 }
 pending.duplicates=duplicates;
 const datesUI=pasted?'':'<div class="dates"><label>From<input id="start" type="date" value="'+first+'" min="'+dates[0]+'" max="'+dates.at(-1)+'"></label><label>Through<input id="end" type="date" value="'+dates.at(-1)+'" min="'+dates[0]+'" max="'+dates.at(-1)+'"></label></div>';
 const controls=events.length<6?'':'<label>Find a site or title<input id="visitFilter" type="search" autocomplete="off" spellcheck="false" placeholder="Filter the list without changing selection"></label>'+
   '<div class="row reviewTools"><small id="shown" role="status"></small>'+btn('includeShown','Check shown')+btn('excludeShown','Uncheck shown')+'</div>';
 modal(pasted?'Review links':'Review visits',(warning?'<p role="alert">'+esc(warning)+'</p>':'')+
   '<p>'+(skipped?skipped+' skipped by the privacy filter. ':'')+
   (failed.size?countText(failed.size,'blocked page')+(backup?' kept in backup. ':' unchecked. '):'')+
   (duplicates.size?countText(duplicates.size,'duplicate')+' unchecked. ':'')+'Only checked pages will be saved. '+
   (ext&&!rich?'Searches and pages with extra URL details are skipped because rich capture is off. ':'')+
   (backup?'Select every visit to restore notes, next steps and layout. Backups keep their saved searches and notes. ':backupFile?'Filtered backups restore visits only. Notes, next steps and layout are not restored. Saved searches in the restored visits stay. ':'')+
   (ext?'Saving replaces the current extension map.':'Saved locally in My maps.')+'</p>'+
   (pasted&&!target?'<label>Map name (optional)<input id="newMapName" maxlength="100" autocomplete="off" placeholder="e.g. Winter camping trip"></label>':'')+
   datesUI+controls+'<div id="visits"></div><div id="go"></div>');
 filterVisits();
}
function filterVisits(){
 const {events,pasted}=pending;
 const from=$('#start')?.value,to=$('#end')?.value;
 pending.range=pasted?events:events.filter(e=>{const day=dayKey(e.time);return day>=from&&day<=to});
 renderVisits();
}
function renderVisits(){
 const {range,excluded,pasted,duplicates}=pending;
 const q=$('#visitFilter')?.value.trim().toLowerCase();
 const titleOf=e=>label(e)||e.title||'Untitled';
 const shown=range.length>2000?[]:q?range.filter(e=>(titleOf(e)+' '+safeHost(e)).toLowerCase().includes(q)):range;
 pending.shown=shown;
 if($('#shown')){
   $('#shown').textContent=shown.length+' shown';
   for(const b of document.querySelectorAll('.reviewTools button'))b.disabled=!shown.length;
 }
 $('#visits').innerHTML=range.length>2000?'<p>Choose a smaller date range (2,000 visits maximum).</p>':!shown.length?'<p>No matches in this selection.</p>':
   shown.map(e=>{
     const bad=pending.failed.has(e.id)||!eventUsable(e),host=safeHost(e);
     const detail=bad?(pending.backup?' · Blocked page kept in backup':' · Blocked or interstitial page'):pasted?(duplicates.has(e.id)?' · Duplicate':''):' · '+fmt(e.time)+' · '+clock(e.time);
     return '<label class="visit"><input type="checkbox" data-visit="'+e.id+'" '+(excluded.has(e.id)||(bad&&!pending.backup)?'':'checked')+(bad?' disabled':'')+'><span>'+esc(titleOf(e))+
       '<small>'+esc(host||'Skipped page')+detail+'</small></span></label>';
   }).join('');
 updateCount();
}
function updateCount(){
 const plan=reviewPlan(pending.range,pending.excluded,{backup:!!pending.backup,allInRange:!!pending.backup&&pending.range.length===pending.events.length,isUsable:eventUsable});
 let html='Select at least one page and up to 2,000.';
 if(plan.selected>0&&pending.range.length<=2000){
   if(pending.target)html=btn('analyze','Add '+countText(plan.selected,'page'),'map','','primary');
   else if(plan.restore)html=btn('analyze','Restore map','map','','primary');
   else html=btn('analyze','Map '+countText(plan.selected,pending.pasted?'link':'visit'),'map','','primary');
 }
 $('#go').innerHTML=html;
}
const mapName=mapDisplayName;
async function switchMap(next,guard=()=>true){
 if(!current()||!guard())return false;
 if(!ext&&state){
   state.uid??=crypto.randomUUID();
   await archive({...state,updated:Date.now()});
   if(!current()||!guard())return false;
 }
 const last=state;state=next;
 if(!save()){
   state=last;
   if(stale)return false;
   throw Error(lastSaveError||'This map could not be saved. Select fewer visits or free browser storage.');
 }
 if(!ext){try{await discard(state.uid)}catch{/* Library cleanup is best effort; the map is already saved. */}}
 pending=null;previous=null;focus='';linkFrom='';view=initialView();panel.hidden=true;review=null;
 dialog.close();main.scrollTop=0;
 $('#toast').hidden=true;
 draw(true);
 return true;
}
async function showLibrary(){
 const token=dialogToken,wasOpen=dialog.open;
 const rows=await library();
 if(stale||dialogToken!==token||(wasOpen&&!dialog.open))return;
 const maps=(Array.isArray(rows)?rows:[]).filter(m=>m&&typeof m==='object'&&m.uid!==state?.uid);
 if(state)maps.unshift(state);
 modal('My maps','<div class="row">'+btn('paste','Paste links','link','','primary')+btn('open','Open file','upload')+btn('sample','Sample day','map')+'</div>'+
   (maps.length?'<label>Search all maps<input id="libraryFind" type="search" spellcheck="false" autocomplete="off" placeholder="Page, website, theme, note or next step"></label>':'')+
   '<div id="libraryResults"></div><p>Saved in this browser. Download a map to keep a portable backup.</p>');
 const input=$('#libraryFind'),results=$('#libraryResults');
 if(!input){results.innerHTML='<p>No saved maps yet. Try the sample or paste your first links.</p>';return}
 const entries=maps.map(m=>({m,...storedMapRecord(m)}));
 function render(){
   const q=input.value.trim().toLowerCase();
   results.innerHTML=entries.map(({m,info,view})=>{
     const active=m===state;
     if(!view){
       if(q&&!info.title.toLowerCase().includes(q))return '';
       return '<div class="entry"><div><span>'+esc(info.title)+'<small>Unavailable saved map. Remove it to tidy My maps.</small></span></div>'+
         (typeof m.uid==='string'?mini('forget','Delete saved map','trash',m.uid):'')+'</div>';
     }
     const title=mapName(view),steps=openSteps(view);
     const hit=q&&!title.toLowerCase().includes(q)?findInMap(view,q,1)[0]:null;
     if(q&&!hit&&!title.toLowerCase().includes(q))return '';
     const summary=hit?.snippet||steps[0]?.body;
     const op=hit?'openMatch':active?'close':'recall';
     return '<div class="entry"><button data-op="'+op+'" data-id="'+esc(m.uid)+'" data-target="'+esc(hit?.id)+'">'+icon(steps.length?'resume':'map')+
       '<span>'+esc(title)+'<small>'+fmt(info.firstTime)+' · '+countText(info.visits,'visit')+(info.pendingSteps?' · '+info.pendingSteps+' pending':'')+(active?' · Open':'')+'</small>'+
       (summary?'<span class="snippet">'+esc(summary)+'</span>':'')+'</span></button>'+
       mini(active?'nameMap':'forget',active?'Rename map':'Delete saved map',active?'edit':'trash',m.uid)+'</div>';
   }).join('')||'<p>No matching maps. Try a shorter phrase or a site name.</p>';
 }
 input.oninput=render;
 input.onkeydown=e=>{
   if(e.key!=='Enter'||e.isComposing)return;
   e.preventDefault();
   results.querySelector('.entry button[data-op="openMatch"],.entry button[data-op="recall"],.entry button[data-op="close"]')?.click();
 };
 render();
}
async function start(events,demo=false){
 const jobPending=pending;
 modal('Mapping your day','<p role="status">Connecting '+events.length+' visits on this device…</p>');
 const myDialog=dialogToken;
 const restore=!demo&&jobPending?.backup&&events.length===jobPending.events.length;
 const eligible=events.filter(eventUsable);
 let result;
 try{
   result=restore?restoreMap(jobPending.backup,events):await run(eligible,{pasted:!!jobPending?.pasted});
 }catch(err){
   if(err?.canceled)return;
   throw err;
 }
 if(!dialog.open||dialogToken!==myDialog||pending!==jobPending)return;
 if(!Array.isArray(result.groups)||!result.groups.length)throw Error('This day has no usable pages. Blocked pages stay in the backup, but Thread needs at least one usable page to make a map.');
 // Choose the initial layout once. Adding a note, accepting or dismissing
 // a link must not reshuffle the reader's mental map.
 if(!restore){
   const degree=new Map(),partners=new Map();
   for(const {a,b} of result.links)for(const [id,peer] of [[a,b],[b,a]]){
     degree.set(id,(degree.get(id)??0)+1);
     if(!partners.has(id))partners.set(id,new Set());
     partners.get(id).add(peer);
   }
   const ranked=result.groups.sort((a,b)=>(degree.get(b.id)||0)-(degree.get(a.id)||0));
   const hub=ranked[0],direct=partners.get(hub.id)??new Set();
   result.groups=[hub,...ranked.slice(1).sort((a,b)=>Number(direct.has(b.id))-Number(direct.has(a.id)))];
 }
 if(!restore&&result.groups.length===1&&result.groups[0].id==='loose'){
   result.groups[0].title='Reading list';
   result.expanded=result.groups[0].ids.length<=AUTO_EXPAND_LIMIT?['loose']:[];
 }
 const restoredSources=restore&&Array.isArray(result.sources)?result.sources:null;
 const restoredDemo=restore&&typeof result.demo==='boolean'?result.demo:null;
 captured=restoredSources?restoredSources.length>0:!!jobPending?.native&&!demo;
 // A demo is saved in localStorage. Leave any saved extension map in place.
 await switchMap({events:restore?events:eligible,notes:[],positions:{},hidden:[],expanded:[],name:jobPending?.name||'',pasted:!!jobPending?.pasted,...result,sources:restoredSources??(captured?eligible.map(e=>[e.captureId,e.reopenUrl]):[]),demo:restoredDemo??demo},
   ()=>dialog.open&&dialogToken===myDialog&&pending===jobPending);
}
const openSteps=m=>Array.isArray(m?.steps)?m.steps.filter(s=>isRecordValue(s)&&!s.done):[];
const initialView=()=>openSteps(state).length?'resume':'map';
function views(){
 const count=openSteps(state).length;
 const actions=[['map','Map','map'],['list','List','list'],['insights','Insights','spark'],['resume','Resume','resume']];
 $('#views').innerHTML=actions.map(([op,t,i])=>btn(op,t,i,'',view===op?'active':'')).join('');
 if(count){
   const resume=$('#views [data-op=resume]');
   resume.insertAdjacentHTML('beforeend',' <b aria-hidden="true">'+count+'</b>');
   resume.setAttribute('aria-label','Resume '+count+' pending');
 }
 $('#views .active').setAttribute('aria-current','page');
 if(state.demo&&view==='map')$('#views [data-op=resume]').classList.add('guide');
 $('#actions').innerHTML=(ext?'':btn('library','My maps','layers','','libraryBtn'))+mini('search','Find a page','search')+(previous?mini('undo','Undo','back'):'')+mini('menu','Map options','more');
}
function draw(fit=false){
 if(!state)return home();
 const active=document.activeElement,before=controlKey(active);
 const panelBefore=active?.dataset?.op&&active.closest('aside')?{op:active.dataset.op,id:active.dataset.id??''}:null;
 byId=new Map(state.events.map(e=>[e.id,e]));
 views();
 const times=state.events.map(e=>e.time),from=fmt(Math.min(...times)),to=fmt(Math.max(...times));
 const sampleMap=state.demo&&view==='map';
 const title=state.name||(sampleMap?'Pick up your research':from+(from===to?'':' – '+to));
 const heading='<div class="caption"><div class="eyebrow">'+(state.demo?'SAMPLE DAY':state.pasted?'READING LIST':'MY DAY')+'</div><h1>'+esc(title)+'</h1><small>'+countText(state.events.length,'visit')+' &nbsp;·&nbsp; '+countText(state.groups.length,'group')+'</small></div>';
 main.className=view;
 if(view==='map'){
   main.innerHTML=heading+'<div class="canvas" role="region" tabindex="0" aria-label="Research map. Use arrow keys to pan and the plus or minus buttons to zoom."><div class="world"><svg class="lines" aria-hidden="true"></svg><div id="nodes"></div></div></div><div class="tools">'+btn('note','Note','note')+btn('link','Link','link')+mini('word','Add word','plus')+mini('arrange','Auto arrange','spark')+'</div><div class="zoom">'+mini('minus','Zoom out','minus')+'<output aria-label="Zoom level"></output>'+mini('plus','Zoom in','plus')+mini('fit','Fit map','fit')+'</div><div class="legend"><i></i> Suggested &nbsp; <i class="solid"></i> Your link</div>';
   if(sampleMap){
     $('.caption').insertAdjacentHTML('beforeend','<p class="demoIntro">Thread groups browsing into a research map. Find a source by meaning, then save what you want to do next.</p>'+
       '<div class="demoActions">'+btn('demoSearch','Find “easy meals”','search','','primary')+btn('resume','Try Resume','resume')+
       (ext?btn('captured','Use saved visits','clock'):btn('paste','Paste links','link'))+'</div>');
   }else $('.caption').insertAdjacentHTML('beforeend','<small class="panTip">'+(denseLayout()?'Dense map. Open List for all pages.':'Drag to explore')+'</small>');
   renderMap();if(fit)fitMap();transform();
 }else main.innerHTML='<div class="sheet">'+(view==='resume'?resumeView():heading+(view==='list'?listView():insightView()))+'</div>';
 if(focus&&node(focus))details(focus,false);else panel.hidden=true;
 if(before){
   const root=before.where==='main'?main:$(before.where);
   let target=root?[...root.querySelectorAll('[data-op]')].find(el=>el.dataset.op===before.op&&(el.dataset.id??'')===before.id&&(el.dataset.target??'')===before.target&&(el.dataset.index??'')===before.index&&(el.closest('article.task')?.querySelector('[data-op="locate"]')?.dataset.id??'')===before.owner):null;
   if(target&&target.closest('details:not([open])'))target=null;
   if(target)target.focus({preventScroll:true});
   else if(before.where==='main')($('#views [data-op="'+view+'"]')||main.querySelector('button'))?.focus({preventScroll:true});
   else if(before.where==='#actions')($('#actions [data-op="menu"]')||$('#actions button'))?.focus({preventScroll:true});
   else if(before.where==='#views')($('#views [data-op="'+view+'"]')||$('#views button'))?.focus({preventScroll:true});
 }
 if(panelBefore){
   if(!panel.hidden){
     const target=[...panel.querySelectorAll('[data-op]')].find(el=>el.dataset.op===panelBefore.op&&(el.dataset.id??'')===panelBefore.id);
     if(target)target.focus({preventScroll:true});
     else{const heading=panel.querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}}
   }else ($('.canvas')||$('#views [data-op="'+view+'"]')||main.querySelector('button'))?.focus({preventScroll:true});
 }
}
const visibleLinks=()=>state.links.filter(l=>!state.hidden.includes(pairKey(l.a,l.b)));
const related=id=>visibleLinks().filter(l=>l.a===id||l.b===id);
const other=(l,id)=>l.a===id?l.b:l.a;
// Deterministic force layout: related themes pull together, unrelated themes
// push apart, and boxes never overlap. Pinned items stay where the user put them.
function forcePlace(nodes,springs){
 if(nodes.length<3)return;
 if(nodes.length>LAYOUT_LARGE_NODES){
   // Large maps use bounded spring work instead of all-pairs repulsion.
   for(let it=0;it<2;it++)for(const s of springs){
     if(!s.a||!s.b)continue;
     const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y,d=Math.hypot(dx,dy)||1;
     const f=limit((d-s.rest)*.008,-2,2);
     if(!s.a.pinned){s.a.x+=dx/d*f;s.a.y+=dy/d*f}
     if(!s.b.pinned){s.b.x-=dx/d*f;s.b.y-=dy/d*f}
   }
   return;
 }
 const iterations=nodes.length>80?80:170;
 for(let it=0;it<iterations;it++){
   const alpha=1-it/iterations;
   for(const n of nodes){n.fx=0;n.fy=0}
   for(let i=0;i<nodes.length;i++){
     const a=nodes[i];
     for(let j=i+1;j<nodes.length;j++){
       const b=nodes[j];
       let dx=b.x-a.x,dy=b.y-a.y;
       if(Math.abs(dx)+Math.abs(dy)<.01){dx=((i*7+j*3)%9-4)||1;dy=((i*5+j*11)%9-4)||1}
       const d2=dx*dx+dy*dy,d=Math.sqrt(d2);
       if(d<680){
         const f=Math.min(7,68000/d2)*alpha;
         a.fx-=dx/d*f;a.fy-=dy/d*f;b.fx+=dx/d*f;b.fy+=dy/d*f;
       }
       const ox=(a.w+b.w)/2+34-Math.abs(dx),oy=(a.h+b.h)/2+28-Math.abs(dy);
       if(ox>0&&oy>0){
         if(ox<oy){const push=(dx>=0?1:-1)*ox*.22;a.fx-=push;b.fx+=push}
         else{const push=(dy>=0?1:-1)*oy*.22;a.fy-=push;b.fy+=push}
       }
     }
   }
   for(const s of springs){
     const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y,d=Math.hypot(dx,dy)||1;
     const f=limit((d-s.rest)*.012,-4.5,4.5)*alpha;
     s.a.fx+=dx/d*f;s.a.fy+=dy/d*f;s.b.fx-=dx/d*f;s.b.fy-=dy/d*f;
   }
   for(const n of nodes){n.fx-=n.x*.0045*alpha;n.fy-=n.y*.0045*alpha}
   for(const n of nodes){
     if(n.pinned)continue;
     n.x+=limit(n.fx*.62,-18,18);n.y+=limit(n.fy*.62,-18,18);
   }
 }
}
function separate(nodes){
   if(nodes.length>LAYOUT_LARGE_NODES)return;
   for(let pass=0;pass<24;pass++){
     let moved=false;
     for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
       const a=nodes[i],b=nodes[j];
       if(a.pinned&&b.pinned)continue;
       let dx=b.x-a.x,dy=b.y-a.y;
       if(Math.abs(dx)+Math.abs(dy)<.01){dx=((i*3+j*5)%7-3)||1;dy=((i*5+j*2)%7-3)||1}
       const ox=(a.w+b.w)/2+34-Math.abs(dx),oy=(a.h+b.h)/2+28-Math.abs(dy);
       if(ox<=0||oy<=0)continue;
       moved=true;
       const moveX=ox<=oy;
       const shareA=a.pinned?0:b.pinned?1:.5,shareB=1-shareA;
       if(moveX){const dir=dx>=0?1:-1;a.x-=dir*ox*shareA;b.x+=dir*ox*shareB}
       else{const dir=dy>=0?1:-1;a.y-=dir*oy*shareA;b.y+=dir*oy*shareB}
     }
     if(!moved)break;
   }
 }
function place(){
 const nodes=[],springs=[],gold=2.399963,expandedId=state.expanded[0];
 const useGrid=denseLayout(),gridCols=Math.ceil(Math.sqrt(Math.max(1,state.groups.length+state.notes.length)));
 state.groups.forEach((g,i)=>{
   const pinned=pinnedPoint(g.id),angle=i*gold,radius=i?175+120*Math.sqrt(i):0;
   nodes.push({id:g.id,kind:'theme',x:pinned?pinned.x:useGrid?(i%gridCols)*300:Math.cos(angle)*radius,y:pinned?pinned.y:useGrid?Math.floor(i/gridCols)*140:Math.sin(angle)*radius,w:250,h:84,pinned:!!pinned});
 });
 state.notes.forEach((n,i)=>{
   const pinned=pinnedPoint(n.id),angle=i*gold+1.3,radius=310+100*Math.sqrt(i+1),slot=state.groups.length+i;
   nodes.push({id:n.id,kind:n.kind,x:pinned?pinned.x:useGrid?(slot%gridCols)*300:Math.cos(angle)*radius,y:pinned?pinned.y:useGrid?Math.floor(slot/gridCols)*140:Math.sin(angle)*radius,w:190,h:70,pinned:!!pinned});
 });
 const pointIds=new Set(nodes.map(n=>n.id)),nodeById=new Map(nodes.map(n=>[n.id,n]));
 const owners=new Map(state.groups.flatMap(g=>g.ids.map(id=>[id,g.id])));
 const anchor=id=>pointIds.has(id)?id:owners.get(id);
 const linked=new Set();
 for(const l of visibleLinks()){
   const a=anchor(l.a),b=anchor(l.b);
   if(!a||!b||a===b)continue;
   const k=[a,b].sort().join('|');
   if(linked.has(k))continue;
   linked.add(k);
   const na=nodeById.get(a),nb=nodeById.get(b);
   springs.push({a:na,b:nb,rest:na.kind==='theme'&&nb.kind==='theme'?285:240});
 }
 if(!useGrid)forcePlace(nodes,springs);
 for(const g of state.groups){
   if(g.id!==expandedId)continue;
   if(useGrid)continue;
   const gp=nodeById.get(g.id),visible=g.ids.slice(0,MAX_EXPANDED_CHILDREN),extra=g.ids.length-visible.length,cols=visible.length>7?2:1,rows=Math.ceil(visible.length/cols)+(extra>0?1:0);
   const box={x:gp.x,y:gp.y+52+rows*46,w:cols*272,h:rows*92+64};
   for(let pass=0;pass<24;pass++){
     let moved=false;
     for(const o of nodes){
       if(o.id===g.id||o.pinned)continue;
       const dx=o.x-box.x,dy=o.y-box.y;
       const ox=(o.w+box.w)/2+34-Math.abs(dx),oy=(o.h+box.h)/2+28-Math.abs(dy);
       if(ox<=0||oy<=0)continue;
       if(ox<=oy)o.x+=(dx>=0?1:-1)*ox;else o.y+=(dy>=0?1:-1)*oy;
       moved=true;
     }
     if(!moved)break;
   }
   separate(nodes);
 }
 layout=nodes;
 for(const g of state.groups){
   if(g.id!==expandedId)continue;
   if(useGrid)continue;
   const gp=nodeById.get(g.id),visible=g.ids.slice(0,MAX_EXPANDED_CHILDREN),extra=g.ids.length-visible.length,cols=visible.length>7?2:1;
   let parent=g.id;
   visible.forEach((id,j)=>{
     const e=byId.get(id);if(!e)return;
     const pinned=pinnedPoint(id),col=j%cols,row=Math.floor(j/cols);
     const x=pinned?pinned.x:gp.x+(col-(cols-1)/2)*268;
     const y=pinned?pinned.y:gp.y+120+row*92;
     const item={id,x,y,kind:e.query?'question':'page',parent:0};
     if(e.query){item.parent=g.id;parent=id}else item.parent=parent;
     layout.push(item);
   });
   if(extra>0){
     const row=Math.ceil(visible.length/cols);
     layout.push({id:'more:'+g.id,kind:'more',x:gp.x,y:gp.y+120+row*92,more:'+'+extra+' more '+(extra===1?'page':'pages'),label:'Open List to see all',parent:null});
   }
 }
}
function renderMap(){
 place();
 $('#nodes').innerHTML=layout.map(entry=>{
   const {id,x,y,kind}=entry;
   if(kind==='more')return '<div class="node more" data-more-id="'+esc(id.slice(5))+'" style="left:'+x+'px;top:'+y+'px" role="note"><span><strong>'+esc(entry.more)+'</strong><small>'+esc(entry.label)+'</small></span></div>';
   const g=group(id),mark=g?motif(name(id)):kind==='question'?'search':kind==='page'?'page':'note';
   const hub=g&&id===layout[0].id&&related(id).length>1;
   const sub=g?countText(g.ids.length,'visit')+' · '+countText(g.ids.filter(v=>byId.get(v).query).length,'search'):byId.has(id)?safeHost(byId.get(id)):kind;
   return '<button type="button" class="node '+kind+(hub?' hub':'')+(id===focus?' selected':'')+'" style="left:'+x+'px;top:'+y+'px" data-node="'+id+'" data-op="select" data-id="'+id+'" title="'+esc(name(id))+'">'+icon(mark)+'<span><strong>'+esc(name(id))+'</strong><small>'+esc(sub)+'</small></span></button>';
 }).join('');
 edges();
}
let redrawEdges=new Map();
function edges(){
 const points=new Map(layout.map(p=>[p.id,p]));
 const owners=new Map(state.groups.flatMap(g=>g.ids.map(id=>[id,g.id])));
 const anchor=id=>points.has(id)?id:owners.get(id);
 const lines=[...visibleLinks().map(l=>({...l,a:anchor(l.a),b:anchor(l.b)})),...layout.filter(p=>p.parent).map(p=>({a:p.parent,b:p.id,branch:true}))];
 const svg=$('.lines');
 redrawEdges=new Map();svg.replaceChildren();
 const create=(tag,parent=svg)=>{
   const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
   parent.append(el);return el;
 };
 for(const l of lines){
   const a=points.get(l.a),b=points.get(l.b);
   if(!a||!b||a===b)continue;
   const path=create('path');path.setAttribute('class',l.branch?'branch':l.user?'manual':'suggest');
   let tag;
   if(!l.branch){
     tag=create('g');
     const rect=create('rect',tag);
     for(const [k,v] of Object.entries({x:-64,y:-12,width:128,height:24,rx:12}))rect.setAttribute(k,v);
     const text=create('text',tag);
     text.setAttribute('text-anchor','middle');text.setAttribute('y',4);
     text.textContent=l.user?'Linked':String(l.reason??'').slice(0,22);
   }
   const refresh=()=>{
   const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
   const close=Math.hypot(a.x-b.x,a.y-b.y)<270;
   const d=l.branch?'M'+a.x+' '+a.y+' L'+b.x+' '+b.y:'M'+a.x+' '+a.y+' C'+mx+' '+a.y+' '+mx+' '+b.y+' '+b.x+' '+b.y;
   path.setAttribute('d',d);
   if(tag){
     tag.setAttribute('visibility',close?'hidden':'visible');
     tag.setAttribute('transform','translate('+mx+' '+my+')');
   }
   };
   refresh();
   for(const id of [l.a,l.b]){
     if(!redrawEdges.has(id))redrawEdges.set(id,[]);
     redrawEdges.get(id).push(refresh);
   }
 }
}
function branchChildren(p){
 const moved=new Set([p.id]),children=[];
 for(const entry of layout){
   if(entry.id===p.id)continue;
   if((entry.parent&&moved.has(entry.parent))||(entry.kind==='more'&&entry.id==='more:'+p.id)){
     moved.add(entry.id);children.push(entry);
   }
 }
 return children;
}
function branchElement(entry){
 if(entry.kind==='more')return main.querySelector('[data-more-id="'+entry.id.slice(5)+'"]');
 return main.querySelector('[data-node="'+entry.id+'"]');
}
function fitMap(){
 const xs=layout.map(n=>n.x),ys=layout.map(n=>n.y),w=main.clientWidth,h=main.clientHeight;
 const left=Math.min(...xs),top=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-top;
 const dense=denseLayout(),compact=innerWidth<680,minZoom=dense?.18:compact?.4:.5;
 const availW=Math.max(150,w-56),availH=Math.max(150,h-(compact?190:190));
 zoom=limit(Math.min(availW/(width+280),availH/(height+105)),minZoom,1.12);
 const topPad=compact?116:120,bottomPad=compact?78:72;
 x=w/2-zoom*(left+width/2);
 y=topPad+(h-topPad-bottomPad)/2-zoom*(top+height/2);
 if($('.panTip')&&!dense)$('.panTip').hidden=(width+280)*zoom<=availW&&(height+105)*zoom<=availH;
}
function transform(){
 if(!$('.world'))return;
 $('.world').style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')';
 $('output').textContent=Math.round(zoom*100)+'%';
}
function scale(factor,cx=main.clientWidth/2,cy=main.clientHeight/2){
 const next=limit(zoom*factor,.18,2);
 x=cx-(cx-x)*next/zoom;y=cy-(cy-y)*next/zoom;zoom=next;transform();
}
function item(id,snippet=''){
 const e=byId.get(id);
 return '<button type="button" class="item" data-op="select" data-id="'+id+'">'+icon(e?(e.query?'search':'page'):group(id)?'layers':'note')+'<span>'+esc(name(id))+(e?'<small>'+esc(safeHost(e)||'Skipped page')+' · '+clock(e.time)+'</small>':'')+(snippet?'<span class="snippet">'+esc(snippet)+'</span>':'')+'</span></button>';
}
function listView(){
 const blocked=state.events.filter(e=>!eventUsable(e));
 const blockedHTML=blocked.length?'<section><h2>Blocked pages</h2><p class="muted">Kept in the backup. These pages stay closed and are not used for grouping.</p><div class="children">'+blocked.map(e=>item(e.id)).join('')+'</div></section>':'';
 return state.groups.map(g=>'<section>'+item(g.id)+'<div class="children">'+g.ids.map(id=>item(id)).join('')+'</div></section>').join('')+state.notes.map(n=>item(n.id)).join('')+blockedHTML;
}
function insightView(){
 const s=insights(state.events,state.groups,visibleLinks());
 const block=(title,html)=>'<section><h2>'+title+'</h2>'+(html||'<p>None in this selection.</p>')+'</section>';
 const pivots=s.pivots.slice(0,4).map(p=>'<div class="pivot"><small>From</small><p>“'+esc(p.from)+'”</p><small>To “'+esc(p.to)+'” · new words: '+esc(p.added.slice(0,4).join(', '))+'</small></div>').join('');
 return block('Questions you revisited',s.repeated.map(q=>'<b>'+q.ids.length+' searches</b>'+item(q.ids[0])).join(''))+
 block('Searches without a saved source',s.open.map(q=>item(q.ids[0])).join(''))+
 block('Turning points',pivots)+
 block('Frequent words',s.words.map(([w,n])=>'<span class="term">'+esc(w)+' <b>'+n+'</b></span>').join(''))+
 block('Longest ungrouped stretch',s.detour.map(id=>item(id)).join(''))+
 block('Questions to explore',s.prompts.map(q=>'<p>'+esc(q)+'</p>').join(''));
}
function resumeView(){
 const steps=state.steps??[],remaining=openSteps(state).length;
 const tasks=done=>steps.map((s,i)=>{
   if(s.done!==done)return '';
   const target=node(s.target);
   if(!target)return '<article class="task">'+
     '<div class="heading"><strong>'+esc(s.body)+'</strong>'+mini('editStep','Edit step','edit',i)+'</div>'+
     '<p class="muted">This step points to a page that is no longer in this map.</p>'+
     '<div class="row">'+btn('toggleStep',done?'Reopen':'Mark done',done?'back':'check',i,done?'':'primary')+mini('dropStep','Delete step','trash',i)+'</div></article>';
   const ids=target.ids??(byId.has(s.target)?[s.target]:[]);
   const recent=ids.filter(id=>byId.get(id)&&!byId.get(id).query).slice(-2).reverse();
   return '<article class="task">'+
     '<div class="heading"><strong>'+esc(s.body)+'</strong>'+mini('editStep','Edit step','edit',i)+'</div>'+
     item(s.target)+(done?'':citations(recent))+
     '<div class="row">'+btn('toggleStep',done?'Reopen':'Mark done',done?'back':'check',i,done?'':'primary')+
     btn('locate','Show on map','map',s.target)+mini('dropStep','Delete step','trash',i)+'</div></article>';
 }).join('');
 const summary=insights(state.events,state.groups,visibleLinks());
 const seen=new Set(steps.map(s=>s.target)),ideas=[];
 function suggest(id,why){
   if(seen.has(id)||ideas.length>=3||!node(id))return;
   seen.add(id);
   ideas.push('<article class="idea"><div><small>'+why+'</small>'+item(id)+'</div>'+btn('step','Next step','plus',id)+'</article>');
 }
 for(const q of summary.open.slice(0,2))suggest(q.ids.at(-1),'Search without a saved source');
 for(const q of summary.repeated)suggest(q.ids.at(-1),'Searched '+q.ids.length+' times');
 for(const g of state.groups){
   const question=groupQuestion(g);
   if(question.text&&question.target)suggest(question.target,'Open question · '+title(g));
 }
 for(const e of [...state.events].sort((a,b)=>a.time-b.time).reverse())if(!e.query&&eventUsable(e))suggest(e.id,'Recent source · '+fmt(e.time));
 return '<div class="eyebrow">'+esc(mapName(state))+'</div><h1>Pick up where you left off</h1>'+
   (remaining?tasks(false):'<p>'+(steps.length?'All caught up. ':'')+'Choose a suggestion below or open any map item to save your next step. Thread will bring you back here when you return.</p>')+
   (ideas.length?'<section><h2>Worth revisiting</h2>'+ideas.join('')+'</section>':'')+
   (steps.length>remaining?'<details><summary>Completed ('+(steps.length-remaining)+')</summary>'+tasks(true)+'</details>':'');
}
function stepEditor(target,index='',draft=''){
 const body=index===''?draft:state.steps[index].body;
 modal(index===''?'Set a next step':'Edit next step','<p>'+esc(name(target))+'</p>'+
   '<label>What will you do next?<textarea id="stepText" autocomplete="off" spellcheck="false" maxlength="280" placeholder="Compare the two sources and check the dates.">'+esc(body)+'</textarea></label>'+
   '<small>Saved with this map on this device.</small><div class="row">'+btn('saveStep','Save next step','resume',target,'primary')+'</div>');
 $('#stepText').dataset.index=index;
}
function citations(ids){
 return [...new Set(ids)].filter(id=>byId.has(id)&&eventUsable(byId.get(id))).map(id=>{
   const e=byId.get(id),host=safeHost(e);
   return host.endsWith('.example.org')&&/^field\d+\./.test(host)?'<span class="cite sampleSource">'+esc(name(id))+' · Sample source</span>':'<a class="cite" rel="noreferrer noopener" target="_blank" href="'+esc(eventUrl(e))+'">'+esc(name(id))+' ↗</a>';
 }).join('');
}
function details(id,move=true){
 const g=group(id),e=byId.get(id),owner=state.groups.find(owner=>owner.ids.includes(id));
 focus=id;panel.hidden=false;
 document.querySelectorAll('.node').forEach(el=>el.classList.toggle('selected',el.dataset.id===id));
 const controls=btn('note','Note','note',id)+btn('link','Link','link',id)+mini('rename','Edit','edit',id)+(g&&g.id!=='loose'&&mergeTargets(id).length?mini('merge','Merge themes','merge',id):'')+(!g&&!e?mini('remove','Remove note','trash',id):'');
 const links=related(id).map(l=>'<section><div class="eyebrow">'+(l.user?'YOUR LINK':'SUGGESTED · '+esc(l.reason??''))+'</div>'+item(other(l,id))+(l.user?'':citations(l.ids??[])+btn('accept','Keep link','link',pairKey(l.a,l.b)))+btn('dismiss',l.user?'Unlink':'Dismiss','close',pairKey(l.a,l.b))+'</section>').join('');
 const question=groupQuestion(g);
 const recap=isRecordValue(g?.recap)?g.recap:null;
 const found=Array.isArray(recap?.found)?recap.found.filter(f=>isRecordValue(f)&&typeof f.text==='string'):[];
 const connections=Array.isArray(recap?.connections)?recap.connections:[];
 const connectionHTML=(c)=>{
   const other=isRecordValue(c)&&typeof c.other==='string'&&node(c.other)?c.other:'';
   return '<p class="connection">'+esc(typeof c==='string'?c:c?.text??'')+(other?' '+btn('select','Open '+name(other),'arrow',other):'')+'</p>';
 };
 const recapHTML=recap?'<section class="recap">'+
   (recap.goal?'<div class="eyebrow">RESEARCH GOAL</div><p class="goalText">'+esc(recap.goal)+'</p>':'')+
   (recap.statusText?'<p class="statusLine">'+esc(recap.statusText)+'</p>':'')+
   (found.length?'<h3>What you found</h3><ul class="found">'+found.map(f=>'<li><span>'+esc(f.text)+'</span>'+citations([f.sourceId])+'</li>').join('')+'</ul>':'')+
   (question.source==='recap'?'<div class="nextQ"><div class="eyebrow">OPEN QUESTION</div><p>'+esc(question.text)+'</p>'+btn('questionStep','Save as next step','plus',id)+'</div>':'')+
   (recap.shift?'<p class="shift">'+esc(recap.shift)+'</p>':'')+
   (connections.length?'<h3>Links to other work</h3>'+connections.map(connectionHTML).join(''):'')+
   '</section>':'';
 const questionHTML=question.source==='nextQuestion'?'<section class="nextQBlock"><div class="eyebrow">NEXT QUESTION</div><p>'+esc(question.text)+'</p>'+btn('questionStep','Save as next step','plus',id)+'</section>':'';
 const sectionList=Array.isArray(g?.sections)?g.sections.filter(s=>isRecordValue(s)&&Array.isArray(s.ids)&&s.ids.length):[];
 const sectionCount=sectionList.length;
 const sectionsHTML=sectionCount?'<details class="sections"><summary>'+sectionCount+(sectionCount===1?' section':' sections')+' in this theme</summary>'+
   sectionList.map(s=>'<div class="sectionRow"><strong>'+esc(s.title)+'</strong><small>'+countText(s.ids.length,'page')+'</small>'+(s.detail?'<p>'+esc(s.detail)+'</p>':'')+'</div>').join('')+'</details>':'';
 const facts=Array.isArray(g?.facts)?g.facts.filter(f=>isRecordValue(f)&&typeof f.text==='string'):[];
 const sources=Array.isArray(g?.sources)?g.sources:[];
 const options=Array.isArray(g?.options)?g.options.filter(o=>isRecordValue(o)&&typeof o.title==='string'):[];
 const legacyOptions=Array.isArray(recap?.options)?recap.options.filter(o=>typeof o==='string'):[];
 const optionTitles=new Set(options.map(o=>o.title.trim().toLowerCase()));
 const extraOptions=[];
 for(const title of legacyOptions){const clean=title.trim(),key=clean.toLowerCase();if(!clean||optionTitles.has(key))continue;optionTitles.add(key);extraOptions.push(clean)}
 const optionRows=[...options.map(o=>'<div class="optionRow"><strong>'+esc(o.title)+'</strong>'+citations(o.sourceIds??o.ids??[])+'</div>'),...extraOptions.map(title=>'<div class="optionRow"><strong>'+esc(title)+'</strong></div>')];
 const optionsHTML=optionRows.length?'<section class="options"><h3>Options compared</h3>'+optionRows.join('')+'</section>':'';
 const researchHTML=(g?.goal?'<p>'+esc(g.goal)+'</p>':'')+
   (g&&sources.length?'<section class="sources"><div class="eyebrow">SOURCES</div>'+citations(sources)+'</section>':'')+
   (g&&facts.length?'<section class="facts"><h3>Key facts</h3>'+facts.map(f=>'<p>'+esc(f.text)+'</p>'+citations(f.ids??[])).join('')+'</section>':'');
 panel.innerHTML='<div class="heading"><div class="eyebrow">'+(g?'THEME':e?e.query?'SEARCH':'PAGE':esc(node(id).kind))+'</div>'+mini('close','Close details','close')+'</div><h2>'+esc(name(id))+'</h2><div class="row">'+controls+'</div>'+
 '<div class="row">'+(g||!e||eventUsable(e)?btn('step','Next step','resume',id,'stepBtn'):'')+(g?btn('append','Add pages','plus',id):'')+'</div>'+
 openSteps(state).filter(s=>s.target===id).map(s=>btn('resume',s.body,'arrow','','pendingStep')).join('')+
 (e?'<div class="row">'+(owner?btn('move','Move to theme','layers',id):'')+btn('deletePage','Remove','trash',id)+'</div>':'')+
 (e?'<p>'+esc(e.description)+'</p><small>'+fmt(e.time)+' · '+clock(e.time)+'</small>'+citations([id]):'')+
 researchHTML+optionsHTML+recapHTML+questionHTML+sectionsHTML+
 (g?.reason?'<p class="why"><span class="eyebrow">WHY THIS GROUP</span><br>'+esc(g.reason)+'</p>':'')+links+
 (g?'<section>'+btn('expand',state.expanded.includes(id)?'Collapse branch':'Show on map','map',id)+'<h3>Browsing trail</h3>'+g.ids.map(id=>item(id)).join('')+'</section>':'');
 if(move){panel.scrollTop=0;panel.querySelector('button').focus({preventScroll:true})}
}
function detach(id,erase=false){
 const removed=new Set();
 for(const g of state.groups){
   if(!g.ids.includes(id))continue;
   g.ids=g.ids.filter(v=>v!==id);
   if(!g.ids.length)removed.add(g.id);
 }
 if(removed.size)state.groups=state.groups.filter(g=>!removed.has(g.id));
 if(erase){
   removed.add(id);state.events=state.events.filter(v=>v.id!==id);
   for(const e of state.events)for(const prop of ['linkParentId','sameTabParentId'])if(e[prop]===id)delete e[prop];
 }
 removeItemReferences(state.groups,id);
 for(const g of state.groups){
   if(g.nextQuestion&&Array.isArray(g.nextQuestion.ids))g.nextQuestion.ids=g.nextQuestion.ids.filter(v=>!removed.has(v));
   if(g.nextQuestion&&Array.isArray(g.nextQuestion.sourceIds))g.nextQuestion.sourceIds=g.nextQuestion.sourceIds.filter(v=>!removed.has(v));
   if(Array.isArray(g.recap?.connections))g.recap.connections=g.recap.connections.filter(c=>typeof c==='string'||!removed.has(c?.other));
 }
 for(const gone of removed)delete state.positions[gone];
 if(state.steps)state.steps=state.steps.filter(s=>!removed.has(s.target));
 state.expanded=state.expanded.filter(k=>!removed.has(k));
 state.links=state.links.filter(l=>!removed.has(l.a)&&!removed.has(l.b)&&!l.ids?.includes(id));
 state.hidden=state.hidden.filter(k=>!k.split(':').some(n=>removed.has(n)));
}
function link(a,b){
 if(!a||!b||a===b)return;
 if(state.links.length>=WORKSPACE_LIMITS.links){toast(workspaceLimitMessage('links'),false,8000);return}
 const k=pairKey(a,b);
 linkFrom='';
 change(()=>{state.hidden=state.hidden.filter(h=>h!==k);state.links=state.links.filter(l=>pairKey(l.a,l.b)!==k);state.links.push({a,b,user:true})},'Link added');
}
function edit(kind,id){
 const edit=kind==='rename';
 modal(edit?'Edit text':kind==='word'?'Add a word':'Add a note','<label>Text<textarea maxlength="600" id="text">'+(edit?esc(name(id)):'')+'</textarea></label>'+btn('saveText',edit?'Save':'Add','plus',id,'primary'));
 dialog.dataset.kind=kind;
}
function saveText(id){
 const value=$('#text').value.trim(),kind=dialog.dataset.kind;
 if(!requireField('text','Enter some text.'))return;
 if(kind!=='rename'){
   if(state.notes.length>=WORKSPACE_LIMITS.notes){limitReached('notes','text');return}
   if(id&&state.links.length>=WORKSPACE_LIMITS.links){limitReached('links','text');return}
 }
 dialog.close();
 change(()=>{
   if(kind==='rename'){node(id).titleOverride=value;return}
   const uid='n'+crypto.randomUUID();
   state.notes.push({id:uid,kind,title:value});
   const base=layout.find(p=>p.id===id);
   const cx=(main.clientWidth/2-x)/zoom,cy=(main.clientHeight/2-y)/zoom;
   const point={x:base?base.x+40:cx,y:base?base.y+106:cy};
   for(let i=0;layout.some(p=>Math.abs(p.x-point.x)<258&&Math.abs(p.y-point.y)<93);i++){
     point.x=cx+(i%3-1)*285;point.y=cy+Math.ceil((i+1)/6)*104*(i%6>2?-1:1);
   }
   state.positions[uid]=point;
   if(view==='map'&&(point.x*zoom+x<120||point.x*zoom+x>main.clientWidth-120||point.y*zoom+y>main.clientHeight-120||point.y*zoom+y<120)){
     x=main.clientWidth/2-point.x*zoom;y=main.clientHeight/2-point.y*zoom;
   }
   focus='';
   if(id)state.links.push({a:id,b:uid,user:true});
 },'Saved');
}
async function merge(a,b){
 if(!group(a)||!group(b)||a===b)return;
 modal('Comparing themes','<p role="status">Checking sources on this device…</p>');
 const myDialog=dialogToken;
 let m;
 try{
   m=await run(state.events,{pair:[group(a),group(b)].map(g=>({...g,title:title(g)}))});
 }catch(err){
   if(err?.canceled)return;
   throw err;
 }
 if(!dialog.open||dialogToken!==myDialog||!group(a)||!group(b))return;
 review={a,b,m};
 modal('Review merge','<label>Suggested name<input id="mergeName" maxlength="130" value="'+esc(m.title)+'"></label><label>Suggested goal<textarea id="goal" maxlength="500">'+esc(m.goal)+'</textarea></label>'+citations(m.ids)+(m.facts??[]).map(f=>'<section><p>'+esc(f.text)+'</p>'+citations(f.ids)+'</section>').join('')+(!(m.facts??[]).length?'<p>No strong shared terms or conflicting measurements found.</p>':'')+btn('confirm','Merge themes','merge','','primary'));
}
function confirm(){
 if(!review)return;
 const {a,b,m}=review,goal=$('#goal').value.trim(),titleOverride=$('#mergeName').value.trim();
 if(!requireField('mergeName','Enter a theme name.')||!requireField('goal','Enter a goal.'))return;
 dialog.close();focus=a;
 change(()=>{
   const left=group(a),right=group(b);
   if(!left||!right)return;
   Object.assign(left,mergeThemeRecords(left,right,{titleOverride,goal,review:m}));
   left.ids.sort((x,y)=>(byId.get(x)?.time??0)-(byId.get(y)?.time??0));
   state.groups=state.groups.filter(g=>g.id!==b);
   remapThemeConnections(state.groups,b,a);
   const mapped=id=>id===b?a:id;
   for(const s of state.steps??[])s.target=mapped(s.target);
   const knownIds=new Set([...state.events.filter(eventUsable).map(e=>e.id),...state.groups.map(g=>g.id),...(state.notes??[]).map(n=>n.id)]);
   state.hidden=remapHiddenLinks(state.hidden,mapped,knownIds);
   state.links=[...new Map(state.links.map(l=>({...l,a:mapped(l.a),b:mapped(l.b)})).filter(l=>l.a!==l.b).sort((a,b)=>Number(!!a.user)-Number(!!b.user)).map(l=>[pairKey(l.a,l.b),l])).values()];
   state.expanded=state.expanded.filter(i=>i!==b);
   delete state.positions[b];
 },'Themes merged');
}
function search(phrase=''){
 modal('Find a page','<label>Search this map<input autocomplete="off" spellcheck="false" type="search" id="find" maxlength="180" placeholder="Title, address, note or next step"></label>'+
   '<div class="row findMode">'+btn('meaning','Search by meaning','spark','','stepBtn')+'<small>On this device</small></div>'+
   '<div id="similar" role="status"></div><div id="matches"></div>');
 $('#find').value=phrase;
 matches();
}
function findInMap(m,q,limit){
 const hits=new Map();
 const needle=typeof q==='string'?q.trim().toLowerCase():'';
 if(!needle)return [];
 const match=(id,...fields)=>{
   if(hits.has(id))return;
   const snippet=fields.find(text=>typeof text==='string'&&text.toLowerCase().includes(needle));
   if(snippet)hits.set(id,{id,snippet});
 };
 for(const s of Array.isArray(m.steps)?m.steps:[])if(isRecordValue(s))match(s.target,s.body);
 const entries=[...(Array.isArray(m.groups)?m.groups:[]),...(Array.isArray(m.notes)?m.notes:[]),...(Array.isArray(m.events)?m.events:[])];
 for(const n of entries){
   if(hits.size>=limit)break;
   if(!isRecordValue(n)||typeof n.id!=='string')continue;
   match(n.id,searchTitle(n,label),n.pageTitle,eventUrl(n),n.description,n.goal,researchSearchFields(n).join(' '));
 }
 return [...hits.values()].slice(0,limit);
}
function matches(){
 const q=$('#find').value.trim().toLowerCase();
 $('#similar').replaceChildren();
 $('[data-op=meaning]').disabled=!q;
 if(!q){$('#matches').innerHTML='<p>Type a title, address, theme or note to find a page.</p>';return}
 $('#matches').innerHTML=findInMap(state,q,70).map(n=>item(n.id,n.snippet)).join('')||'<p>No exact matches. Try searching by meaning.</p>';
}
async function meaning(){
 const input=$('#find'),phrase=input.value.trim(),results=$('#similar');
 if(!phrase)return;
 results.textContent='Comparing page titles on this device…';
 try{
   const ids=await run(state.events,{phrase});
   if(!input.isConnected||input.value.trim()!==phrase)return;
   results.innerHTML=ids.length?'<small>Related titles · approximate matches</small>'+ids.map(id=>item(id)).join(''):'<p>No close title matches. Try a more specific phrase.</p>';
   if(ids.length)$('#matches').replaceChildren();
 }catch{
   if(input.isConnected&&input.value.trim()===phrase)results.textContent='Local model unavailable. Text search still works.';
 }
}
function menu(){
 modal('Map options','<p>Shift-click a theme, then select another to link them. Press N for a note, / to search, or arrow keys to move a focused item.</p><div class="menu">'+
   btn('nameMap','Rename map','edit')+btn('backup','Download complete map','download')+(ext?'':btn('paste','Paste links','link'))+
   btn('open','Open another file','upload')+(ext?btn('captured','Use saved visits','clock')+btn('history','Chrome history','search')+btn('projects','Projects and privacy','layers'):'')+
   btn('download','Download visits as JSON','download')+btn('erase','Erase this map','trash')+
   '</div><p>Open a complete map in the web app or extension to continue there. Downloads may contain searches, next steps, notes and addresses. Keep them private. Erasing a map won’t erase downloaded copies.</p>');
}
function downloadBackup(kind='backup'){
 if(!state)return;
 const a=document.createElement('a');
 const backup=mapFile(state);
 a.href=URL.createObjectURL(new Blob([JSON.stringify(kind==='backup'?backup:{events:backup.events})],{type:'application/json'}));
 a.download=kind==='backup'?'thread-map.json':'thread-visits.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);if(!stale)dialog.close();
}
function downloadRecovery(){
 if(!bootRecovery||bootRecovery.raw===undefined||bootRecovery.raw===null)return;
 const a=document.createElement('a');
 const body=typeof bootRecovery.raw==='string'?bootRecovery.raw:JSON.stringify(bootRecovery.raw,null,2);
 a.href=URL.createObjectURL(new Blob([body],{type:'application/json'}));
 a.download='thread-saved-map-copy.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 if(dialog.open)dialog.close();
}
async function deleteExtensionMap(expected){
 const response=await chrome.runtime.sendMessage({type:'day:delete',expected});
 if(response?.ok){revision=null;return true}
 if(/changed in another tab/i.test(response?.error||'')){outdated();return false}
 throw Error(response?.error||'Could not erase this map.');
}
async function resetBrokenMap(){
 const recovery=bootRecovery;
 if(recovery?.source==='extension'&&ext){
   clearing=true;
   try{
     if(!await deleteExtensionMap(revision))return;
   }finally{clearing=false}
 }else{
   try{localStorage.removeItem(key)}catch{}
   revision=null;
 }
 dialog.close();
 bootRecovery=null;stored=null;captured=false;state=null;byId.clear();redrawEdges.clear();layout=[];
 previous=null;focus=linkFrom=linkOrigin='';panel.hidden=true;panel.innerHTML='';pending=null;review=null;dialog.innerHTML='';
 main.className='';$('#toast').hidden=true;home();
}
async function act(op,id,targetId){
 if(op==='refresh'){location.reload();return}
 if(op==='retryBoot'){location.reload();return}
 if(op==='downloadBroken'){downloadRecovery();return}
 if(op==='askResetBroken'){
   modal('Start fresh?','<p>This removes the saved map that could not be opened. Downloaded copies and captured visits stay separate.</p><div class="row">'+btn('resetBroken','Start fresh','trash','','primary')+'</div>');
   return;
 }
 if(op==='resetBroken'){await resetBrokenMap();return}
 if(stale){if(op==='backup'&&state)downloadBackup('backup');return}
 if(loading){if(op==='close')dialog.close();return}
 if(linkFrom&&!['select','link','from','close'].includes(op))linkFrom='';
 switch(op){
 case 'map':case 'list':case 'insights':case 'resume':
   view=op;focus=linkFrom='';draw(op==='map');main.scrollTop=0;break;
 case 'step':stepEditor(id);break;
 case 'questionStep':stepEditor(id,'',groupQuestion(group(id)).text);break;
 case 'editStep':stepEditor(state.steps[id].target,id);break;
 case 'saveStep':{
   const field=$('#stepText'),body=field.value.trim(),index=field.dataset.index;
   if(!body){field.value='';field.required=true;field.reportValidity();return}
   if(index===''&&state.steps?.length>=2000)throw Error('Delete a step before adding another.');
   dialog.close();focus=linkFrom='';view='resume';
   change(()=>{
     if(index==='')(state.steps??=[]).unshift({target:id,body,done:false});
     else state.steps[index].body=body;
   },'Next step saved');
   main.scrollTop=0;break;
 }
 case 'toggleStep':case 'dropStep':
   focus='';
   change(()=>{
     if(op==='dropStep')state.steps.splice(Number(id),1);
     else state.steps[id].done=!state.steps[id].done;
   },op==='dropStep'?'Step deleted':state.steps[id].done?'Step reopened':'Step completed');
   break;
 case 'locate':{
   const owner=state.groups.find(g=>g.ids.includes(id));
   const hidden=!!owner&&owner.ids.indexOf(id)>=MAX_EXPANDED_CHILDREN;
   const dense=!!owner&&denseLayout();
   if(owner&&(state.expanded.length!==1||state.expanded[0]!==owner.id)){
     previous=structuredClone(state);state.expanded=[owner.id];save();
   }
   view='map';focus=linkFrom='';draw(true);
   const point=layout.find(n=>n.id===id);
   if(point){x=main.clientWidth/2-point.x*zoom;y=main.clientHeight/2-point.y*zoom;transform()}
   if(hidden)toast('Showing the first '+MAX_EXPANDED_CHILDREN+' pages on the map. Open List to see all.');
   else if(dense&&!point)toast('Dense map shows themes only. Open List to find this page.');
   details(id);break;
 }
 case 'library':await showLibrary();break;
 case 'openMatch':
   if(id===state?.uid)dialog.close();
   else{const opened=await act('recall',id);if(!opened)return}
   if(targetId&&node(targetId))await act('locate',targetId);
   break;
 case 'append':case 'paste':
   modal(op==='append'?'Add to '+name(id):'Paste links','<p>One HTTPS address per line. Add a title after each link for better grouping. Thread won’t visit the pages.</p><label>Links<textarea id="paste" spellcheck="false" autocomplete="off" placeholder="https://example.org/guide A trail guide&#10;https://example.org/maps Hiking maps"></textarea></label>'+btn('reviewLinks','Review links','arrow',id,'primary'));
   break;
 case 'reviewLinks':{
   const input=$('#paste'),token=dialogToken;
   try{
     const policy=await importSettings();
     if(!input.isConnected||dialogToken!==token)return;
     preview(linksFromText(input.value),policy.hosts,false,true,true,id,policy.rich);
   }catch(error){if(!stale&&input.isConnected&&dialogToken===token&&typeof error?.message==='string'){input.setCustomValidity(error.message);input.reportValidity()}}
   break;
 }
 case 'includeShown':case 'excludeShown':
   for(const e of pending.shown){
     if(pending.failed?.has(e.id))continue;
     pending.excluded[op==='includeShown'?'delete':'add'](e.id);
   }
   renderVisits();break;
 case 'move':{
   const options=state.groups.filter(g=>!g.ids.includes(id));
   modal('Move this page','<div class="menu">'+options.map(g=>btn('place',title(g),'layers',g.id)).join('')+'</div><label>New theme<input id="newTheme" maxlength="96"></label>'+btn('place','Create and move','plus','','primary'));
   break;
 }
 case 'place':{
   const text=$('#newTheme').value.trim();
   if(!id&&!requireField('newTheme','Enter a theme name.'))return;
   if(!id&&state.groups.length>=WORKSPACE_LIMITS.groups){limitReached('groups','newTheme');return}
   const target=id||'g'+crypto.randomUUID();
   dialog.close();
   change(()=>{
     detach(focus);
     if(!id)state.groups.push({id:target,title:text,ids:[]});
     group(target).ids.push(focus);
     group(target).ids.sort((a,b)=>byId.get(a).time-byId.get(b).time);
     focus=target;
   },'Page moved');
   break;
 }
 case 'deletePage':{
   if(isLastUsablePage(state.events,id))return act('erase');
   focus='';
   change(()=>detach(id,true),'Page removed');break;
 }
 case 'recall':{
   const token=dialogToken,wasOpen=dialog.open;
   const old=await recall(id);
   if(stale||dialogToken!==token||(wasOpen&&!dialog.open))return false;
   if(!old)throw Error('This saved map is no longer available.');
   const currentDialog=()=>!stale&&dialogToken===token&&(!wasOpen||dialog.open);
   return await switchMap(normalizeStoredMap(old),currentDialog);
 }
 case 'nameMap':modal('Name this map','<label>Map name<input id="mapName" maxlength="100" value="'+esc(mapName(state))+'"></label>'+btn('saveName','Save name','edit','','primary'));break;
 case 'saveName':{
   const value=$('#mapName').value.trim();if(!requireField('mapName','Enter a map name.'))return;
   dialog.close();change(()=>state.name=value,'Map renamed');break;
 }
 case 'forget':{
   const token=dialogToken,wasOpen=dialog.open;
   const old=await recall(id);
   if(stale||dialogToken!==token||(wasOpen&&!dialog.open))return;
   if(!old)return showLibrary();
   modal('Delete “'+mapName(old)+'”?','<p>Deletes this saved map and its notes from this browser.</p>'+btn('confirmForget','Delete map','trash',id,'primary'));break;
 }
 case 'confirmForget':{
   const token=dialogToken,wasOpen=dialog.open;
   await discard(id);
   if(stale||dialogToken!==token||(wasOpen&&!dialog.open))return;
   await showLibrary();break;
 }
 case 'open':openFile();break;
 case 'file':$('#file').click();break;
 case 'history':{
   const today=dayKey(Date.now());
   modal('Import Chrome history','<p>Chrome asks for read and change access. Thread only reads visits for these dates, then tries to remove access. You can review the filtered visits before saving.</p><div class="dates"><label>From<input type="date" id="histFrom" value="'+today+'" max="'+today+'"></label><label>Through<input type="date" id="histTo" value="'+today+'" max="'+today+'"></label></div>'+btn('readHistory','Read selected days','clock','','primary'));
   break;
 }
 case 'readHistory':{
   const start=new Date($('#histFrom').value+'T00:00:00'),end=new Date($('#histTo').value+'T00:00:00');
   end.setDate(end.getDate()+1);
   const request=chromeVisits(chrome,start.getTime(),end.getTime());
   modal('Reading visits','<p role="status">Waiting for Chrome. Nothing has been saved.</p>');
   const token=dialogToken;
   try{
     const {rows,warning}=await request;
     if(!dialog.open||dialogToken!==token){if(warning)toast(warning,false,10000);return;}
     const policy=await importSettings();
     if(!dialog.open||dialogToken!==token)return;
     preview(rows,policy.hosts,false,true,false,'',policy.rich,warning);
   }catch(error){
     if(!dialog.open||dialogToken!==token)return;
     throw error;
   }
   break;
 }
 case 'captured':{
   const token=dialogToken,wasOpen=dialog.open;
   const r=await chrome.runtime.sendMessage({type:'projects:snapshot'});
   if(stale||dialogToken!==token||(wasOpen&&!dialog.open))return;
   if(!r?.ok)throw Error('Could not read saved visits.');
   const rich=r.value.settings?.richCapture;
   if(typeof rich!=='boolean'||!Array.isArray(r.value.excludedHosts))throw Error('Could not check your privacy settings. Reload Thread and try again.');
   preview({events:r.value.events.filter(e=>e.reopenUrl&&!e.failed)},r.value.excludedHosts,true,true,false,'',rich);break;
 }
 case 'projects':location.href=chrome.runtime.getURL('apps/web/projects.html');break;
 case 'tour':case 'sample':
   await start(readDay(sample()).events,true);
   if(op==='tour'&&state?.demo){
     const match=state.groups.find(g=>title(g).toLowerCase()===id.toLowerCase());
     if(match)details(match.id);
   }
   break;
 case 'analyze':{
   pending.name=$('#newMapName')?.value.trim();
   const chosen=pending.range.filter(e=>!pending.excluded.has(e.id));
   const visits=chosen.filter(eventUsable);
   const target=pending.target;
   if(!target){await start(pending.backup?chosen:visits);break}
   if(visits.length+state.events.length>2000)throw Error('This map would exceed 2,000 visits.');
   dialog.close();
   change(()=>{
     const g=group(target);
     for(const e of visits){
       const added={...e,id:'v'+crypto.randomUUID()};
       state.events.push(added);g.ids.push(added.id);
     }
     state.events.sort((a,b)=>a.time-b.time);
   },countText(visits.length,'page')+' added');
   break;
 }
 case 'close':
   if(dialog.open)dialog.close();
   else{const last=focus||linkOrigin;focus='';linkFrom='';linkOrigin='';panel.hidden=true;$('.selected')?.classList.remove('selected');const targetNode=$('[data-node="'+last+'"],.item[data-id="'+last+'"]');if(targetNode)targetNode.focus({preventScroll:true});else $('#views [data-op="'+view+'"]')?.focus({preventScroll:true})}
   break;
 case 'select':
   dialog.close();
   if(linkFrom){
     const origin=linkOrigin;linkFrom='';linkOrigin='';
     if(origin===id){toast('Link canceled');const target=$('[data-node="'+origin+'"],.item[data-id="'+origin+'"]');if(target)target.focus({preventScroll:true})}
     else link(origin,id);
     return;
   }
   details(id);break;
 case 'expand':
   state.expanded=state.expanded.includes(id)?state.expanded.filter(i=>i!==id):[id];
   view='map';focus='';save();draw(true);
   if(state.expanded.includes(id)&&denseLayout())toast('Dense map shows themes only. Open List to see pages in this theme.');
   else if(state.expanded.includes(id)&&(group(id)?.ids.length??0)>MAX_EXPANDED_CHILDREN)toast('Showing the first '+MAX_EXPANDED_CHILDREN+' pages on the map. Open List to see all.');
   break;
 case 'fit':fitMap();transform();break;
 case 'arrange':change(()=>{state.positions={}},'Map arranged');fitMap();transform();break;
 case 'minus':scale(.85);break;
 case 'plus':scale(1.18);break;
 case 'menu':menu();break;
 case 'note':case 'word':case 'rename':edit(op,id||focus);break;
 case 'saveText':saveText(id);break;
 case 'link':
   id=id||focus;
   if(id){linkFrom=id;linkOrigin=id;focus='';panel.hidden=true;toast('Choose another item to connect. Esc cancels.')}
   else modal('Start a link',[...state.groups,...state.notes].map(n=>btn('from',name(n.id),'link',n.id)).join(''));
   break;
 case 'from':dialog.close();return act('link',id);
 case 'dismiss':{
   if(typeof id!=='string'||state.hidden.includes(id))break;
   if(state.hidden.length>=MAP_LIMITS.hidden){toast(workspaceLimitMessage('hidden'),false,8000);break}
   change(()=>state.hidden.push(id),'Link removed');break;
 }
 case 'accept':change(()=>state.links.find(l=>pairKey(l.a,l.b)===id).user=true,'Link kept');break;
 case 'remove':focus='';change(()=>{state.notes=state.notes.filter(n=>n.id!==id);state.links=state.links.filter(l=>l.a!==id&&l.b!==id);if(state.steps)state.steps=state.steps.filter(s=>s.target!==id);state.hidden=state.hidden.filter(k=>!k.split(':').includes(id));state.expanded=state.expanded.filter(k=>k!==id);delete state.positions[id]},'Removed');break;
 case 'merge':{const targets=mergeTargets(id);if(targets.length)modal('Combine with',targets.map(g=>btn('compare',title(g),'merge',g.id)).join(''));break}
 case 'compare':await merge(focus,id);break;
 case 'confirm':confirm();break;
 case 'undo':if(previous){
   state=previous;previous=null;focus='';linkFrom='';linkOrigin='';
   const seq=++saveNoticeSeq,ok=save();draw();
   if(ok)notifySaved('Change undone',seq,false);
 }break;
 case 'search':search();break;
 case 'demoSearch':search('easy meals');await meaning();break;
 case 'meaning':await meaning();break;
 case 'retrySave':{
   if(!state)break;
   const seq=++saveNoticeSeq;
   if(save()){
     if(ext&&!state.demo)saveChain.then(saved=>{if(saved&&seq===saveNoticeSeq)toast('Map saved',false)});
     else toast('Map saved',false);
   }
   break;
 }
 case 'backup':case 'download':downloadBackup(op);break;
 case 'erase':modal('Erase this map?','<p>This removes the saved map, notes, links and local undo history. Original files and extension captures stay separate.</p>'+btn('clear','Erase map','trash','','primary'));break;
 case 'clear':{
   if(!current())return;
   const wasDemo=!!state?.demo,uid=state?.uid;
   if(ext&&!wasDemo){
     clearing=true;
     try{
       await saveChain.catch(()=>{});
       if(stale)return;
       if(!await deleteExtensionMap(revision))return;
     }finally{clearing=false}
   }else if(!ext){
     try{localStorage.removeItem(key)}catch{}
     stored=null;
     if(uid){try{await discard(uid)}catch{/* Library cleanup is best effort; the map is already erased. */}}
     revision=null;
   }
   stored=null;
   captured=false;state=null;try{localStorage.removeItem(key)}catch{}dialog.close();clearSaveProblem();state=previous=review=pending=null;byId.clear();redrawEdges.clear();layout=[];focus=linkFrom=linkOrigin='';panel.innerHTML='';dialog.innerHTML='';worker?.terminate();worker=null;main.className='';home();break;
 }
 }
}
function fail(err,{title='Something went wrong',openFile=false}={}){
 if(stale)return;
 if(loading)cancelAnalysis();
 loading=false;
 modal(title,'<p role="alert">'+esc(err?.message||'Please try again.')+'</p><div class="row">'+(openFile?btn('open','Try another file','upload','','primary'):'')+btn('close','Close','','',openFile?'':'primary')+'</div>');
}
dialog.addEventListener('cancel',e=>{if(stale)e.preventDefault()});
dialog.addEventListener('close',()=>{
 if(stale){location.reload();return}
 if(activeRun)cancelAnalysis();
 if(!dialog.open){
   pending=null;review=null;dialog.replaceChildren();
   if(pendingHash&&location.hash===pendingHash&&!loading&&!dialog.open&&!stale){
     const next=pendingHash;
     queueMicrotask(()=>{
       if(pendingHash===next&&location.hash===next&&!loading&&!dialog.open&&!stale){
         pendingHash='';
         handleHash().catch(()=>{});
       }
     });
   }
 }
});
window.addEventListener('storage',e=>{
 if((e.key===key||e.key===null)&&(!ext||state?.demo)){
   let latest;try{latest=localStorage.getItem(key)}catch{return}
   if(latest===null){if(state)location.reload();}
   else if(state&&latest!==stored)outdated();
 }
});
document.addEventListener('click',e=>{
 if(e.target.closest('.canvas')&&!e.target.closest('[data-node]')&&!panel.hidden)act('close');
 const b=e.target.closest('[data-op]');
 if(!b)return;
 const useLink=e.shiftKey&&!linkFrom&&!!b.dataset.node;
 const op=useLink?'link':b.dataset.op;
 act(op,b.dataset.id,b.dataset.target).catch(err=>{
   if(err?.canceled||stale)return;
   const restore=!!pending?.backup,importing=op==='readHistory'||op==='captured';
   fail(err,{title:op==='analyze'&&restore?'Could not restore this map':importing?'Could not import visits':'Something went wrong',openFile:op==='open'||(op==='analyze'&&restore)});
 });
});
document.addEventListener('input',e=>{
 const el=e.target;
 if(typeof el.setCustomValidity==='function'){el.setCustomValidity('');el.removeAttribute('aria-invalid')}
 if(el.id==='find')matches();
 if(el.id==='paste')el.setCustomValidity('');
 if(el.id==='visitFilter')renderVisits();
 if(el.id==='start'||el.id==='end')filterVisits();
 if(el.dataset.visit){
   if(pending?.failed?.has(el.dataset.visit)){el.checked=false;return}
   pending.excluded[el.checked?'delete':'add'](el.dataset.visit);updateCount();
 }
});
$('#file').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';
 if(!file)return;
 const token=dialogToken;
 try{
   if(file.size>64*1024*1024)throw Error('Choose a JSON file under 64 MB.');
   const data=JSON.parse(await file.text());
   if(!dialog.open||dialogToken!==token)return;
   const policy=await importSettings();
   if(!dialog.open||dialogToken!==token)return;
   preview(data,policy.hosts,false,true,false,'',data.format==='thread-map'?true:policy.rich);
 }catch(err){if(!dialog.open||dialogToken!==token)return;fail(err instanceof SyntaxError?Error('Invalid JSON file.'):err,{title:'Could not open this day',openFile:true})}
};
document.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&e.target.id==='find'&&!e.isComposing){e.preventDefault();act('meaning');return}
 if(e.key==='Enter'&&e.target.id==='mapName'){
   if(e.isComposing)return;
   e.preventDefault();act('saveName');return
 }
 if(e.key==='Enter'&&e.target.id==='text'&&!e.shiftKey){
   if(e.isComposing)return;
   e.preventDefault();dialog.querySelector('[data-op=saveText]').click();return
 }
 if(!state||dialog.open||e.target.matches('input,textarea'))return;
 if(e.key==='Escape'){linkFrom='';$('#toast').hidden=true;act('close')}
 if(e.key==='/'&&!e.ctrlKey){e.preventDefault();search()}
 if(e.key.toLowerCase()==='n'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();edit('note',e.target.dataset.node||focus)}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();act('undo')}
 const p=layout.find(p=>p.id===e.target.dataset.node);
 if(p&&e.key.startsWith('Arrow')){
   e.preventDefault();
   const dx=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),dy=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp');
   change(()=>state.positions[p.id]={x:p.x+dx*16,y:p.y+dy*16});
   $('[data-node="'+p.id+'"]').focus();
 }else if(view==='map'&&e.key.startsWith('Arrow')&&e.target.closest?.('.canvas')){
   e.preventDefault();
   const dx=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),dy=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp');
   x-=dx*64;y-=dy*64;transform();
 }
});
main.addEventListener('wheel',e=>{
 if(!e.target.closest('.canvas'))return;
 e.preventDefault();scale(Math.exp(-e.deltaY*.001),e.clientX,e.clientY-main.offsetTop);
},{passive:false});
function resetPinch(){
 const [a,b]=[...touchPointers.values()];
 if(!a||!b){pinch=null;return}
 const mx=(a.x+b.x)/2,my=(a.y+b.y)/2-main.offsetTop;
 pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),mx,my,zoom,x,y,wx:(mx-x)/zoom,wy:(my-y)/zoom};
}
main.addEventListener('pointerdown',e=>{
 const canvas=e.target.closest('.canvas');
 if(!canvas||e.button!==0)return;
 if(e.pointerType==='touch'){
   touchPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(touchPointers.size===2){
     resetPinch();
     if(drag?.p&&drag.moved){previous=structuredClone(state);state.positions[drag.p.id]={x:drag.p.x,y:drag.p.y};save();views();}
     drag=null;
     for(const id of touchPointers.keys()){try{main.setPointerCapture(id)}catch{}}
     return;
   }
   if(touchPointers.size>2)return;
 }else if(!e.isPrimary)return;
 if(!e.target.closest('[data-node]'))canvas.focus({preventScroll:true});
 const el=e.target.closest('[data-node]'),p=layout.find(p=>p.id===el?.dataset.node);
 drag={id:e.pointerId,el,p,x:e.clientX,y:e.clientY,sx:p?.x??x,sy:p?.y??y,children:null};
});
main.addEventListener('pointermove',e=>{
 if(e.pointerType==='touch'&&touchPointers.has(e.pointerId)){
   touchPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(pinch&&touchPointers.size>=2){
     const [a,b]=[...touchPointers.values()].slice(0,2);
     const distance=Math.hypot(a.x-b.x,a.y-b.y);
     const mx=(a.x+b.x)/2,my=(a.y+b.y)/2-main.offsetTop;
     if(pinch.distance>0){
       const next=limit(pinch.zoom*distance/pinch.distance,.18,2);
       zoom=next;x=mx-pinch.wx*zoom;y=my-pinch.wy*zoom;transform();
     }
     return;
   }
 }
 if(!drag||e.pointerId!==drag.id)return;
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
 if(!drag.moved&&Math.hypot(dx,dy)<5)return;
 if(!drag.moved){
   drag.moved=true;try{main.setPointerCapture(e.pointerId)}catch{}
   if(p)drag.children=branchChildren(p).map(entry=>({entry,x:entry.x,y:entry.y,el:branchElement(entry),pinned:!!pinnedPoint(entry.id)}));
 }
 const {el,p,sx,sy}=drag;
 if(!p){x=sx+dx;y=sy+dy;transform();return}
 p.x=sx+dx/zoom;p.y=sy+dy/zoom;
 el.style.left=p.x+'px';el.style.top=p.y+'px';
 const shiftX=p.x-sx,shiftY=p.y-sy;
 for(const child of drag.children??[]){
   if(child.pinned)continue;
   child.entry.x=child.x+shiftX;child.entry.y=child.y+shiftY;
   if(child.el){child.el.style.left=child.entry.x+'px';child.el.style.top=child.entry.y+'px';}
   for(const refresh of redrawEdges.get(child.entry.id)??[])refresh();
 }
 for(const refresh of redrawEdges.get(p.id)??[])refresh();
});
function drop(e){
 if(e.pointerType==='touch'){
   touchPointers.delete(e.pointerId);
   const wasPinching=!!pinch;
   if(touchPointers.size>=2)resetPinch();
   else pinch=null;
   if(wasPinching&&touchPointers.size===1&&(!drag||drag.id!==e.pointerId)){
     const [pointerId,point]=[...touchPointers.entries()][0];
     drag={id:pointerId,el:null,p:null,x:point.x,y:point.y,sx:x,sy:y};
     try{main.setPointerCapture(pointerId)}catch{}
     return;
   }
 }
 if(!drag||drag.id!==e.pointerId)return;
 const {p,moved}=drag;drag=null;
 if(p&&moved){
   previous=structuredClone(state);state.positions[p.id]={x:p.x,y:p.y};save();views();
 }
}
main.onpointerup=main.onpointercancel=drop;
main.addEventListener('focusin',e=>{
 if(view!=='map'||!e.target.matches('.node:focus-visible'))return;
 const p=layout.find(p=>p.id===e.target.dataset.node);
 if(!p)return;
 const cx=p.x*zoom+x,cy=p.y*zoom+y;
 if(cx<125||cx>main.clientWidth-125||cy<145||cy>main.clientHeight-110){
   x=main.clientWidth/2-p.x*zoom;y=main.clientHeight/2-p.y*zoom;transform();
 }
});
window.addEventListener('beforeunload',e=>{
 if(state&&(saveFailed||pendingSaves>0)){e.preventDefault();e.returnValue='';}
});
window.addEventListener('resize',()=>{
 if(!state||view!=='map')return;
 cancelAnimationFrame(resizeFrame);
 resizeFrame=requestAnimationFrame(()=>{if(state&&view==='map')draw(false)});
});
function bootError(err){
 const message=err?.message||'Reload Thread and try again.';
 const raw=!!(bootRecovery&&bootRecovery.raw!==undefined&&bootRecovery.raw!==null);
 $('#views').innerHTML='';$('#actions').innerHTML='';panel.hidden=true;main.className='';
 main.innerHTML='<section class="welcome bootError"><div class="intro"><div class="eyebrow">THREAD COULD NOT START</div><h1>Something went wrong.</h1><p>'+esc(message)+'</p><div class="row">'+btn('retryBoot','Try again','back','','primary')+(raw?btn('downloadBroken','Download saved copy','download'):'')+(raw?btn('askResetBroken','Start fresh','trash'):'')+(ext?btn('projects','Projects and privacy','layers'):'')+'</div></div></section>';
}
async function handleHash(){
 const hash=location.hash;
 if(hash!=='#captured'&&hash!=='#sample')return false;
 if(stale)return false;
 if(loading||dialog.open){
   pendingHash=hash;
   toast('Finish the open dialog before importing saved visits.');
   if(dialog.open&&!dialog.querySelector('.hashNotice'))dialog.insertAdjacentHTML('afterbegin','<p class="hashNotice" role="alert">Close this dialog to import saved visits.</p>');
   return false;
 }
 pendingHash='';
 try{history.replaceState(null,'',location.pathname+location.search)}catch{try{location.hash=''}catch{}}
 try{
   if(hash==='#captured'){if(ext)await act('captured')}
   else await act('sample');
 }catch(err){
   if(!stale)fail(err,{title:hash==='#captured'?'Could not import visits':'Something went wrong'});
 }
 return true;
}
window.addEventListener('hashchange',()=>{handleHash()});
async function boot(){
 try{
   let rawState;
   if(ext){
     try{await importSettings()}catch{/* Import checks retry later; the saved map can still open. */}
     const data=await chrome.storage.local.get(captureKey);
     rawState=data[captureKey];
     if(rawState!==undefined&&rawState!==null)bootRecovery={source:'extension',raw:rawState};
     captured=!!rawState?.sources?.length;revision=normalizeRevision(rawState?.revision);
     chrome.storage.onChanged.addListener((changes,area)=>{
       if(area!=='local'||!changes[captureKey])return;
       const map=changes[captureKey].newValue;
       if(!map){if(!clearing&&state&&!state.demo)location.reload()}
       else if(state&&!state.demo&&map.writer!==writer)outdated();
     });
   }
   try{stored=localStorage.getItem(key)}catch{stored=null}
   if(!ext&&stored){rawState=stored;bootRecovery={source:'web',raw:stored};}
   if((rawState===undefined||rawState===null)&&ext&&stored){
     // Old local demo maps stay readable in the extension when no capture map exists.
     try{const demo=JSON.parse(stored);if(demo&&typeof demo==='object'){rawState=stored;bootRecovery={source:'web',raw:stored};}}catch{}
   }
   if(rawState!==undefined&&rawState!==null){
     let parsed=rawState;
     if(typeof rawState==='string'){
       try{parsed=JSON.parse(rawState)}catch{throw Error('The saved map could not be read.');}
     }
     state=normalizeStoredMap(parsed);
   }else state=undefined;
   if(state){revision=normalizeRevision(state.revision);captured=!!state.sources?.length;}
   else{captured=false;if(!bootRecovery)revision=null;}
   if(state){view=initialView();draw(true)}else home();
   bootRecovery=null;
   await handleHash();
 }catch(err){
   state=undefined;byId.clear();
   bootError(err);
 }
}
boot();
