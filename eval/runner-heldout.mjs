#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay} from '../packages/core/day.mjs';
const vocab=JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url),'utf8'));
const buf=await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode=createEncoder(vocab,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
const scenarios=(await import('./heldout.mjs')).default;
let failed=0;
for(const sc of scenarios){
  const clock=Date.parse('2026-12-19T10:00:00Z');
  const rows=sc.rows.map((r,i)=>({id:'r'+i,url:r.url,pageTitle:r.title,description:r.description||'',time:clock+(r.timeOffset||i*60000)}));
  const data=readDay(rows);
  const out=analyzeDay(data.events,encode,false);
  const loose=new Set((out.groups.find(g=>g.id==='loose')||{ids:[]}).ids);
  const detours=new Set(sc.detours||[]);
  let detRej=0;
  for(const r of sc.rows){ if(!detours.has(r.title))continue; const ev=data.events.find(e=>e.pageTitle===r.title); if(!ev||loose.has(ev.id))detRej++; }
  const detTotal=detours.size||1;
  const nonDetour=sc.rows.length-detours.size;
  let looseNonDet=0;
  for(const r of sc.rows){ if(detours.has(r.title))continue; const ev=data.events.find(e=>e.pageTitle===r.title); if(ev&&loose.has(ev.id))looseNonDet++; }
  const cov=nonDetour?(nonDetour-looseNonDet)/nonDetour:1;
  const actual=out.groups.filter(g=>g.id!=='loose').length;
  const grpOk=sc.expectedGroupCount==null||actual===sc.expectedGroupCount;
  const detScore = detours.size? (detRej/detTotal) : 1; const pass=cov>=0.6 && detScore>=0.8 && grpOk;
  if(!pass){failed++;console.log('FAIL',sc.name,'cov',cov.toFixed(2),'det', (detRej/detTotal).toFixed(2),'grp',actual,'/',sc.expectedGroupCount);}
}
console.log('heldout total',scenarios.length,'failed',failed);
if(failed>0)process.exit(1);