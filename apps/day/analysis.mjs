import {localEncoder} from '../../packages/core/embeddings.mjs';
import {analyzeDay,relatedPages} from '../../packages/core/day.mjs';
import {mergeReview} from '../../packages/core/merge.mjs';
let model;
self.onmessage=async({data:{events,pair,pasted,phrase}})=>{
 try{
   const encode=await(model??=localEncoder());
   let result;
   if(phrase)result=relatedPages(events,phrase,encode);
   else if(pair)result=mergeReview(...pair,new Map(events.map(e=>[e.id,e])),encode);
   else result=analyzeDay(events,encode,pasted);
   self.postMessage({result});
 }catch(err){model=null;self.postMessage({error:err.message})}
};
