#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay} from '../packages/core/day.mjs';
const vocab=JSON.parse(await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/vocab.json','utf8'));
const buf=await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/weights.i8');
const encode=createEncoder(vocab,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
for(const N of [50,100,500,1000]){
  const clock=Date.parse('2026-12-19T10:00:00Z');
  const rows=[];
  for(let i=0;i<N;i++) rows.push({id:'r'+i,url:`https://example.com/page/${i}`,pageTitle:`Topic ${i%10} page ${i}`,description:`desc ${i}`,time:clock+i*1000});
  const t0=Date.now(); const data=readDay(rows); const t1=Date.now();
  const out=analyzeDay(data.events,encode,false); const t2=Date.now();
  console.log(`N=${N} readDay=${t1-t0}ms analyzeDay=${t2-t1}ms groups=${out.groups.length}`);
}