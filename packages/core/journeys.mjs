// Work from the same safe metadata the preview already has. A comparison
// names two options. A later visit about one of them can suggest a return
// point, but only a user action can record a decision.
const names=new Map(Object.entries({
  opencv:'OpenCV',sklearn:'scikit-learn',matplotlib:'Matplotlib',pytorch:'PyTorch',
  tensorflow:'TensorFlow',keras:'Keras',jax:'JAX',torchvision:'Torchvision',
  numpy:'NumPy',pandas:'pandas',polars:'Polars',duckdb:'DuckDB',pyarrow:'PyArrow',
  react:'React',vue:'Vue',svelte:'Svelte',angular:'Angular',solidjs:'SolidJS',
  fastapi:'FastAPI',django:'Django',flask:'Flask',express:'Express',nodejs:'Node.js'
}));
const families=[
  {id:'vision',title:'Computer vision',subject:/\b(computer vision|image processing|opencv|object detection|image classification)\b/,
   related:['opencv','sklearn','matplotlib','torchvision'],options:['pytorch','tensorflow','keras','jax']},
  {id:'data',title:'Data analysis',subject:/\b(data ?frames?|data analysis|tabular data)\b/,
   related:['numpy','pyarrow'],options:['pandas','polars','duckdb','pyarrow']},
  {id:'frontend',title:'Frontend frameworks',subject:/\b(front ?end|ui frameworks?|javascript frameworks?)\b/,
   related:[],options:['react','vue','svelte','angular','solidjs']},
  {id:'backend',title:'Web frameworks',subject:/\b(web frameworks?|rest apis?|backend frameworks?)\b/,
   related:[],options:['fastapi','django','flask','express','nodejs']}
];
const cnn=/\b(cnns?|convolutional (?:neural )?networks?)\b/;
const ignored=/^(?:the|for|in|and|or|to|what|different|best|web|between|with|comparison|difference|versus|vs|how|which|why|this|that|www|guide|html|docs?|api|test|com|org|net|app|index|new|latest|tools?|about|using|from|getting|started|more|setup|tutorial)$/;
const setup=/\b(install(?:ing|ation)?|quick ?start|getting started|get started|setup|first steps|start locally)\b/;
const documentation=/\b(docs?|documentation|manual|tutorials?|reference|api|examples?|learn|guide)\b/;
const unique=items=>[...new Set(items)];
const label=key=>key.split(' ').map(w=>names.get(w)??(w.length===2?w.toUpperCase():w.charAt(0).toUpperCase()+w.slice(1))).join(' ');
const clean=text=>text.toLowerCase().replace(/\bscikit[ -]+learn\b/g,'sklearn').replace(/[^a-z0-9]+/g,' ').trim();
const join=words=>new Intl.ListFormat('en').format(words);
const around=90*60*1000;

// Read comparison names from a single path segment. Treat an option as one
// phrase, so a word shared with an unrelated page cannot pull that page in.
function pairFrom(text){
  const pair=text.match(/\b(?:differences? between|comparing|compare) (.+?) (?:and|with|to) (.+)$/) ??
    text.match(/^(.+?) (?:vs|versus) (.+)$/);
  if(!pair)return null;
  const sides=pair.slice(1).map((s,i)=>{
    const parts=s.split(' ');
    if(!i)parts.reverse();
    const words=[];
    for(const w of parts){
      if(ignored.test(w)||/^(?:review|features|pricing|explained|differences|alternatives|better|breakdown|pros|comparison|which|should|why|choose|best|choosing|updated|ultimate|complete|20\d\d)$/.test(w))break;
      if(!/^[a-z0-9]{1,26}$/.test(w))return '';
      words.push(w);
    }
    if(words.length>4||!words.some(w=>/^[a-z]\w+$/.test(w)))return '';
    return (i?words:words.reverse()).join(' ');
  });
  return sides[0]&&sides[1]&&sides[0]!==sides[1]?sides:null;
}

function describe(r){
  const text=clean(r.words);
  const tokens=new Set(text.split(' '));
  const path=r.segments.map(clean);
  const pair=path.map(pairFrom).find(Boolean);
  const product=r.host.replace(/^(?:www|docs?|developer|learn)\./,'').split('.')[0];
  const phrases=[path.join(' '),clean(product+' '+path.join(' ')),clean(r.host)];
  const role=pair?'compare':setup.test(path.join(' '))?'setup':
    documentation.test(path.join(' '))||/^(?:docs?|developer|learn)\./.test(r.host)?'docs':'explore';
  return {...r,text,tokens,pair,role,phrases};
}
function mentions(r,key){
  if(r.pair?.includes(key))return true;
  if(!key.includes(' '))return r.tokens.has(key);
  return r.phrases.some(text=>(' '+text+' ').includes(' '+key+' '))||r.tokens.has(key.replaceAll(' ',''));
}
function matches(r,pair){return pair.filter(key=>mentions(r,key));}
function related(row,family){
  return family.subject.test(row.text)||family.related.some(t=>row.tokens.has(t))||
    (family.id==='vision'&&cnn.test(row.text)&&row.host!=='cnn.com'&&!row.host.endsWith('.cnn.com'));
}
function sources(rows){return rows.map(r=>r.id).reverse();}
function phase(id,title,detail,rows){
  return {id,title,detail,sourceIds:sources(rows)};
}
function build(id,members,pair,family,titles,notes){
  const comparisons=members.filter(r=>r.pair&&pair.length===2&&r.pair.every(k=>pair.includes(k)));
  const first=comparisons[0]?.time;
  const both=pair.map(label);
  const subject=family&&members.some(r=>family.subject.test(r.text));
  const python=members.some(r=>r.tokens.has('python'));
  const vision=subject&&family.id==='vision';
  const title=subject?(python?'Python ':'')+(python?family.title.toLowerCase():family.title):
    both.length===1?both[0]+' setup':both.join(' vs ')||'Saved research';
  const before=[],refine=[],after=[],extra=[];
  const focusRows=[];
  for(const r of members){
    if(comparisons.includes(r))continue;
    const found=matches(r,pair);
    if(!found.length&&!(family&&related(r,family))){extra.push(r);continue;}
    if(vision&&cnn.test(r.text)&&(first==null||r.time<=first)){refine.push(r);continue;}
    const implementation=r.role==='docs'||r.role==='setup';
    if(found.length===1&&(first==null?implementation:r.time>first)){
      after.push(r);
      if(implementation)focusRows.push(r);
    }else if(first!=null&&r.time>first)extra.push(r);
    else before.push(r);
  }
  const options=comparisons.length?pair.map(key=>({id:key,title:label(key),sourceIds:sources(members.filter(r=>mentions(r,key)))})):[];
  const tools=unique(before.flatMap(r=>[...r.tokens].filter(k=>names.has(k)))).map(label);
  const stages=[];
  if(before.length)stages.push(phase('explore',vision?'Explored vision libraries':'Explored the options',
    tools.length?join(tools):title,before));
  if(refine.length)stages.push(phase('refine','Looked into CNNs','Convolutional neural networks',refine));
  if(comparisons.length)stages.push(phase('compare','Compared '+both.join(' and '),
    'Side-by-side comparisons',comparisons));
  if(after.length){
    const targets=unique(after.flatMap(r=>matches(r,pair))).map(label);
    const roles=unique(after.map(r=>r.role==='setup'?'setup':r.role==='docs'?'documentation':'other pages'));
    stages.push(phase('follow',(stages.length?'Continued with ':'Opened ')+join(targets),join(roles).replace(/^./,s=>s.toUpperCase()),after));
  }
  if(extra.length)stages.push(phase('other','Other sources','Related visits',extra));

  // Repeats do not vote. Looking at both sets of docs keeps the question open.
  const lastCompare=comparisons.at(-1);
  const recent=lastCompare?focusRows.filter(r=>r.time>lastCompare.time):focusRows;
  const candidates=unique(recent.flatMap(r=>matches(r,pair)));
  const latest=members.at(-1);
  // A revisit is weaker than an explicit choice or rejection. Apply the most
  // recent verdict per option, leaving shared comparison pages neutral.
  const verdicts=new Map();
  for(const row of members){
    const n=notes[row.id];
    if(!['Rejected','Chosen'].includes(n?.role))continue;
    const keys=matches(row,pair);
    if(keys.length!==1)continue;
    const updated=n.updated??row.time;
    if((verdicts.get(keys[0])?.updated??-Infinity)<=updated)verdicts.set(keys[0],{row,updated,role:n.role});
  }
  const rejected=key=>verdicts.get(key)?.role==='Rejected';
  const eligible=members.filter(r=>{
    const keys=matches(r,pair);
    return notes[r.id]?.role!=='Rejected'&&(keys.length!==1||!rejected(keys[0]));
  });
  const inferred=candidates.length===1&&!rejected(candidates[0])&&matches(latest,pair).length===1&&mentions(latest,candidates[0])&&
    (lastCompare||recent.some(r=>r.role==='setup'))?candidates[0]:null;
  const decision=[...verdicts.values()].filter(v=>v.role==='Chosen').sort((a,b)=>b.updated-a.updated)[0]?.row;
  const focus=decision?matches(decision,pair)[0]:inferred;
  const alternatives=options.flatMap(o=>{
    const individual=eligible.filter(r=>!r.pair&&mentions(r,o.id)&&matches(r,pair).length===1);
    if(!individual.length)return [];
    const best=individual.findLast(r=>r.role==='docs'||r.role==='setup')??individual.at(-1);
    return [{id:best.id,title:o.title}];
  });
  const unresolved=!focus&&alternatives.length===2;
  const resume=focus?eligible.filter(r=>!r.pair&&mentions(r,focus)&&matches(r,pair).length===1&&
    (r.role==='docs'||r.role==='setup'||r===decision)):unresolved?eligible.filter(r=>alternatives.some(a=>a.id===r.id)):eligible.slice(-1);
  const summary=[];
  if(before.length)summary.push(tools.length?'You explored '+join(tools):'You explored '+title);
  if(refine.length)summary.push('looked into CNNs');
  if(comparisons.length)summary.push('compared '+both.join(' and '));
  const lead=summary.length?join(summary).replace(/^(compared|looked)/,'You $1')+'.':'';
  const end=decision?'You chose '+label(focus)+'.':inferred?(lead?'You then opened ':'You opened ')+label(focus)+' '+
    join(unique(recent.map(r=>r.role==='setup'?'setup instructions':'documentation')))+'.':
    unresolved?'You visited pages for both options.':'';
  return {id,title:titles[id]||title,kind:'journey',sourceIds:sources(members),options,sections:stages,
    lastSeen:latest.time,days:unique(members.map(r=>r.day).filter(Boolean)),
    reason:comparisons.length?'A comparison names the alternatives. Nearby addresses mention those tools or their subject. The steps follow visit times.':'These addresses refer to the same subject and tools during one stretch of browsing.',
    journey:{summary:[lead,end].filter(Boolean).join(' '),focus:focus?label(focus):null,
      confirmed:!!decision,alternatives:unresolved?alternatives:[],resumeIds:sources(resume),setupIds:sources(resume.filter(r=>r.role==='setup'))}};
}

// URL comparisons work even for products outside the vocabulary. Require
// corroboration from another specific resource, not just a repeated article.
export function inferJourneys(rows,assignments,titles,notes){
  const available=rows.filter(r=>r.key&&r.words&&!Object.hasOwn(assignments,r.id)).reverse().map(describe);
  const used=new Set(),projects=[];
  const explicit=new Map();
  for(const r of rows){
    for(const id of [assignments[r.id]].flat()){
      if(typeof id!=='string'||!id.startsWith('journey-'))continue;
      if(!explicit.has(id))explicit.set(id,[]);
      explicit.get(id).push(describe(r));
    }
  }
  const all=[...available,...[...explicit.values()].flat()].sort((a,b)=>a.time-b.time);
  const add=(id,group,pair,family)=>{
    const members=unique([...group,...(explicit.get(id)??[])]).sort((a,b)=>a.time-b.time);
    if(!members.length||(!explicit.has(id)&&new Set(members.map(r=>r.key)).size<2))return;
    for(const r of members)used.add(r.id);
    explicit.delete(id);
    projects.push(build(id,members,pair,family,titles,notes));
  };
  const seeds=new Map();
  for(const r of all){
    if(!r.pair)continue;
    const id='journey-'+[...r.pair].sort().map(x=>x.replaceAll(' ','_')).join('-');
    if(Object.hasOwn(assignments,r.id)&&!explicit.get(id)?.includes(r))continue;
    if(!seeds.has(id))seeds.set(id,[]);
    seeds.get(id).push(r);
  }
  // Assign a shared tool page to the closest comparison, never to two by default.
  const owner=new Map();
  for(const r of available){
    let distance=around+1;
    for(const [id,seedsForPair] of seeds){
      const pair=seedsForPair[0].pair;
      if(!matches(r,pair).length||r.pair&&!r.pair.every(k=>pair.includes(k)))continue;
      for(const seed of seedsForPair){
        const gap=Math.abs(seed.time-r.time);
        if(gap<distance){owner.set(r.id,id);distance=gap;}
      }
    }
  }
  // A later return to an exact resource can resume the same investigation.
  // If multiple comparisons share that resource, leave the return ambiguous.
  const seen=new Map();
  for(const r of available){
    if(!owner.has(r.id))continue;
    if(!seen.has(r.key))seen.set(r.key,new Set());
    seen.get(r.key).add(owner.get(r.id));
  }
  for(const r of available){
    const ids=seen.get(r.key);
    if(!owner.has(r.id)&&ids?.size===1)owner.set(r.id,[...ids][0]);
  }
  for(const [id,anchors] of seeds){
    const pair=anchors[0].pair;
    const family=families.find(f=>pair.every(k=>f.options.includes(k)));
    const group=available.filter(r=>owner.get(r.id)===id);
    if(!explicit.has(id)&&!group.some(r=>!r.pair&&matches(r,pair).length===1))continue;
    const background=family?available.filter(r=>!used.has(r.id)&&!owner.has(r.id)&&!r.pair&&related(r,family)&&
      anchors.some(a=>a.time>=r.time&&a.time-r.time<=around)):[];
    add(id,[...group,...background],pair,family);
  }
  // Without an explicit comparison, an overview plus a related tool can still
  // start a project. Never describe separate visits as a head-to-head test.
  for(const family of families){
    const relatedRows=available.filter(r=>!used.has(r.id)&&!r.pair);
    const id='journey-'+family.id;
    const roots=[...relatedRows,...(explicit.get(id)??[])].filter(r=>family.subject.test(r.text));
    if(!roots.length)continue;
    const group=relatedRows.filter(r=>roots.some(a=>Math.abs(a.time-r.time)<=around)&&
      (related(r,family)||family.options.some(t=>r.tokens.has(t))));
    const tools=family.options.filter(key=>[...group,...(explicit.get(id)??[])].some(r=>r.tokens.has(key)));
    add(id,group,tools,family);
  }
  // A setup guide followed by documentation has value even if the tool is
  // completely new to Thread. Require two paths and two different activities.
  const products=new Map();
  for(const r of all){
    if(used.has(r.id)||!['setup','docs'].includes(r.role))continue;
    const host=r.host.replace(/^(?:(?:www|docs?|developer|learn)\.)+/,'');
    if(!/^[a-z][a-z0-9]{2,30}\.[a-z]+$/.test(host)||/^(github|medium|stackoverflow|google|microsoft|youtube|readthedocs)\./.test(host))continue;
    const key=host.split('.')[0];
    if(ignored.test(key))continue;
    const id='journey-guide-'+host;
    if(Object.hasOwn(assignments,r.id)&&!explicit.get(id)?.includes(r))continue;
    if(!products.has(id))products.set(id,{key,group:[]});
    products.get(id).group.push(r);
  }
  for(const [id,{key,group}] of products){
    const starts=group.filter(r=>r.role==='setup');
    const linked=group.filter(r=>starts.some(a=>Math.abs(r.time-a.time)<=around));
    if(linked.some(r=>r.role==='docs'))add(id,linked,[key],null);
  }
  // Keep manual assignments reachable even if their comparison has expired.
  for(const [id] of explicit)add(id,[],[],null);
  return projects;
}

// Improve generic slug labels without replacing exact resource identity.
export function readableAddress(e){
  const address=e?.reopenUrl||e?.url;
  if(!address||e.exactKind)return '';
  const u=new URL(address),host=u.hostname.replace(/^www\./,'');
  const path=clean(u.pathname);
  const key=clean(host).split(' ').find(k=>names.has(k));
  const pair=u.pathname.split('/').map(part=>pairFrom(clean(part))).find(Boolean);
  if(pair)return pair.map(label).join(' vs ');
  if(key){
    const name=label(key);
    if(setup.test(path))return name+(/\blocally\b/.test(path)?' · Get started locally':' · Getting started');
    if(/\breleases?\b/.test(path))return name+' releases';
    if(!path||/^(?:index )?(?:html?)?$/.test(path))return host.startsWith('docs.')?name+' documentation':name;
    if(/^(?:docs? )?(?:stable |latest )?(?:index )?(?:html?)?$/.test(path))return name+' documentation';
  }
  if(/^\d+$/.test(e.title??''))return host+' · '+(/discussion/.test(path)?'Discussion ':'')+e.title;
  return '';
}
