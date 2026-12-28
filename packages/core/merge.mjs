import {similarity} from './embeddings.mjs';
import {threadText,isAmbiguous} from './relate.mjs';
import {disagreement} from './recap.mjs';

export const label=e=>e.query||e.pageTitle||e.title||'';
const terms=text=>threadText(text).words;
const unique=xs=>[...new Set(xs)];
const overlap=(a,b)=>[...a.keys()].filter(w=>b.has(w));
const content=e=>[label(e),e.description].filter(Boolean).join(' ');
const generic=new Set('guide review best tip price list example cost price comparison plan tutorial day travel visit time'.split(' '));

// Suggestions quote or point to both sides. Never treat similarity as a verdict.
export function compareGroups(a,b,encode){
 const words=rows=>{
   const result=new Map();
   for(const e of rows)for(const [key,word] of terms(content(e))){
     if(key.length<3||generic.has(key))continue;
     if(!result.has(key))result.set(key,{word,ids:[]});
     result.get(key).ids.push(e.id);
   }
   return result;
 };
 const left=words(a),right=words(b);
 const common=overlap(left,right).sort((x,y)=>score(y)-score(x));
 function score(k){return Math.min(left.get(k).ids.length,right.get(k).ids.length)*2+(isAmbiguous(k)?-3:0)+(encode?.rarity?.(left.get(k).word)??0)/100}
 const shared=common.slice(0,5).map(k=>({text:left.get(k).word,ids:[left.get(k).ids[0],right.get(k).ids[0]]}));
 // Repeated adjacent words often form a place or concept. Preserve the
 // original phrase so the map can say why two sources belong together.
 const phrases=rows=>{
   const result=new Map();
   for(const e of rows){
     const words=content(e).match(/[\p{L}\p{N}]+/gu)??[];
     for(let i=1;i<words.length;i++){
       const pair=words.slice(i-1,i+1).join(' ');
       if(terms(pair).size===2&&pair.length<=24)result.set(pair.toLowerCase(),{text:pair,id:e.id});
     }
   }
   return result;
 };
 const aPairs=phrases(a),bPairs=phrases(b);
 const phrase=overlap(aPairs,bPairs).find(p=>[...terms(p).keys()].every(k=>common.includes(k)));
 const match=phrase?{text:aPairs.get(phrase).text,ids:[aPairs.get(phrase).id,bPairs.get(phrase).id]}:null;
 const vector=rows=>encode?.(rows.slice(0,8).map(label).join(' ').slice(0,600));
 return {shared,match,similarity:similarity(vector(a),vector(b)),specific:common.some(w=>!isAmbiguous(w))};
}

export function mergeReview(a,b,events,encode){
 const rows=g=>g.ids.map(id=>events.get(id)).filter(Boolean);
 const left=rows(a),right=rows(b);
 if(!left.length||!right.length)throw Error('Choose two themes with sources.');
 const {shared,match,similarity:related}=compareGroups(left,right,encode);
 const facts=[];
 const page=rows=>rows.filter(x=>!x.query);
 const cite=rows=>(rows.find(x=>x.query)??rows[0]).id;
 const ids=[cite(left),cite(right)];
 const subject=match?.text||shared[0]?.text;
 const trim=s=>s.length<=46?s:s.slice(0,45).replace(/\s+\S*$/,'')+'…';
 const shorter=[a.title,b.title].sort((x,y)=>x.length-y.length)[0];
 const names=[a.title,b.title].map(trim);
 const topicWords=terms(subject||'');
 const distinctive=names.map(s=>s.split(/\s+/).filter(w=>![...terms(w).keys()].some(k=>topicWords.has(k))).join(' '));
 const heading=subject?subject[0].toUpperCase()+subject.slice(1):'';
 const title=a.title===b.title?shorter:subject&&distinctive.every(s=>s.length>2&&terms(s).size)?
   heading+' · '+distinctive.join(' & '):names.join(' & ');
 const goal=subject?'Compare the evidence about '+subject+' across “'+names[0]+'” and “'+names[1]+'”.':
   'What connects “'+names[0]+'” and “'+names[1]+'”?';
 if(shared.length)facts.push({text:'Shared terms · '+shared.map(x=>x.text).join(', '),ids:unique(shared.flatMap(x=>x.ids))});
 const topic=shared.map(s=>s.text).join(' ');
 outer:for(const x of page(left).slice(0,24))for(const y of page(right).slice(0,24)){
   const conflict=disagreement([x,y],topic);
   if(conflict){facts.push({text:conflict.text,ids:conflict.sourceIds});break outer;}
 }
 for(const [queries,sources] of [[left,right],[right,left]]){
   const candidates=page(sources).map(e=>({e,words:terms(content(e)),v:encode?.(content(e))}));
   for(const q of queries.filter(e=>e.query).slice(0,8)){
     const v=encode?.(q.query),words=terms(q.query);
     const ranked=candidates.map(({e,words:w,v:other})=>{
       const count=overlap(words,w).length,sim=similarity(v,other);
       return {e,score:count>=2||count&&sim>.42||sim>.65?count+sim:0};
     }).sort((x,y)=>y.score-x.score);
     if(ranked[0]?.score){facts.push({text:'Possible lead for “'+q.query+'” · '+label(ranked[0].e),ids:[q.id,ranked[0].e.id]});break;}
   }
 }
 return {title,goal,ids:unique([...ids,...match?.ids??[],...shared.slice(0,3).flatMap(s=>s.ids)]),facts,related};
}
