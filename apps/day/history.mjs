// A one-shot read, initiated by a click. Never register a history listener.
export async function chromeVisits(api,startTime,endTime){
 if(!(Number.isFinite(startTime)&&endTime>startTime))throw Error('Check the date range.');
 const access={permissions:['history']};
 // Keep the request in the click gesture. Thread does not retain this permission.
 if(!await api.permissions.request(access))throw Error('History access declined. You can still open a JSON file.');
 try{
   const pages=await api.history.search({text:'',startTime,endTime,maxResults:5001});
   if(pages.length>5000)throw Error('More than 5,000 URLs. Choose a shorter range.');
   const rows=[];
   // Chrome returns one entry per URL. Look up repeats and clip to local days.
   const queue=pages.filter(p=>p.url?.startsWith('https://'));
   async function read(){
     while(queue.length){
       const {url,title}=queue.pop();
       for(const v of await api.history.getVisits({url})){
         if(v.visitTime<startTime||v.visitTime>=endTime||v.isLocal===false)continue;
         rows.push({url,title,time:v.visitTime,id:v.visitId,
           linkParentId:v.transition==='link'?v.referringVisitId:undefined});
       }
     }
   }
   await Promise.all(Array.from({length:8},read));
   return rows.sort((a,b)=>a.time-b.time);
 }finally{
   // A successful read must not fail because cleanup could not remove access.
   // The permission is optional and can still be removed in Chrome settings.
   try{
     const removed=await api.permissions.remove(access);
     if(!removed)console.warn('Thread could not remove history permission. Remove it in Chrome extension settings.');
   }catch(error){
     console.warn('Thread could not remove history permission.', error);
   }
 }
}
