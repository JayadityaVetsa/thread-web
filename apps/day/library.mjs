// Only older web maps live here. Native captures remain in extension storage.
let database;
function open(){
 return database??=new Promise((resolve,reject)=>{
   const request=indexedDB.open('thread.local.maps',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('maps',{keyPath:'uid'});
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(Error('Browser storage is unavailable. Download your map before switching.'));
 });
}
async function query(method,value){
 const db=await open();
 return new Promise((resolve,reject)=>{
   const tx=db.transaction('maps',method==='get'||method==='getAll'?'readonly':'readwrite');
   const action=tx.objectStore('maps')[method](value);
   tx.oncomplete=()=>resolve(action.result);
   tx.onabort=()=>reject(Error('Could not update your library. Download the current map to keep a copy.'));
 });
}
export const archive=map=>query('put',map);
export const recall=uid=>query('get',uid);
export const discard=uid=>query('delete',uid);
export const library=async()=> (await query('getAll')).sort((a,b)=>b.updated-a.updated);
