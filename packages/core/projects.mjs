// Deterministic suggestions from authorized visit metadata, not page facts.
import {rules,alternatives,phraseCandidates} from './topics.mjs';
import {inferJourneys} from './journeys.mjs';
import {inferResearch} from './research.mjs';
import {clusterTopics,mergeFragmentProjects} from './cluster.mjs';
const pricing = /\b(pric(?:e|ing)|costco|retailer|configurations?|sale|discount|deal|sku|best buy|specifications?)\b/i;
const setup = /\b(install(?:ation)?|requirements?|setup|environment|versions?|compatibility|dependencies|simulator)\b/i;
const attempts = /\b(workaround|fix|patch|release notes|solutions?)\b/i;
const dataset = /\b(data sets?|datasets?|benchmarks?)\b/i;
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const unique = values => [...new Set(values)];
const stamp = t => (typeof t === 'number' && Number.isFinite(t)) ? t : Date.parse(t) || 0;
const plainRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
function invalidCorrections() {
  throw Error('Saved corrections are not valid. Check notes, titles, points, branches, assignments, ignore lists and visit-only flags.');
}
// Keep every public caller safe from malformed correction maps. Return fresh
// containers so inference never mutates the caller's saved corrections.
function sanitizeCorrections(corrections) {
  const input = corrections ?? {};
  if (!plainRecord(input)) invalidCorrections();
  const record = (key) => {
    const value = input[key];
    if (value === undefined) return {};
    if (!plainRecord(value)) invalidCorrections();
    return value;
  };
  const stringList = (key) => {
    const value = input[key];
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) invalidCorrections();
    return [...value];
  };
  // Null-prototype records keep a crafted "__proto__" key from changing
  // lookups for ordinary visit IDs during inference.
  const rawAssignments = record('assignments'), assignments = Object.create(null);
  for (const [id, value] of Object.entries(rawAssignments)) {
    if (value === null) assignments[id] = null;
    else if (typeof value === 'string') assignments[id] = value;
    else if (Array.isArray(value) && value.every(item => typeof item === 'string')) assignments[id] = [...value];
    else invalidCorrections();
  }
  const rawTitles = record('titles'), titles = Object.create(null);
  for (const [id, value] of Object.entries(rawTitles)) {
    if (typeof value !== 'string') invalidCorrections();
    titles[id] = value;
  }
  const rawNotes = record('notes'), notes = Object.create(null);
  for (const [id, note] of Object.entries(rawNotes)) {
    if (note === null) { notes[id] = null; continue; }
    if (!plainRecord(note)) invalidCorrections();
    if (note.role !== undefined && typeof note.role !== 'string') invalidCorrections();
    if (note.next !== undefined && typeof note.next !== 'string') invalidCorrections();
    if (note.updated !== undefined && (typeof note.updated !== 'number' || !Number.isFinite(note.updated))) invalidCorrections();
    notes[id] = { ...note };
  }
  const rawPoints = record('points'), points = Object.create(null);
  for (const [id, entries] of Object.entries(rawPoints)) {
    if (!Array.isArray(entries)) invalidCorrections();
    points[id] = entries.map(point => {
      if (!plainRecord(point) || typeof point.kind !== 'string' || typeof point.text !== 'string') invalidCorrections();
      if (point.updated !== undefined && (typeof point.updated !== 'number' || !Number.isFinite(point.updated))) invalidCorrections();
      return { ...point, updated: point.updated ?? 0 };
    });
  }
  const rawBranches = record('branches'), branches = Object.create(null);
  for (const [id, value] of Object.entries(rawBranches)) {
    if (typeof value === 'string') branches[id] = value;
    else if (value !== null) invalidCorrections();
  }
  return {
    assignments, titles, notes, points, branches,
    ignoreIds: stringList('ignoreIds'), dismissedQuestionIds: stringList('dismissedQuestionIds'), visitOnly: stringList('visitOnly'),
  };
}
function normalize(e) {
  let host = '', path = '', key = '';
  try {
    const u = new URL(e.reopenUrl||e.url);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) {
      host = u.hostname;
      path = decodeURIComponent(u.pathname);
      // Query/fragment aren't read or retained. Do not merge query-bearing variants.
      if (!u.search && !u.hash && (path !== '/'||e.reopenUrl===u.href)) key = u.origin + u.pathname;
    }
  } catch {}
  const title = typeof (e.pageTitle||e.title) === 'string' ? String(e.pageTitle||e.title).slice(0,300).replace(/https?:\/\/\S+/gi,' ') : '';
  const topics = Array.isArray(e.topics) ? e.topics.filter(t=>typeof t==='string').slice(0,12).map(t=>t.slice(0,64).replace(/https?:\/\/\S+/gi,' ')) : [];
  const time = stamp(e.time);
  const phrase = [title,...topics,path.replaceAll(/[-_/.]/g,' ')].join(' ');
  if((e.exactKind||e.query) && e.reopenUrl)key=e.reopenUrl;
  const words = [title, ...topics, host.replaceAll(/[.-]/g,' '), path.replaceAll(/[-_/.]/g, ' ')].join(' ').normalize('NFKC').replace(/\s+/g,' ');
  const seen = new Date(time);
  const opaque=e.reopenUrl===null;
  const segments=opaque?[]:path.split('/').filter(Boolean).map(s=>s.replace(/\.(?:html?|aspx?|php|md|pdf)$/i,'').replace(/[-_+.]/g,' '));
  const wikipedia=/wikipedia/i.test(host)||/wikipedia/i.test(phrase);
  return {id:e.id, parent:e.sameTabParentId, link:e.linkParentId, search:opaque&&title==='Google search (query not saved)', words:opaque?'':words, key:opaque?'':key, host, phrase, segments, wikipedia, time, day: time && Number.isFinite(+seen) ? seen.toISOString().slice(0,10) : null};
}
function direct(row, rule) { return !row.wikipedia && !rule.exclude?.test(row.words) && rule.anchor.test(row.words) && (!rule.context || rule.context.test(row.words)); }
function sectionsFor(rule, anchors, context) {
  const section = (id,title,rows) => ({id,title,sourceIds:unique(rows.map(r=>r.id))});
  const options = rule.options ? alternatives(rule,anchors) : [];
  if(rule.groups){
    const remaining=new Set([...anchors,...context]);
    const sections=rule.groups.map(([id,title,re])=>{
      const matches=[...remaining].filter(r=>re.test(r.words));
      matches.forEach(r=>remaining.delete(r));
      return section(id,title,matches);
    }).filter(s=>s.sourceIds.length);
    return {options,sections};
  }
  if (rule.kind === 'comparison') {
    const equipment = rule.id === 'device-choice';
    const buying = anchors.filter(r=>pricing.test(r.words));
    const optionIds = new Set(options.flatMap(o=>o.sourceIds));
    return {options, sections:[
      section('shortlist', 'Options viewed', anchors.filter(r=>optionIds.has(r.id))),
      section('prices-configurations', equipment?'Prices and configurations':'Pricing and plans', buying),
      section('constraints', equipment?'Robotics compatibility':'Service requirements', context),
      section('other', 'Other leads', anchors.filter(r=>!optionIds.has(r.id)&&!pricing.test(r.words))),
    ].filter(s=>s.sourceIds.length)};
  }
  const groups = rule.kind === 'debugging'
    ? [['symptoms','Symptoms and reports',r=>!attempts.test(r.words)],['fixes','Possible fixes and releases',r=>attempts.test(r.words)]]
    : [['paper','Paper and related work',r=>!setup.test(r.words)&&!dataset.test(r.words)],['setup','Environment and setup',r=>setup.test(r.words)],['datasets','Data and benchmarks',r=>dataset.test(r.words)]];
  return {options:[],sections:groups.map(([id,title,predicate])=>section(id,title,[...anchors,...context].filter(predicate))).filter(s=>s.sourceIds.length)};
}
function question(rule, sections, leadIds) {
  const prompts={
    'keyboard-choice':'Which exact configuration meets your typing needs? Check the switches, layout and delivered price.',
    'sqlite':'Where do the transactions overlap? Record timings and error names before changing connection settings.',
    'resampling':'How sensitive is the result to dependence? Inspect the series and compare nearby block lengths.',
    'static-publishing':'Does the production build work at its final base path? Test deep links and assets.',
    'hosting-choice':'Which storage survives a redeploy? Compare backups, connection limits and cost.'
  };
  if(prompts[rule.id])return {id:rule.id+':check',text:prompts[rule.id],sourceIds:leadIds};
  const evidence = (...ids) => unique(ids.flatMap(id=>sections.find(s=>s.id===id)?.sourceIds ?? [])).slice(0,5);
  const attach = (id,text,sourceIds) => sourceIds.length ? {id:rule.id+':'+id,text,sourceIds} : null;
  if (rule.id==='device-choice') {
    const constraints = evidence('constraints');
    if (constraints.length) return attach('workflow','Will you run the robotics workload locally or on a remote GPU? If locally, check the exact configuration against the documented requirements.',constraints);
    return attach('configuration','What exact configuration and total price does each retailer listing show?',evidence('prices-configurations','shortlist','other'));
  }
  if (rule.kind==='research') return attach('environment','Does the paper’s code release support your installed simulator version, and is the evaluation dataset available?',evidence('setup','paper','datasets'));
  if (rule.kind==='debugging') return attach('version','Does a proposed fix apply to your installed version, and can you reproduce the symptom on a minimal example?',evidence('fixes','symptoms'));
  return attach('requirements','Which plan meets your workload’s actual limits and total cost?',evidence('constraints','prices-configurations','shortlist','other').concat(leadIds).slice(0,5));
}

/** Return only source identifiers and evidence-backed suggestions. Never opens URLs. */
export function inferProjects(events = [], corrections = {}, encode) {
  const {assignments: overrides,ignoreIds,titles,dismissedQuestionIds,notes,points,branches,visitOnly: visitOnlyList}=sanitizeCorrections(corrections);
  const assignments={...overrides};
  const blocked=events.filter(e=>e && (e.failed||notes[e.id]?.role==='Blocked')&&!ignoreIds.includes(e.id));
  const ignored = new Set([...ignoreIds,...blocked.map(e=>e.id)]);
  const newest = [...events].filter(e=>e && typeof e.id==='string' && e.id && !ignored.has(e.id)).map(normalize)
    .sort((a,b)=>b.time-a.time||compare(a.id,b.id));
  const allRows = [...new Map(newest.slice().reverse().map(r=>[r.id,r])).values()].reverse();
  // Older basic collections remembered addresses. A single move must
  // never change the membership of another visit to that address.
  const visitOnly=new Set(visitOnlyList);
  const known=new Map(events.filter(Boolean).map(e=>[e.id,e]));
  const byId = new Map(allRows.map(r=>[r.id,r]));
  const remembered=new Map();
  for(const row of allRows){
    if(!row.key||known.get(row.id).rich||visitOnly.has(row.id))continue;
    if(Object.hasOwn(overrides,row.id)&&!remembered.has(row.key))remembered.set(row.key,overrides[row.id]);
  }
  for(const row of allRows){
    if(!known.get(row.id).rich&&remembered.has(row.key)&&!Object.hasOwn(assignments,row.id))assignments[row.id]=remembered.get(row.key);
  }
  const has = (r,id) => Object.hasOwn(assignments,r.id) ? [assignments[r.id]].flat().includes(id) : null;
  const ruleDirect=(r,rule)=>direct(r,rule)&&(!rule.constraint||rule.constraint.test(r.words));
  const baseResearchInput=allRows.map(r=>known.get(r.id)).filter(e=>!/wikipedia/i.test(e?.url||''));
  const baseResearch=inferResearch(baseResearchInput,assignments,titles,notes,encode,{visitOnly,points,branches});
  // Search-anchored research threads keep their multi-search tree. Other rule
  // matches take priority over automatic page-only research groups and lone
  // queries; direct rule queries join the matching rule theme.
  const searchAnchoredResearch=new Set(baseResearch.filter(p=>(p.sourceIds??[]).some(id=>known.get(id)?.query)).flatMap(p=>p.sourceIds??[]));
  const ruleAnchors=new Map(rules.map(rule=>[rule.id,allRows.filter(r=>!known.get(r.id).query&&!searchAnchoredResearch.has(r.id)&&ruleDirect(r,rule)&&has(r,rule.id)!==false)]));
  const activeRuleIds=new Set([...ruleAnchors].filter(([id,matches])=>matches.some(r=>has(r,id)===true)||unique(matches.map(r=>r.key||r.words)).length>=2).map(([id])=>id));
  const ruleAnchored=new Set([...activeRuleIds].flatMap(id=>ruleAnchors.get(id).map(r=>r.id)));
  const ruleQueryIds=new Set();
  for(const rule of rules){
    if(!activeRuleIds.has(rule.id))continue;
    for(const r of allRows)if(known.get(r.id).query&&ruleDirect(r,rule)&&has(r,rule.id)!==false)ruleQueryIds.add(r.id);
  }
  const researchInput=baseResearchInput.filter(e=>!ruleAnchored.has(e.id)&&!ruleQueryIds.has(e.id));
  const research=ruleAnchored.size||ruleQueryIds.size?inferResearch(researchInput,assignments,titles,notes,encode,{visitOnly,points,branches}):baseResearch;
  const semanticIds=new Set(research.flatMap(p=>p.sourceIds));
  // Normal captured visits (rich) are not reserved for search-anchored threads:
  // a person often navigates to known addresses directly, so let topic rules
  // group them into projects too. Search-anchored visits are already taken by
  // `semanticIds`, and manual assignments always win.
  const rows=allRows.filter(r=>!semanticIds.has(r.id)&&(ruleAnchored.has(r.id)||ruleQueryIds.has(r.id)||assignments[r.id]||!known.get(r.id).rich||!known.get(r.id).query));
  const assigned = new Set();
  const inferred = new Map(rules.map(rule=>[rule.id,rows.filter(r=>direct(r,rule))]));
  const nonLaptopIntent=new Set(['paper-reproduction','technical-debugging'].flatMap(id=>(inferred.get(id)??[]).map(r=>r.id)));
  const projects = rules.flatMap(rule=>{
    const explicit = rows.filter(r=>has(r,rule.id)===true && !assigned.has(r.id));
    const anchors = inferred.get(rule.id).filter(r=>has(r,rule.id)!==false && !assigned.has(r.id));
    if (!explicit.length && unique(anchors.map(r=>r.key||r.words)).length<2) return [];
    const eligible = r=>has(r,rule.id)!==false && !assigned.has(r.id);
    const anchorIds = new Set(anchors.map(r=>r.id));
    const context = rows.filter(r=>{
      if (!eligible(r) || r.wikipedia) return false;
      const parent = byId.get(r.parent);
      const fromAnchor = parent && anchorIds.has(parent.id) && parent.day && parent.day===r.day && Math.abs(r.time-parent.time)<=30*60*1000;
      if (rule.constraint?.test(r.words)) {
        if(rule.id==='device-choice'){
          if(nonLaptopIntent.has(r.id))return false;
          if(/\b(gazebo(?:sim)?|ros installation)\b/i.test(r.words))return true;
          if(fromAnchor)return true;
          const requirement=setup.test(r.words)||/\b(cuda gpu|gpu requirements|local training|remote gpu|vram)\b/i.test(r.words);
          return requirement&&anchors.some(a=>/\b(robotics|isaac|simulation|gpu training)\b/i.test(a.words));
        }
        return Boolean(fromAnchor||anchors.some(a=>rule.constraint.test(a.words)));
      }
      return !anchorIds.has(r.id) && Boolean(fromAnchor && rule.kind==='research' && (setup.test(r.words)||dataset.test(r.words)));
    });
    const included = unique([...anchors,...context,...explicit].map(r=>r.id));
    const selected = rows.filter(r=>included.includes(r.id));
    const {options,sections}=sectionsFor(rule,anchors,context);
    const represented = new Set(sections.flatMap(s=>s.sourceIds));
    const manual = explicit.filter(r=>!represented.has(r.id));
    if (manual.length) sections.push({id:'manual',title:'Added by you',sourceIds:manual.map(r=>r.id)});
    const nextQuestion = rule.id==='device-choice'&&context.some(r=>/\b(gazebo(?:sim)?|ros installation)\b/i.test(r.words))
      ? {id:'device-choice:linux',text:'Which configuration supports your ROS and Gazebo setup? Check Linux drivers, graphics and seller return terms.',sourceIds:context.slice(0,4).map(r=>r.id)}
      : question(rule,sections, included.slice(0,4));
    const days = unique(selected.map(r=>r.day).filter(Boolean)).sort(compare);
    for (const id of included) assigned.add(id);
    return [{id:rule.id,title:Object.hasOwn(titles,rule.id)&&typeof titles[rule.id]==='string' ? titles[rule.id] : rule.title,kind:rule.kind,sourceIds:selected.map(r=>r.id),sections,options,days,
      lastSeen:selected[0]?.time ?? 0,confidence:unique(anchors.map(r=>r.key||r.words)).length>=3 && days.length>1?'high':'medium',
      reason: anchors.length ? 'Grouped by recurring terms in saved visit titles, approved topics, or safe addresses. Requirements may also be linked by navigation.' : 'Grouped by your correction.',
      nextQuestion:nextQuestion && !dismissedQuestionIds.includes(nextQuestion.id) ? nextQuestion : null}];
  }).sort((a,b)=>b.lastSeen-a.lastSeen||compare(a.id,b.id));
  for(const p of inferJourneys(rows.filter(r=>!assigned.has(r.id)),assignments,titles,notes)){
    projects.push(p);
    p.sourceIds.forEach(id=>assigned.add(id));
  }
  // Direct visits with a clear shared subject become topic projects. Average
  // linkage keeps separate subjects apart even when they share one word.
  for(const p of clusterTopics(rows.filter(r=>!assigned.has(r.id)&&!Object.hasOwn(assignments,r.id)),known,encode)){
    projects.push(p);
    p.sourceIds.forEach(id=>assigned.add(id));
  }
  const candidates=phraseCandidates(rows.filter(r=>!assigned.has(r.id)&&!Object.hasOwn(assignments,r.id)));
  const personal=new Set(Object.values(assignments).flat().filter(id=>typeof id==='string'&&/^(custom|topic|trail)-/.test(id)));
  for(const id of personal)if(!candidates.some(c=>c.id===id))candidates.push({id,title:'Saved research',members:[]});
  for(const {id,title,members} of candidates){
    const selected=rows.filter(r=>members.includes(r)||has(r,id));
    if(!selected.length)continue;
    const sourceIds=selected.map(r=>r.id);
    sourceIds.forEach(value=>assigned.add(value));
    projects.push({id,title:titles[id]||title,kind:'collection',lastSeen:selected[0].time,
      days:unique(selected.map(r=>r.day).filter(Boolean)),sourceIds,options:[],sections:[],
      reason:members.length?'Several distinct addresses share “'+title+'”.':'You grouped these visits.',
      nextQuestion:null});
  }
  linkTrails(rows.filter(r=>!visitOnly.has(r.id)),projects,assigned,assignments);
  projects.push(...research);
  for(const id of semanticIds)assigned.add(id);
  // Two halves of one topic (for example two same-site fragments) become one
  // project only when nearly every page pair is clearly related.
  mergeFragmentProjects(projects,known,encode);
  // A project someone made stays, even before it has any pages.
  const present=new Set(projects.map(p=>p.id));
  for(const id of new Set([...Object.keys(titles),...Object.keys(points).filter(k=>points[k]?.length)]))if(!present.has(id)&&(id.startsWith('custom-')||points[id]?.length))
    projects.push({id,title:titles[id]||'Saved notes',kind:'collection',lastSeen:Math.max(0,...(points[id]??[]).map(x=>x.updated)),days:[],sourceIds:[],options:[],sections:[],reason:'You created this project.',nextQuestion:null});
  // Order by new research. Reopening a saved page never shuffles the list.
  projects.sort((a,b)=>(b.researched??b.lastSeen)-(a.researched??a.lastSeen)||compare(a.id,b.id));
  return {projects,unassigned:allRows.filter(r=>!assigned.has(r.id)).map(r=>r.id),blocked:blocked.map(e=>e.id).reverse()};
}

// A link records a route, not a conclusion. Partition the forest at excluded
// visits, explicit corrections and time gaps. Never fuse two semantic projects.
function linkTrails(rows,projects,assigned,assignments){
  const roots=new Map(),groups=new Map(),owner=new Map();
  for(const p of projects)for(const id of p.sourceIds){
    if(!owner.has(id))owner.set(id,new Set());
    owner.get(id).add(p);
  }
  for(const row of [...rows].reverse()){
    if((!row.key&&!row.search)||assignments[row.id]===null)continue;
    const parent=roots.get(row.link);
    const root=parent&&row.time-parent.row.time<=3600000?parent.root:row;
    roots.set(row.id,{row,root});
    if(!groups.has(root))groups.set(root,[]);
    groups.get(root).push(row);
  }
  for(const [root,group] of groups){
    const sources=group.filter(r=>r.key);
    if(sources.length<2)continue;
    const owners=new Set(sources.flatMap(r=>[...(owner.get(r.id)??[])]));
    if(owners.size>1)continue;
    let [project]=owners;
    const sourceIds=sources.map(r=>r.id);
    if(!project){
      const distinct=new Set(sources.map(r=>r.key));
      if(distinct.size<(root.search?2:3)||new Set(sources.map(r=>r.host)).size<2)continue;
      const phrase=root.segments.at(-1)?.trim()??'';
      const title=!root.search&&phrase.length>=6&&!/^(?:index|overview|latest|articles?|resources?|search)$/i.test(phrase)
        ?phrase[0].toUpperCase()+phrase.slice(1,76)
        :'Linked sources';
      project={id:'trail-'+root.id,title,kind:'trail',sections:[],options:[],sourceIds:[],nextQuestion:null,
        reason:root.search?'These pages opened from the same search. The query stayed private.':'These pages are connected by observed links and new tabs.'};
      projects.push(project);
    }
    const extra=sourceIds.filter(id=>!assigned.has(id));
    // Shared search origins cannot prove other results belong to an existing topic.
    if(root.search&&owners.size&&extra.length)continue;
    if(project.kind!=='trail'&&extra.length&&owners.size){
      // A hand-picked collection has an explicit membership boundary.
      if(project.id.startsWith('custom-'))continue;
      // Require an established source upstream of any added branch.
      if(!owner.has(root.id))continue;
      let linked=project.sections.find(s=>s.id==='linked');
      if(!linked){
        linked={id:'linked',title:'Followed links',detail:'Opened from a project source',sourceIds:[]};
        if(!project.sections.length)project.sections.push({id:'original',title:'Project sources',sourceIds:[...project.sourceIds]});
        project.sections.push(linked);
      }
      linked.sourceIds.push(...extra);
    }
    project.links??=[];
    for(const r of sources){
      assigned.add(r.id);
      project.links.push({id:r.id,from:r===root?null:r.link,search:root.search&&r.link===root.id});
    }
    const wanted=new Set([...project.sourceIds,...sourceIds]);
    const ordered=rows.filter(r=>wanted.has(r.id));
    project.sourceIds=ordered.map(r=>r.id);
    project.lastSeen=ordered[0].time;
    project.days=unique(ordered.map(r=>r.day).filter(Boolean)).sort(compare);
  }
}
