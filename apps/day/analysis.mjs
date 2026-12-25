import {localEncoder} from '../../packages/core/embeddings.mjs';
import {analyzeDay} from '../../packages/core/day.mjs';
import {mergeReview} from '../../packages/core/merge.mjs';
let model;
self.onmessage=async({data:{events,pair}})=>{
 try{
   const encode=await(model??=localEncoder());
   const result=pair?mergeReview(...pair,new Map(events.map(e=>[e.id,e])),encode):analyzeDay(events,encode);
   self.postMessage({result});
 }catch(err){model=null;self.postMessage({error:err.message})}
};
