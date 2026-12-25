// Intent is inferred from question form. Original strings and addresses remain
// on the visits. The hierarchy describes a line of inquiry, not browser clicks.
const unit=/\b(\d+(?:\.\d+)?)\s*(gb|mb|tb|kg|lbs?|mah|hz|mp|mm|cm|km|mph|gbps|w|kw)\b/gi;
export const questionKey=text=>text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
  .replace(unit,'$1$2').replace(/[?!.]+$/,'');
const price=/\b(?:cheapest|lowest price|price[s]?|pricing|budget|affordable|costs?|deals?|under [$£€]?\d+)\b/i;
export const need=/\b(?:requirements?|minimum|recommended|enough|need(?:ed)?|how much|how many|required|sufficient|supports?|compatible|compatibility)\b/i;
const keyWords=s=>questionKey(s).match(/[\p{L}\p{N}]+/gu)??[];
const pretty=text=>text.trim().replace(unit,(_,n,u)=>n+' '+(/^(?:gb|tb|mb|mp|w)$/i.test(u)?u.toUpperCase():u))
 .replace(/\b(?:ram|ssd|cpu|gpu|usb|pc|ai|cnn|api)\b/gi,s=>s.toUpperCase())
 .replace(/\b(\d+ [GMT]B) RAM\b/g,'$1 of RAM');
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const name=s=>pretty(s).replace(/\b[a-z][a-z\d-]*/g,w=>/^(?:and|for|by|with|in|the|to|of|at|on|or)$/.test(w)?w:cap(w));
const short=(s,n=76)=>s.length>n?s.slice(0,n-1).replace(/\s+\S*$/,'')+'…':s;
const strip=s=>s.replace(/^(?:the )?(?:best|top(?: \d+)?|how to choose|find|choosing|what is the best)\s+/i,'');
const unique=xs=>[...new Set(xs)];
function comparison(text){
 const cleaned=text.replace(/^(?:compare|comparison of|differences? between|which is better)\s+/i,'');
 const parts=cleaned.split(/(?:\s+(?:vs\.?|versus|or)\s+|\s+compared (?:with|to)\s+)/i);
 if(parts.length===1&&cleaned!==text)parts.splice(0,1,...cleaned.split(/\s+(?:and|with|to)\s+/i));
 if(parts.length!==2)return null;
 const [right,criterion='']=parts[1].split(/\s+(?:for|on|in terms of)\s+/i);
 const pair=[parts[0],right].map(x=>x.trim().replace(/[?!.]+$/,''));
 if(pair.some(x=>!x||x.length>44||x.split(' ').length>6)||questionKey(pair[0])===questionKey(pair[1]))return null;
 return {pair:pair.map(name),criterion:pretty(criterion)};
}
function followUp(pair,text){
 const words=new Set(keyWords(text));
 const keys=pair.map(keyWords);
 const hits=keys.map((list,i)=>{
   const specific=list.filter(w=>!keys[1-i].includes(w));
   return specific.length&&specific.every(w=>words.has(w));
 });
 if(hits.filter(Boolean).length!==1)return null;
 return pair[hits.findIndex(Boolean)];
}
export const comparedOption=(earlier,later)=>{
 const match=comparison(earlier);
 return match?followUp(match.pair,later):null;
};
export const specificQuery=text=>Boolean(comparison(text)||text.match(unit));
function intent(text){
 const match=comparison(text);
 if(match)return {role:'Comparison',match};
 if(price.test(text)&&!/^how much (?!does|is)/i.test(text))return {role:'Price check'};
 if(need.test(text))return {role:'Requirements'};
 return {role:'Research'};
}
function candidateTitle(text){
 const phrase=strip(text).replace(/\s+(?:for|with|under|in)\s+.+$/i,'');
 return phrase.length>=4&&phrase.length<=36?cap(pretty(phrase)):'';
}
function itemLabel(node){
 const {match,role,query}=node;
 if(match)return match.pair.join(' vs ')+(match.criterion?' · '+match.criterion:'');
 let text=strip(query);
 if(role==='Price check')text=text.replace(/^(?:cheapest|affordable|lowest price (?:on|for))\s+/i,'');
 if(node.option&&text.toLowerCase().startsWith(node.option.toLowerCase()))text=node.option+text.slice(node.option.length);
 return cap(pretty(text));
}
export function planTree(rows){
 const groups=new Map(),branchOf=new Map(),questions=[];
 // Keep variant URLs and all their notes accessible, even when the question
 // differs only by capitalization, spacing, or the spelling of a unit.
 for(const row of rows){
   const {e}=row;
   if(!e.query)continue;
   const key=questionKey(e.query);
   let node=groups.get(key);
   if(!node){
     node={id:e.id,query:e.query,...intent(e.query),sourceIds:[],questions:[],tokens:row.primary};
     questions.push(node);
     groups.set(key,node);
   }
   node.questions.push(e);
   branchOf.set(e.id,node);
 }
 const other={id:'other',query:'',role:'Sources',title:'Related sources',sourceIds:[],questions:[]};
 for(const row of rows)(branchOf.get(row.branch)??other).sourceIds.unshift(row.e.id);
 const first=questions.find(n=>n.role==='Research'&&/^(best|top|which|what|choosing)\b/i.test(n.query))??questions[0];
 if(first&&questions[0]!==first)questions.unshift(...questions.splice(questions.indexOf(first),1));
 const lastSearch=rows.findLast(r=>r.e.query)?.e;
 const latest=branchOf.get(lastSearch?.id);
 // A procedure followed by a troubleshooting question is a change of
 // intent. "A or B" in that question need not represent a purchase choice.
 const troubleshooting=first&&latest!==first&&/^(?:how (?:to|do|can)|steps to|guide to)\b/i.test(first.query)&&
   /\b(?:why|causes?|symptoms?|fix|troubleshoot|diagnos\w*|or)\b/i.test(latest.query)&&
   !/\b(?:vs\.?|versus|compare)\b/i.test(latest.query)&&[...first.tokens].some(t=>latest.tokens.has(t));
 if(troubleshooting){
   latest.role='Follow-up';
   delete latest.match;
 }
 const comparisons=questions.filter(n=>n.match);
 const nodes=[];
 for(const q of questions){
   if(q!==first){
     const compared=comparisons.findLast(c=>c.questions[0].time<q.questions[0].time&&followUp(c.match.pair,q.query));
     if(compared&&!q.match){
       q.parent=compared.id;
       q.option=followUp(compared.match.pair,q.query);
       if(q.role==='Research')q.role='Follow-up';
     }else q.parent=first.id;
   }
   q.title=itemLabel(q);
   // Only bundle questions sharing an intent AND substantive terms. Never
   // collapse different prices or opposing options into a single answer.
   const related=['Requirements','Research'].includes(q.role)&&nodes.find(n=>n.role==='Requirements'&&n.parent===q.parent&&
     [...n.tokens].filter(t=>q.tokens.has(t)).length>=2);
   if(related){
     related.sourceIds.push(...q.sourceIds);
     related.questions.push(...q.questions);
     if(q===latest)related.current=true;
     continue;
   }
   q.current=q===latest;
   nodes.push(q);
 }
 if(other.sourceIds.length)nodes.push(other);
 const times=new Map(rows.map(r=>[r.e.id,r.e.time]));
 const byId=new Map(rows.map(r=>[r.e.id,r.e]));
 for(const q of nodes){
   if(q===first&&q.role==='Research')q.role='Starting point';
   q.sourceIds.sort((a,b)=>times.get(b)-times.get(a));
   const pages=q.sourceIds.map(id=>byId.get(id)).filter(e=>!e.query);
   q.pageCount=unique(pages.map(e=>e.reopenUrl)).length;
   q.queryCount=unique(q.questions.map(e=>questionKey(e.query))).length;
   q.detail=short(unique(pages.map(e=>e.pageTitle||e.title)).slice(0,2).join(' · '));
   if(q.queryCount>1){
     q.title=cap(pretty(strip(q.query).replace(/^(?:how much|how many|minimum|recommended)\s+/i,'')));
   }
 }
 const focus=latest?.option;
 const compared=comparisons.find(c=>c.id===latest?.parent)??comparisons.at(-1);
 const match=compared?.match;
 let title,summary,question,questionSource;
 if(match){
   const subject=first!==compared&&['Starting point','Price check'].includes(first.role)&&candidateTitle(first.query);
   // "Lisbon itinerary" then "Lisbon card or tickets" compares one detail of
   // a bigger goal. "Best laptop" then "A or B" compares the goal itself.
   const about=subject?keyWords(subject):[],named=new Set(match.pair.flatMap(keyWords));
   const detail=strip(first.query)===first.query&&about.length>1&&!named.has(about.at(-1))&&about.some(w=>named.has(w));
   title=detail?short(first.title):subject?subject+' comparison':match.pair.join(' vs ');
   summary='You compared '+match.pair.join(' and ')+(match.criterion?' on '+match.criterion:'')+'.';
   if(focus){
     const spec=latest.query.match(/\bwith\s+(.+?)\s*$/i)?.[1];
     const priceCheck=latest.role==='Price check';
     const target=focus+(spec?' with '+pretty(spec):'');
     summary+=' You then '+(priceCheck?'searched for '+(/\bcheapest\b/i.test(latest.query)?'the cheapest ':''):'looked further into ')+target+'.';
     question=priceCheck&&spec?'Which option offers '+pretty(spec)+' at the lower price?':
       'How does '+focus+' compare with '+match.pair.find(s=>s!==focus)+'?';
     // Tie a concrete spec to an actual requirements question. This is
     // deliberately phrased as a check, never a claim of compatibility.
     const words=keyWords(match.criterion);
     if(spec&&words.length&&words.every(w=>keyWords(spec).includes(w))){
       const requirements=nodes.find(n=>n.role==='Requirements'&&words.every(w=>n.tokens.has(w)));
       const use=requirements?.questions.find(e=>/\bfor .+/i.test(e.query));
       const context=use?.query.match(/\bfor (.+)/i)?.[1].replace(/[?.!]+$/,'');
       if(context&&context.length<=55&&spec.length<=36&&/^\d/.test(spec)){
         question='Is '+pretty(spec)+' enough for '+context+'?';
         questionSource=use.id;
       }
     }
   }else if(match.criterion)question='Which option better fits your needs for '+match.criterion+'?';
   else question='Which option fits your needs better?';
 }
 if(!match&&first&&questions.length>1){
   const start=short(cap(pretty(strip(first.query))),56);
   if(first.role==='Starting point'&&start.length<first.query.length&&!start.endsWith('…'))title=start;
   if(first.role==='Requirements')title=short(cap(pretty(first.query.replace(/^(?:how much|how many|minimum|recommended)\s+/i,''))),60);
   const stages=nodes.filter(n=>n.query);
   const end=stages.find(n=>n.current);
   if(end&&end!==first){
     const transition=end.role==='Price check'?'checking prices for ':end.role==='Requirements'?'checking requirements for ':'';
     const target=end.role==='Requirements'?end.title.replace(/^(?:how much |how many |minimum )?/i,'').replace(/ requirements?$/i,''):end.title;
     summary='Your research moved from “'+short(first.title,58)+'” to '+transition+'“'+short(target,64)+'”.';
   }else if(end&&end.queryCount>1)summary='You explored '+end.queryCount+' related questions about '+short(end.title,72)+'.';
 }
 let shift;
 if(troubleshooting&&latest.pageCount){
   shift=latest.id;
   if(latest.pageCount>=first.pageCount)title=short(latest.title);
   summary='Shifted from “'+short(first.title,58)+'” to “'+short(latest.title,76)+'”.';
 }else if(match&&first!==compared&&first.pageCount>compared.pageCount&&!focus&&first.role==='Starting point'){
   title=short(first.title);
 }
 const later=comparisons.length?questions.filter(q=>q.option&&q!==compared):[];
 const favourites=unique(later.map(q=>q.option));
 // Two separate follow-ups on one option, none on the other, hint at a lean.
 const leaning=later.length>=2&&favourites.length===1?favourites[0]:null;
 const goal=shift?latest:compared&&first!==compared&&first?.role!=='Starting point'?compared:first;
 return {title,summary,question,goal,leaning,latestQuery:latest?.query,questionSource,focus,compared,shift,searches:questions.length,
   sections:nodes.map(({id,role,query,title,sourceIds,detail,current,parent,pageCount,queryCount})=>
     ({id,role,query,title:short(title),sourceIds,detail,current,parent,pageCount,queryCount}))};
}

// Evaluate a split group against the comparison criterion as a whole. A
// shared attribute alone is too weak. Require a corroborating question and
// local continuity. Never bridge two independent comparisons or saved groups.
export function joinRequirements(groups,evidence){
 const profiles=groups.filter(g=>!g.fixed&&g.rows.length).map(g=>{
   const qs=[...new Map(g.rows.filter(r=>r.e.query).map(r=>[questionKey(r.e.query),r])).values()];
   return {g,qs,comparisons:qs.map(r=>({row:r,...comparison(r.e.query)})).filter(x=>x.criterion)};
 });
 for(const side of profiles){
   if(!side.qs.length||side.comparisons.length||!side.qs.some(r=>need.test(r.e.query)))continue;
   const candidates=[];
   for(const main of profiles)for(const {row,criterion} of main.comparisons){
     const words=keyWords(criterion).filter(w=>w.length>2);
     if(!words.length)continue;
     const relevant=side.qs.filter(r=>words.every(w=>r.primary.has(w))&&Math.abs(r.e.time-row.e.time)<=15*60000);
     if(!relevant.length)continue;
     const supporting=main.qs.filter(r=>r!==row&&words.every(w=>r.primary.has(w)));
     if(!supporting.length)continue;
     const close=relevant.some(r=>[row,...supporting].some(t=>r.e.sameTabParentId===t.e.id||t.e.sameTabParentId===r.e.id));
     const related=relevant.some(r=>main.qs.some(t=>t!==row&&evidence(r,t).semantic>=.32));
     const inSequence=relevant.some(r=>r.e.time>=main.qs[0].e.time&&r.e.time<=Math.max(...main.qs.map(t=>t.e.time)));
     if(close||inSequence&&relevant.length>=2&&related)candidates.push({main,criterion});
   }
   if(candidates.length!==1)continue;
   const {main,criterion}=candidates[0];
   main.g.rows.push(...side.g.rows);
   main.g.bridge=criterion;
   side.g.rows=[];
 }
}
