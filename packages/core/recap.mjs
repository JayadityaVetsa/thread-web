// Turns searches and saved page details into a short account of the research.
// Everything here is quoted or derived from what was saved. When the evidence
// is thin a field stays empty. A conclusion only ever comes from the person.
import {stem,isAmbiguous,threadText} from './relate.mjs';
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const small=/^(?:a|an|and|as|at|but|by|for|from|in|into|of|on|or|per|the|to|vs|with|without|is|are)$/;
const unique=xs=>[...new Set(xs)];
const cut=(s,n)=>s.length>n?s.slice(0,n-1).replace(/\s+\S*$/,'').replace(/[\s,;:·–-]+$/,'')+'…':s;

// Page titles already spell names properly: JWST, LiFePO4, McDonald.
export function casingFrom(texts){
 const known=new Map(),proper=new Map(),plain=new Set();
 for(const text of texts){
  const all=String(text??'').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)??[];
  // A headline in Title Case says nothing about which words are names.
  const long=all.slice(1).filter(w=>w.length>3),headline=long.filter(w=>/^\p{Lu}/u.test(w)).length>long.length*.6;
  for(const [i,w] of all.entries()){
   const key=w.toLowerCase();
   if(/\p{L}.*\p{Lu}/u.test(w)&&!/^\p{Lu}{2}\p{Ll}/u.test(w)&&(w!==w.toUpperCase()||w.length<=5))known.set(key,w);
   else if(w===key)plain.add(key);
   else if(i&&!headline&&/^\p{Lu}/u.test(w))proper.set(key,(proper.get(key)??0)+1);
  }
 }
 // A page named exactly like a phrase in the search shows how to write it.
 known.phrases=unique(texts.flatMap(t=>String(t??'').split(/\s+[|–—-]\s+|:\s+/)).map(t=>t.trim()).filter(t=>/^\p{Lu}/u.test(t)&&t.split(' ').length<=5&&t.length>=5)).sort((a,b)=>b.length-a.length);
 for(const [k,n] of proper)if(n>=1&&!plain.has(k)&&!known.has(k))known.set(k,cap(k));
 return known;
}
const always=new Map(Object.entries({usb:'USB',gpu:'GPU',cpu:'CPU',ram:'RAM',ssd:'SSD',ai:'AI',api:'API',tv:'TV',uk:'UK',us:'US',usa:'USA',eu:'EU',nyc:'NYC',css:'CSS',html:'HTML',sql:'SQL',ira:'IRA',diy:'DIY',iphone:'iPhone',ipad:'iPad',ios:'iOS',macbook:'MacBook',macos:'macOS',vpn:'VPN',pc:'PC',cnn:'CNN',hvac:'HVAC',led:'LED',ev:'EV',adhd:'ADHD',hiit:'HIIT',i:'I'}));
const units=s=>s.replace(/\b(\d+)\s*(gb|tb|mb)\b/gi,(_,n,u)=>n+' '+u.toUpperCase());
const words=(s,casing,title)=>units(s).split(/\s+/).map((w,i)=>{
 const bare=w.replace(/^[("'“]+|[)"'”,.:;!?]+$/g,''),key=bare.toLowerCase();
 if(bare!==key)return w;
 const known=always.get(key)??casing?.get(key);
 if(small.test(key)&&i)return w;
 return known?w.replace(bare,known):title||!i?w.replace(bare,cap(bare)):w;
}).join(' ');
export const titleCase=(s,casing)=>words(s.trim(),casing,true);
export const sentenceCase=(s,casing)=>{
 let text=words(s.trim(),casing,false);
 for(const phrase of casing?.phrases??[]){
   const i=text.toLowerCase().indexOf(phrase.toLowerCase()),end=i+phrase.length;
   if(i>=0&&!/[\p{L}\p{N}]/u.test(text[i-1]??'')&&!/[\p{L}\p{N}]/u.test(text[end]??''))text=text.slice(0,i)+phrase+text.slice(end);
 }
 return text;
};

const asks=/^(?:how|why|what|which|who|whom|when|where|is|are|was|were|do|does|did|can|could|should|will|would)\b/i;
const pick=/\s+(?:which (?:one )?(?:is |are )?(?:to (?:get|buy|choose|pick|use)|better|best|should.*)|what(?:'s| is) better|which)\s*$/i;
const spoken={isnt:"isn't",wont:"won't",dont:"don't",cant:"can't",doesnt:"doesn't",didnt:"didn't",arent:"aren't",wasnt:"wasn't",whats:"what's"};
const clean=q=>q.normalize('NFKC').replace(/\b(?:isnt|wont|dont|cant|doesnt|didnt|arent|wasnt|whats)\b/gi,w=>spoken[w.toLowerCase()]).replace(/\s+/g,' ').trim().replace(/[?.!\s]+$/,'').replace(/\s+(?:reddit|quora|20[2-3]\d)$/i,'');
// "knee pain after running what causes it" is a subject and then a question.
const subject=q=>{
 const m=q.match(/^(.+?)\s+(?:what|which|who|why|how|is it|are they|does it|do they|should i|can i)\b.*$/i);
 return m&&m[1].split(' ').length>=2&&!asks.test(q)?m[1]:q;
};
export function shortTitle(query,casing){
 let q=clean(query).replace(pick,'');
 let m;
 if(m=q.match(/^(.+?)\s+(?:vs\.?|versus)\s+(.+)$/i))return cut(titleCase(q.replace(/\s+versus\s+/i,' vs '),casing),60);
 if(m=q.match(/^why (?:is|are|was|were) (?:the )?(.+?) (?:so )?(?:important|significant)$/i))return cut(titleCase(m[1],casing),46)+': Significance';
 if(m=q.match(/^why (?:is|are|was|were) (?:the )?(.+?) so (.+)$/i))return cut(titleCase(m[1],casing)+': Why So '+titleCase(m[2],casing),60);
 if(m=q.match(/^why (?:did|does|do) (?:the )?(.+)$/i))return cut(titleCase('why '+m[1],casing),60);
 if(m=q.match(/^how (?:to|do i|do you|can i|should i) (.+)$/i))q=m[1];
 else if(m=q.match(/^what (?:do|does|did) (.+)$/i))q='what '+m[1];
 else if(m=q.match(/^(?:what|which|who) (?:is|are|was|were) (?:the )?(.+)$/i))q=m[1];
 else q=subject(q);
 return cut(titleCase(q,casing),60);
}
const pairOf=q=>{
 const m=clean(q).replace(pick,'').replace(/^(?:compare|which is better)\s+/i,'').match(/^(.{2,48}?)\s+(vs\.?|versus|or)\s+(.{2,60}?)(?:\s+(?:for|in terms of)\s+(.+))?$/i);
 return m&&!asks.test(m[1])?{a:m[1],b:m[3],kind:m[2],use:m[4]}:null;
};
export function asQuestion(query,casing){
 const q=clean(query),text=s=>sentenceCase(s,casing);
 let m;
 if(asks.test(q)){
   if(m=q.match(/^how to (.+)$/i))return text('how do I '+m[1])+'?';
   return text(q)+'?';
 }
 const pair=pairOf(q);
 if(pair){
   // "yellow leaves root rot or overwatering" asks for a cause, not a purchase.
   if(/\b(?:yellow|brown|rot|pain|error|not|problem|mold|leak\w*|noise|smell|dying|dead|sick|swollen|rash|bug|broken)\b/i.test(q)&&/^or$/i.test(pair.kind))
     return text(pair.a)+' or '+text(pair.b).replace(/^./,c=>c.toLowerCase())+'?';
   return titleCase(pair.a,casing)+' or '+titleCase(pair.b,casing)+(pair.use?' for '+pair.use:'')+': which fits best?';
 }
 if(m=q.match(/^(.+?) causes?$/i))return text('what causes '+m[1])+'?';
 if(/^(?:exercises|tips|ideas|ways|foods|places|things|tools) /i.test(q))return text('what are good '+q)+'?';
 if(m=q.match(/^(?:best|top) (.+)$/i))return text('what is the best '+m[1])+'?';
 const head=subject(q);
 if(head!==q)return text(head)+': '+q.slice(head.length).trim()+'?';
 if(/\b(?:not|won't|wont|error|fail\w*|broken|stuck|leaking|draining|vomiting|crying|crash\w*)\b/i.test(q))return 'How do I fix this: '+text(q)+'?';
 if(/\b(?:itinerary|recipe|plan|checklist|routine|schedule|layout|design)\b/i.test(q))return text('what is a good '+q)+'?';
 return 'What should I know about '+text(q).replace(/^./,c=>casing?.has(q.split(' ')[0].toLowerCase())||always.has(q.split(' ')[0].toLowerCase())?c:c.toLowerCase())+'?';
}
// Label a branch by what is new in it, not by a category.
export function branchLabel(query,root,casing){
 const q=clean(query);
 if(!root||root===query||pairOf(q))return pairOf(q)?shortTitle(q,casing):cut(sentenceCase(q,casing),72);
 const known=new Set((clean(root).toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]).map(stem));
 const parts=q.split(' ');
 let i=0;
 while(i<parts.length&&known.has(stem(parts[i].toLowerCase())))i++;
 const rest=parts.slice(i);
 return cut(sentenceCase(i&&rest.length>=2&&!/^(?:and|or|with|for|of|in|on|to|vs)$/i.test(rest[0])?rest.join(' '):q,casing),72);
}

const boiler=/\b(?:cookies?|subscribe|newsletter|sign up|shop now|free shipping|all rights reserved|javascript|log in|click here|add to cart|browse our|we use|learn more|discover more|read more|contact us|page \d+)\b/i;
// Sentences selling the article say nothing about the subject.
const pitch=/^(?:here(?:'|’)?s|here are|find|learn|discover|decide|get|explore|check|read|see|follow|join|before you|whether you|if you(?:'|’)?re|looking|with the right|ready|want|this (?:guide|article|post|page|itinerary|blog|video)|these (?:\d+|\w+) (?:are|tips|pointers)|(?:a|the|our) (?:complete|ultimate|full|\d+[- ]day)|the best|how|why|what|frustrated)\b|\b(?:we|we(?:'|’)ve|our|us|my)\b|\bto help you\b|\bexplains?\b|\bweighs? in/i;
const vocabulary=text=>new Set([...threadText(text).query]);
function sentences(e){
 const list=(e.description??'').split(/(?<=[.!?])\s+(?=[\p{Lu}\d“"])/u);
 return list.map(s=>s.trim()).filter(s=>s.length>=35&&s.length<=260&&!boiler.test(s)&&!/…$|\.\.\.$/.test(s)||s.length>=60&&!boiler.test(s));
}
// One line per page. Prefer a statement that answers the search that found it.
export function keyPoints(ranked,queryOf,limit=4){
 const found=[],seen=new Set();
 for(const e of ranked){
   const query=vocabulary(queryOf(e)??''),title=vocabulary(e.pageTitle??'');
   const best=sentences(e).map(text=>{
     const own=vocabulary(text),hits=[...own].filter(w=>query.has(w)).length;
     const fresh=[...own].filter(w=>!title.has(w)).length;
     return {text,score:Math.min(3,hits)+(/\d/.test(text)?1:0)+Math.min(2,fresh/4)-(/\?$/.test(text)?2.5:0)-(pitch.test(text)?2.5:0)};
   }).sort((a,b)=>b.score-a.score)[0];
   if(!best||best.score<1.5)continue;
   const key=best.text.toLowerCase().slice(0,60);
   if(seen.has(key))continue;
   seen.add(key);
   found.push({text:cut(best.text,190),sourceId:e.id});
   if(found.length===limit)break;
 }
 return found;
}

const spelled={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12};
const amount=/\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)(?:\s*(?:-|–|—|to|or)\s*(\d+(?:\.\d+)?|two|three|four|five|six|seven|eight|nine|ten|twelve))?[\s-]*(weeks?|days?|hours?|minutes?|months?|years?|%|percent|°\s?[fc]|degrees|mg|mcg|grams?|cups?|litres?|liters?|gallons?|miles?|km)(?![\p{L}])/giu;
function amounts(e){
 const out=[];
 for(const text of unique([e.pageTitle,...e.headings??[],...(e.description??'').split(/(?<=[.!?;])\s+/)].filter(Boolean))){
   for(const m of text.matchAll(amount)){
     const n=x=>spelled[x?.toLowerCase()]??Number(x),low=n(m[1]),high=m[2]?n(m[2]):low;
     const unit=m[3].toLowerCase().replace(/^percent$/,'%').replace(/\s/g,'').replace(/s$/,'');
     // Words right beside the number say what is being measured.
     const near=new Set([...vocabulary(text.slice(Math.max(0,m.index-45),m.index+m[0].length+45))]);
     out.push({low:Math.min(low,high),high:Math.max(low,high),unit,near,said:m[0].replace(/\s+/g,' ').trim(),text});
   }
 }
 return out;
}
// Two pages under one search give ranges that do not meet for the same thing.
export function disagreement(pages,query){
 const topic=vocabulary(query),asked=amounts({pageTitle:query}).map(a=>a.unit);
 const lead=[...topic].filter(w=>!isAmbiguous(w));
 const rows=pages.map(e=>({e,found:amounts(e).filter(a=>!asked.includes(a.unit)&&lead.some(w=>a.near.has(w)))}));
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
   if(new URL(rows[i].e.reopenUrl||rows[i].e.url).hostname===new URL(rows[j].e.reopenUrl||rows[j].e.url).hostname)continue;
   for(const x of rows[i].found){
     const same=rows[j].found.filter(y=>y.unit===x.unit&&lead.some(w=>x.near.has(w)&&y.near.has(w)));
     // Any overlap between the two pages means they may well agree.
     const all=rows[i].found.filter(o=>o.unit===x.unit);
     if(!same.length||all.some(o=>same.some(y=>o.low<=y.high&&y.low<=o.high)))continue;
     const y=same[0];
     if(Math.max(x.high,y.high)/Math.max(.1,Math.min(x.low,y.low))>12)continue;
     const told=a=>a.high>1&&/[a-z]$/i.test(a.said)&&!/s$|percent$|km$|mg$|mcg$|\b[fc]$/i.test(a.said)?a.said.replace(/[\s-]+(?=[a-z]+$)/i,' ')+'s':a.said;
     return {kind:'differ',text:'Sources may disagree: '+told(x)+' in one, '+told(y)+' in the other.',sourceIds:[rows[i].e.id,rows[j].e.id]};
   }
 }
 return null;
}
const plain=s=>String(s??'').toLowerCase().replace(/[\d\s\p{P}]+/gu,' ').trim();
export function changedPage(visits){
 const read=visits.filter(e=>e.pageTitle&&e.description).sort((a,b)=>a.time-b.time);
 const first=read[0],last=read.at(-1);
 if(!first||last.time-first.time<20*3600000)return null;
 if(plain(first.description)===plain(last.description)&&plain(first.pageTitle)===plain(last.pageTitle))return null;
 return {kind:'changed',text:'“'+cut(last.pageTitle,60)+'” looks different from when you first saved it.',sourceIds:[last.id]};
}
// Links between projects: one source used twice, or a page elsewhere that
// covers a question still open here.
export function connectProjects(items,encode){
 const rarity=new Map();
 const rare=w=>{if(!rarity.has(w))rarity.set(w,!isAmbiguous(w)&&encode.rarity(w)>=94);return rarity.get(w);};
 const label=e=>'“'+cut(e.pageTitle||e.title,60)+'”';
 // Index once. Comparing every page with every question gets slow quickly.
 const byUrl=new Map(),byWord=new Map();
 for(const q of items)for(const [url,e] of q.pages){
   if(!byUrl.has(url))byUrl.set(url,[]);
   byUrl.get(url).push({q,e});
   const text=threadText(e.pageTitle??'',[],[...e.headings??[],e.description??'']);
   for(const w of new Set([...text.words.keys(),...text.details])){
     if(!byWord.has(w))byWord.set(w,[]);
     byWord.get(w).push({q,e});
   }
 }
 for(const p of items){
   for(const [url,e] of p.pages)for(const {q} of byUrl.get(url)){
     if(q===p||p.links.length>=2||p.links.some(l=>l.other===q.id))continue;
     p.links.push({kind:'shared',other:q.id,text:label(e)+' also appears in “'+q.title+'”.',sourceIds:[e.id]});
   }
   if(!p.question||!encode)continue;
   const hits=new Map();
   for(const [w,spelling] of threadText(p.question).words){
     if(!rare(spelling))continue;
     for(const {q,e} of byWord.get(w)??[])if(q!==p){const hit=hits.get(e)??{q,n:0};hit.n++;hits.set(e,hit);}
   }
   for(const [e,{q}] of [...hits].filter(([,h])=>h.n>=2).sort((a,b)=>b[1].n-a[1].n)){
     if(p.links.length>=2||p.links.some(l=>l.other===q.id))continue;
     p.links.push({kind:'answers',other:q.id,text:label(e)+', saved under “'+q.title+'”, may help with your open question.',sourceIds:[e.id]});
   }
 }
}
