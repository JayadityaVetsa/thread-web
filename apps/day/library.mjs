// Only older web maps live here. Native captures remain in extension storage.
const unavailable=()=>Error('Browser storage is unavailable. Download your map before switching.');
const failed=()=>Error('Could not update your library. Download the current map to keep a copy.');
let database=null,opening=null;

function closeDatabase(){
 if(!database)return;
 try{database.close()}catch{}
 database=null;
}

function open(){
 if(database)return Promise.resolve(database);
 if(opening)return opening;
 opening=new Promise((resolve,reject)=>{
   let request;
   try{request=indexedDB.open('thread.local.maps',1)}
   catch{opening=null;reject(unavailable());return}
   request.onupgradeneeded=()=>{
     const db=request.result;
     if(!db.objectStoreNames.contains('maps'))db.createObjectStore('maps',{keyPath:'uid'});
   };
   request.onsuccess=()=>{
     const db=request.result;
     db.onversionchange=()=>{if(database===db){closeDatabase();opening=null}};
     db.onclose=()=>{if(database===db){database=null;opening=null}};
     database=db;opening=null;resolve(db);
   };
   request.onerror=()=>{opening=null;reject(unavailable())};
 });
 return opening;
}

async function run(method,value,retry=true){
 const db=await open();
 return new Promise((resolve,reject)=>{
   let tx,action;
   try{
     tx=db.transaction('maps',method==='get'||method==='getAll'?'readonly':'readwrite');
     action=tx.objectStore('maps')[method](value);
   }catch{
     if(database===db)database=null;
     if(retry){run(method,value,false).then(resolve,reject);return}
     reject(failed());return;
   }
   tx.oncomplete=()=>resolve(action.result);
   tx.onerror=()=>reject(failed());
   tx.onabort=()=>reject(failed());
 });
}

export const archive=map=>run('put',map);
export const recall=uid=>run('get',uid);
export const discard=uid=>run('delete',uid);
export const library=async()=>{
 const rows=await run('getAll');
 return (Array.isArray(rows)?rows:[]).filter(m=>m&&typeof m==='object').sort((a,b)=>(b.updated??0)-(a.updated??0));
};
