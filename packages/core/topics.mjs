// Rules describe address vocabulary only. Roles, preferences and facts are user input.
const notebooks = /\b(laptops?|notebooks?|macbook|thinkpad|ideapad|xps|inspiron|vivobook|zenbook|chromebook|surface laptop|elitebook|latitude \d{4}|845g\d+)\b/i;
const database = /\b(supabase|postgresql hosting|firebase|database pricing|database hosting|neon postgres|neon database|hosting providers?|neon (?:com|tech) docs|fly io (?:docs )?(?:volumes|about pricing|pricing|postgres)|persistent volumes?)\b/i;
const staticSites = /\b(adapter static|static (?:site|hosting|export)|github pages|cloudflare com pages|pages dev|svelte ?kit (?:deploy|adapter)|deploy a svelte kit site|netlify deploy)\b/i;
const keyboard = /\b(keyboards?|keycaps?|keychron|nuphy|lofree|mechanical switches|air75|silent switches)\b/i;
const sqlite = /\b(sqlite3?|pysqlite)\b/i;
const bootstrap = /\b(stationary ?bootstrap|block bootstrap|timeseries bootstraps?|time series bootstrap|optimal block length|stats bootstrap|paired bootstrap|bootstrap confidence intervals?|comparing predictive accuracy|diebold mariano)\b/i;
export const rules=[
  {id:'device-choice',title:'Laptop comparison',kind:'comparison',anchor:notebooks,
    constraint:/\b(isaac ?lab|isaac ?sim|cuda|vram|gpu training|remote gpu|nvidia gpu|gpu requirements|gazebo(?:sim)?|ros installation)\b/i,
    options:[
      ['apple-macbook','Apple MacBook',/\bmacbook\b/i],
      ['dell-laptop','Dell laptop',/\b(dell|xps|inspiron)\b/i],
      ['lenovo-laptop','Lenovo laptop',/\b(lenovo|thinkpad|ideapad)\b/i],
      ['asus-laptop','ASUS laptop',/\b(asus|vivobook|zenbook)\b/i],
      ['surface-laptop','Microsoft Surface Laptop',/\bsurface laptop\b/i],
      ['hp-laptop','HP laptop',/\b(elitebook|845g\d+)\b/i]
    ]},
  {id:'keyboard-choice',title:'Keyboard comparison',kind:'comparison',anchor:keyboard,
    options:[['air','NuPhy Air',/\bair\d+/i],['flow','Lofree Flow',/\bflow\b/i],['keychron','Keychron',/\bkeychron\b/i]],
    groups:[['switches','Switches and sound',/\b(switch(?:es)?|sound|noise|quiet|silent)\b/i],
      ['reviews','Independent reviews',/\b(reviews?|rtings)\b/i],['products','Models and configurations',/.*/]]},
  {id:'paper-reproduction',title:'Robotics paper reproduction',kind:'research',anchor:/\b(arxiv|openreview|paper|reproduc(?:e|tion|ibility)|benchmark dataset)\b/i,context:/\b(robot(?:ics|ic)?|manipulation|locomotion|simulator|policy|isaac|reinforcement learning)\b/i},
  {id:'technical-debugging',title:'Debugging and fixes',kind:'debugging',anchor:/\b(traceback|segfault|segmentation fault|importerror|exception|error|crash|regression|debug(?:ging)?|bug report|failed to|incompatible)\b/i,exclude:sqlite},
  {id:'hosting-choice',title:'Hosting and database comparison',kind:'comparison',anchor:database,
    constraint:/\b(storage limits?|free tier|bandwidth|rate limits?|backups?)\b/i,
    options:[['supabase','Supabase',/\bsupabase\b/i],['firebase','Firebase',/\bfirebase\b/i],['neon','Neon',/\bneon\b/i],['fly','Fly.io',/\bfly io\b/i]],
    groups:[['connections','Connections and pooling',/\b(pooling|connection|connect)\b/i],['prices-configurations','Pricing and plans',/\b(pricing|plans?|limits?|free tier)\b/i],['storage','Storage and integrations',/.*/]]},
  {id:'static-publishing',title:'Static site deployment',kind:'research',anchor:staticSites,
    groups:[['build','Build and static output',/\b(adapter static|prerender|static export)\b/i],
      ['github','GitHub Pages',/\bgithub pages\b/i],['cloudflare','Cloudflare Pages',/\bcloudflare\b/i],['hosting','Deployment guides',/.*/]]},
  {id:'sqlite',title:'SQLite transactions and locking',kind:'debugging',anchor:sqlite,exclude:/\bwikipedia\b/i,
    groups:[['forum','Forum discussions',/\b(forum|stackoverflow)\b/i],
      ['write','WAL, isolation and transactions',/\b(wal|isolation|transaction|locking\w*)\b/i],
      ['api','Connections and busy handlers',/\b(busy|python|connect|sqlite3)\b/i],['reference','SQLite references',/.*/]]},
  {id:'resampling',title:'Bootstrap methods for time series',kind:'research',anchor:bootstrap,
    groups:[['tests','Predictive accuracy tests',/\b(predictive accuracy|diebold mariano)\b/i],
      ['baseline','Ordinary and paired bootstrap',/\b(scipy|paired bootstrap)\b/i],
      ['blocks','Block length',/\bblock length\b/i],['methods','Time series methods and APIs',/.*/]]}
];

// Prefer the most specific available product family for each visit.
const models=[
  [/\bthinkpad (t\d{2}s?|[a-z]\d{2,3})(?: gen ?(\d+))?(?: (amd|intel))?\b/i,([,name,gen,chip])=>'ThinkPad '+name.toUpperCase().replace(/S$/,'s')+(gen?' Gen '+gen:'')+(chip?' '+chip.toUpperCase():'')],
  [/\b(?:elitebook )?(\d{3}) ?g(\d{1,2})\b/i,([,n,g])=>'EliteBook '+n+' G'+g],
  [/\blatitude (\d{4})\b/i,([,n])=>'Dell Latitude '+n],
  [/\bair(\d+) v(\d+)\b/i,([,n,v])=>'NuPhy Air'+n+' V'+v],
  [/\bflow lite ?(\d+)\b/i,([,n])=>'Lofree Flow Lite'+n],
  [/\bkeychron (k\d+)( max| pro)?\b/i,([,n,s])=>'Keychron '+n.toUpperCase()+(s?' '+s.trim().replace(/^./,c=>c.toUpperCase()):'')],
];
export function alternatives(rule,rows) {
  const groups=new Map();
  for(const r of rows){
    const model=['device-choice','keyboard-choice'].includes(rule.id)&&models.find(([pattern])=>pattern.test(r.words));
    const specific=model&&model[1](model[0].exec(r.words));
    const options=specific?[[specific.toLowerCase().replaceAll(' ','-'),specific]]:rule.options.filter(([, ,pattern])=>pattern.test(r.words));
    for(const [id,title] of options){
      if(!groups.has(id))groups.set(id,{id,title,sourceIds:[]});
      groups.get(id).sourceIds.push(r.id);
    }
  }
  const order=id=>rule.options.findIndex(o=>o[0]===id);
  return [...groups.values()].sort((a,b)=>order(a.id)-order(b.id)||a.title.localeCompare(b.title,'en'));
}

// Outside known families, require a recurring descriptive phrase on distinct
// resources. Never infer a new project from a host, recency or repeated clicks.
const weak=new Set('and the for with from this your have what how why you best guide guides about site home page pages docs documentation learn news blog article articles reviews review products product price pricing shop help support index example examples getting started reference manual overview introduction html http https com org test www latest release releases archive search results compare online free more first read download downloads category categories posts post public forums forum issues discussion discussions tutorials tutorial updated windows english edition'.split(' '));
// Calendar labels are common across unrelated articles. They may still
// contribute to a more specific phrase, such as "winter hiking".
const calendar=new Set(('spring summer autumn fall winter january february march april may june july august september october november december '+
  'monday tuesday wednesday thursday friday saturday sunday weekend weekly monthly daily yearly annual').split(' '));
export function phraseCandidates(rows) {
  const phrases=new Map();
  for(const row of rows){
    if(!row.key)continue;
    if(/wikipedia/i.test(row.host)||/wikipedia/i.test(row.phrase))continue;
    const terms=row.phrase.toLowerCase().match(/\p{L}[\p{L}\d]+/gu)??[];
    for(let i=1;i<terms.length;i++){
      const a=terms[i-1],b=terms[i];
      if(a===b||weak.has(a)||weak.has(b)||a.length<3||b.length<3||a.length+b.length<9)continue;
      const key=a+' '+b;
      if(!phrases.has(key))phrases.set(key,new Set());
      phrases.get(key).add(row);
    }
  }
  const used=new Set(), out=[];
  for(const [phrase,set] of [...phrases].sort((a,b)=>b[1].size-a[1].size||a[0].localeCompare(b[0],'en'))){
    const members=[...set].filter(r=>!used.has(r.id));
    const sources=new Set(members.map(r=>r.key));
    const hostSet=new Set(members.map(r=>r.host));
    const parentSet=new Set(members.map(r=>r.id));
    const hasParent=members.some(r=>parentSet.has(r.parent));
    if(sources.size<2 || (sources.size<3&&hostSet.size<2&&!hasParent))continue;
    members.forEach(r=>used.add(r.id));
    out.push({id:'topic-'+phrase.replace(' ','-'),title:phrase[0].toUpperCase()+phrase.slice(1),members});
  }
  // For an unfamiliar subject, look for independent paths that put the same
  // term in different contexts. One site, a shared prefix or a burst of
  // clicks is insufficient. Use only still-unassigned, reopenable sources.
  const subjects=new Map();
  for(const row of rows){
    if(used.has(row.id)||!row.key)continue;
    if(/wikipedia/i.test(row.host)||/wikipedia/i.test(row.phrase))continue;
    const words=(row.segments.at(-1)??'').toLowerCase().match(/[a-z]+/g)??[];
    for(const [i,word] of words.entries()){
      if(calendar.has(word))continue;
      if(word.length<4||word.length>22||weak.has(word)||/^(?:from|into|that|this|your|have|what|where|when|which|about|must|make|just|part|need|does|will|with|things|everything|tips|ways|using|used|list|resources|complete|explained|today|basic|basics|beginners|beginner|advanced|popular|essential|official|setup|comparison|install|installation|started|quickstart|examples|step|steps|better|most|time|before|after|great|different|works)$/.test(word))continue;
      if(!subjects.has(word))subjects.set(word,new Map());
      subjects.get(word).set(row,{first:i===0,other:words.filter(w=>w!==word).join(' ')});
    }
  }
  for(const [word,set] of [...subjects].sort((a,b)=>b[1].size-a[1].size||b[0].length-a[0].length||a[0].localeCompare(b[0],'en'))){
    const members=[...set.keys()].filter(r=>!used.has(r.id));
    if(members.length<3||new Set(members.map(r=>r.key)).size<3||
       new Set(members.map(r=>r.host.replace(/^www\./,''))).size<2||
       new Set(members.map(r=>set.get(r).first)).size<2||
       new Set(members.map(r=>set.get(r).other)).size<3)continue;
    members.forEach(r=>used.add(r.id));
    out.push({id:'topic-'+word,title:word[0].toUpperCase()+word.slice(1),members});
  }
  return out;
}
