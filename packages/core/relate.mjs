// Decide whether two searches, with the pages each one led to, belong to one
// goal. Shared words only count when they are specific. A word with several
// everyday meanings needs support from the words around it.
import {similarity} from './embeddings.mjs';
const minutes=60000;
const stop=new Set(('the and or for from how what who whom whose when where with have has had this that these those are was were why which your you into using use uses used best top most guide simple introduction learn start getting better good new page pages do does did done is it its in on of off a an to i my me need needs get gets way ways tips vs versus between compare compared comparison difference differences explained complete beginner beginners first time times can could should would will not no if be by at as so than then there their they we our us about after before during over under more much many long too very really still just only all any some every each other another one two three per via also actually wikipedia encyclopedia official website home site online free download').split(' '));
// These describe the form of an answer, not its subject.
const form=new Set(('recipe recipes itinerary itineraries review reviews plan plans checklist tutorial tutorials example examples salary price prices cost costs cause caused causes causing history timeline meaning definition symptom symptoms treatment day days week weeks month months year years hour hours minute minutes step steps idea ideas list lists type types kind kinds thing things fact facts photo photos video videos news blog article articles question questions answer answers reddit forum work works working worth make makes making made easy easiest quick fast faster cheap cheapest affordable budget price beginner advanced trip trips travel visit people update updated edition pro pros con cons part parts help helps fix fixes problem problems issue issues change changes size sizes number rate rates difference').split(' '));
// Everyday words, brands and places whose separate senses share a spelling.
const senses=new Set(('bridge bridges leaves python java apple amazon jaguar mustang crane mouse mercury turkey jordan georgia phoenix saturn mars pluto venus ruby rust swift shell go dart scala julia pearl oracle windows office word excel access target shell gap subway dove tide puma fox beetle ram falcon cougar bronco pinto impala viper cobra cricket bat seal bass pike perch sole bank spring fall date dates palm bow lead wind tear match pitch chip chips cookie cookies cloud stream streams branch root roots leaf tree trees bug bugs virus shark tiger panther leopard lion eagle raven hawk kiwi blackberry orange peach plum olive sage mint basil ginger pepper react angular ember flask django spark kafka storm hive pig puppet chef salt vault consul nomad atom brackets eclipse polar bear bears bulls ray rays drill drills press iron steel gold silver copper lime cement mole scale scales model models engine drive table tables chair board boards deck case cases key keys lock note notes plate plates pool mount range battery charge current field fields plant plants yard bar bars club court ring rings band bands bolt nail nails file files block blocks frame frames lens glass cup race draft check bill bond bonds stock stocks share interest trust will power madrid cambridge paris china delta corona dove galaxy genesis echo alexa siri prime nest ford lincoln washington victoria charlotte sydney austin dallas houston columbia orion apollo hermes ajax trojan swiss cheese').split(' '));
export const stem=w=>/^(?:news|gas|bus|lens|yes|series|species|diabetes)$/.test(w)?w:
  w.length>4?w.replace(/ies$/,'y').replace(/(?<=[^s])(?:ing|ed|es|s)$/,'').replace(/([^aeiouls])\1$/,'$1'):w.replace(/(?<=\w{3})s$/,'');
const formStems=new Set([...form].map(stem)),senseStems=new Set([...senses].map(stem));
export const isAmbiguous=w=>senseStems.has(w);
const tokens=text=>(String(text).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[])
  .filter(w=>!stop.has(w)&&!/^\d+(?:gb|tb|mb|kg|lbs?|mm|cm|km|hz|mah|w|kw|mp|k|st|nd|rd|th|s)?$/.test(w));
const memo=new WeakMap(),rarities=new WeakMap();
function wordVector(encode,word){
 if(!memo.has(encode))memo.set(encode,new Map());
 const cache=memo.get(encode);
 if(!cache.has(word))cache.set(word,encode(word));
 return cache.get(word);
}
// The query leads. Results supply vocabulary the person had not typed yet.
// Details are descriptions and headings. They can confirm that a page covered
// the next question, but never outweigh what the person typed.
export function threadText(query,pages=[],details=[]){
 const source=typeof query==='string'?query:query==null?'':String(query);
 const pageList=Array.isArray(pages)?pages:[pages];
 const detailList=Array.isArray(details)?details:[details];
 const lines=[source,...new Set(pageList.filter(line=>typeof line==='string'))].slice(0,7);
 const words=new Map();
 for(const line of lines)for(const w of tokens(line))if(!words.has(stem(w)))words.set(stem(w),w);
 const typed=tokens(source).map(stem);
 const raw=(source.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]);
 return {lines,words,typed,raw,query:new Set(typed),details:new Set(detailList.flatMap(tokens).map(stem))};
}
function alignment(encode,a,b){
 if(!a.length||!b.length)return 0;
 const side=(xs,ys)=>{
   const top=xs.map(x=>Math.max(...ys.map(y=>similarity(wordVector(encode,x),wordVector(encode,y))))).sort((p,q)=>q-p).slice(0,2);
   return top.reduce((s,x)=>s+x,0)/top.length;
 };
 return (side(a,b)+side(b,a))/2;
}
// "Spanish civil war" and "American civil war" name two members of one family.
// Different words directly in front of the same phrase point to two subjects.
function siblings(a,b,both,encode){
 if(!both.length)return false;
 const lead=t=>{
   const i=t.raw.findIndex(w=>both.includes(stem(w))),before=t.raw[i-1];
   // "laptop for robotics" states a purpose. Only a direct modifier counts.
   return i>0&&(before==='free'||!stop.has(before))&&!formStems.has(stem(before))?stem(before):null;
 };
 const x=lead(a),y=lead(b);
 if(!x||!y||x===y||a.query.has(y)||b.query.has(x))return false;
 const spell=(t,w)=>t.words.get(w)??w;
 return !encode||similarity(wordVector(encode,spell(a,x)),wordVector(encode,spell(b,y)))>=.2;
}
const RARE=94;
export function compareThreads(a,b,encode){
 const shared=[...a.words.keys()].filter(w=>b.words.has(w)&&!formStems.has(w));
 const measure=w=>{
   if(!rarities.has(encode))rarities.set(encode,new Map());
   const cache=rarities.get(encode);
   if(!cache.has(w))cache.set(w,encode.rarity(w));
   return cache.get(w);
 };
 const rarity=w=>senseStems.has(w)?0:encode?Math.min(measure(a.words.get(w)),measure(b.words.get(w))):RARE;
 // "out" or "way" in both says nothing about the subject.
 const typed=shared.filter(w=>(a.query.has(w)||b.query.has(w))&&(!encode||senseStems.has(w)||measure(a.words.get(w))>=50));
 const both=typed.filter(w=>a.query.has(w)&&b.query.has(w));
 const rare=typed.filter(w=>rarity(w)>=RARE);
 const rest=(x,y)=>[...x.words].filter(([s])=>!y.words.has(s)&&!formStems.has(s)).map(([,w])=>w);
 const left=rest(a,b),right=rest(b,a);
 // Nothing left to compare means one thread adds only detail to the other.
 const bare=!left.length||!right.length;
 const context=encode&&!bare?similarity(encode(left.join(' ')),encode(right.join(' '))):0;
 return {shared,typed,both,rare,rareBoth:rare.filter(w=>both.includes(w)),context,bare,siblings:siblings(a,b,both,encode),
   get align(){return encode?alignment(encode,left.slice(0,24),right.slice(0,24)):0;}};
}
// Returns 0 when there is not enough evidence, otherwise a ranking weight.
// sameTab means the later search was typed in the tab of the earlier thread.
// next means nothing else was searched in between. People usually stay on one
// goal from one search to the next, so less proof is needed there.
export function relatedThreads(a,b,gap,encode,{sameTab=false,next=false}={}){
 const near=gap<=30*minutes;
 // Older searches need a shared typed word. Skip the costly comparison early.
 if(!near&&![...b.query].some(w=>a.query.has(w)&&!formStems.has(w)&&!senseStems.has(w)))return 0;
 const r=compareThreads(a,b,encode);
 const {typed,both,rare,rareBoth,context,bare}=r;
 // "swiss cheese" next to "swiss cheese plant ..." can be another subject.
 const smaller=a.query.size<=b.query.size?a:b,larger=smaller===a?b:a;
 if(larger.query.size>smaller.query.size&&[...smaller.query].every(w=>larger.query.has(w)&&senseStems.has(w))&&context<.3)return 0;
 // Adding detail to the same words narrows one question.
 const narrower=smaller.query.size>=2&&[...smaller.query].every(w=>larger.query.has(w));
 // An earlier page already described what the next search asks about.
 const named=[...b.query].filter(w=>!formStems.has(w)&&!senseStems.has(w));
 const covered=named.filter(w=>a.details.has(w)&&(!encode||encode.rarity(b.words.get(w))>=RARE));
 const introduced=near&&(covered.length>=2||covered.length&&covered.length===named.length);
 const weight=(narrower?.4:0)+(introduced?.3:0)+typed.length*.08+rare.length*.2+rareBoth.length*.25+Math.max(0,context)+(sameTab?.1:0);
 if(near&&(narrower||introduced))return weight;
 if(!encode)return rareBoth.length&&!r.siblings||rare.length>=2?weight:0;
 const follows=(next||sameTab)&&gap<=15*minutes;
 const ease=(sameTab&&gap<=10*minutes?.05:0)+(follows?.05:0);
 const known=w=>!senseStems.has(w)&&encode.rarity(a.words.get(w)??w)>=72;
 const doubtful=typed.length>0&&!typed.some(w=>!senseStems.has(w));
 const enough=limit=>context>=limit-(doubtful?0:ease)?weight:0;
 // Everything the earlier search named comes back in the later results, or
 // the other way round: "dust bowl" and then "Dust Bowl Migration".
 const returns=(x,y)=>{
   const subject=[...x.query].filter(w=>!formStems.has(w)&&!senseStems.has(w));
   return subject.length>=2&&subject.length===[...x.query].filter(w=>!formStems.has(w)).length&&y.lines.some(line=>{const has=new Set(tokens(line).map(stem));return subject.every(w=>has.has(w));});
 };
 if(near&&context>-.05&&(returns(a,b)||returns(b,a)))return weight;
 // Days later the same subject continues only when it is clearly named again.
 if(!near)return rareBoth.length&&!r.siblings?enough(rareBoth.length>1?.02:.1):0;
 if(r.siblings)return enough(.25);
 if(rareBoth.length)return bare?weight:enough(-.1);
 if(rare.length)return bare?weight:enough(0);
 if(follows&&!r.siblings&&both.some(known))return enough(.03);
 if(follows&&typed.some(known))return enough(.12);
 if(both.length>=2)return enough(.17);
 if(typed.length)return enough(doubtful?.28:.22);
 // With no word in common, require clearly related meaning soon afterwards.
 if(gap>15*minutes)return 0;
 const phrased=similarity(encode(a.lines[0]),encode(b.lines[0]))>=.55;
 if(phrased||context>=(sameTab?.38:.42))return weight;
 // A follow-up can introduce entirely new vocabulary. Require support from
 // multiple titles, not just the similarity of the two search phrases.
 if(follows&&!r.siblings&&context>=.15&&a.lines.length>1&&b.lines.length>1){
   const left=a.lines.slice(0,5).map(encode),right=b.lines.slice(0,5).map(encode);
   const supports=(xs,ys)=>xs.filter(x=>ys.some(y=>similarity(x,y)>=.34)).length;
   if(supports(left,right)>=2&&supports(right,left)>=2&&r.align>=.36)return weight;
 }
 return 0;
}

// Several earlier searches can support a follow-up that none explains alone.
export function supportedByGroup(threads,next,encode){
 if(!encode||threads.length<2)return 0;
 const all={words:new Map(threads.flatMap(t=>[...t.words])),query:new Set(threads.flatMap(t=>[...t.query])),
   typed:[],raw:[],details:new Set()};
 const {rareBoth,context}=compareThreads(all,next,encode);
 return rareBoth.length&&context>=.15?context:0;
}

// Not enough to merge on, but worth asking about. Only for neighbours in time.
export function maybeRelated(a,b,gap,encode){
 if(!encode||gap>20*minutes)return false;
 const r=compareThreads(a,b,encode),doubtful=r.typed.some(isAmbiguous);
 if(r.siblings)return false;
 return doubtful?r.context>=.15:r.context>=.1&&(r.align>=.3||r.typed.length>0);
}
