// English WordPiece and normalized mean pooling for the bundled static model.
// No web service, persisted vectors, or executable model code.
export function createEncoder(vocab,buffer){
 const n=Object.keys(vocab).length;
 if(n!==29528||buffer.byteLength!==260*n)throw Error('Invalid local embedding assets');
 const scales=new Float32Array(buffer,0,n),weights=new Int8Array(buffer,n*4);
 function pieces(word){
   if(word.length>100)return [];
   const ids=[];
   for(let i=0;i<word.length;){
     let end=word.length;
     while(end>i){
       const token=(i?'##':'')+word.slice(i,end);
       if(Object.hasOwn(vocab,token)){ids.push(vocab[token]);break;}
       end--;
     }
     if(end===i)return [];
     i=end;
   }
   return ids;
 }
 const pooled=text=>{
   const result=new Float32Array(256);
   const words=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)??[];
   for(const w of words.slice(0,128))for(const id of pieces(w)){
     const scale=scales[id];
     for(let i=0;i<256;i++)result[i]+=weights[id*256+i]*scale;
   }
   return result;
 };
 const encode=text=>{
   const result=pooled(text),norm=Math.hypot(...result)||1;
   for(let i=0;i<256;i++)result[i]/=norm;
   return result;
 };
 // The model gives frequent words short vectors. Length doubles as rarity.
 // A word it has to spell out of pieces is unusual by definition.
 const rarity=new Map();
 encode.rarity=word=>{
   const key=String(word);
   if(!rarity.has(key))rarity.set(key,pieces(word).length===1?Math.hypot(...pooled(word)):120);
   return rarity.get(key);
 };
 return encode;
}
export function similarity(a,b){
 if(!a||!b)return 0;
 let sum=0;
 for(let i=0;i<a.length;i++)sum+=a[i]*b[i];
 return sum;
}
export async function localEncoder(){
 const asset=async name=>{
   const response=await fetch(new URL('../../models/potion/'+name,import.meta.url));
   if(!response.ok)throw Error('Missing local model');
   return response;
 };
 const [vocab,data]=await Promise.all([asset('vocab.json').then(r=>r.json()),asset('weights.i8').then(r=>r.arrayBuffer())]);
 return createEncoder(vocab,data);
}
