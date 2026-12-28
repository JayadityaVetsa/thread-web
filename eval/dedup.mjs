#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay} from '../packages/core/day.mjs';
import {addVisitResult} from '../apps/extension/store.mjs';
const vocab=JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url),'utf8'));
const buf=await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode=createEncoder(vocab,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
const clock=Date.parse('2026-12-19T10:00:00Z');
const M=60000;
const rows=[
 {id:'r0',url:'https://example.com/a',pageTitle:'Example A',time:clock},
 {id:'r1',url:'https://example.com/a',pageTitle:'Example A',time:clock+M},
 {id:'r2',url:'https://example.com/b',pageTitle:'Example B',time:clock+M*2},
];
const data=readDay(rows);
if(data.events.length!==3){ console.error('FAIL: import dropped duplicate visits',data.events.length); process.exit(1); }
const out=analyzeDay(data.events,encode,false);
const owned=out.groups.flatMap(g=>g.ids);
if(out.groups.length!==1||owned.length!==3||new Set(owned).size!==3||!['v0','v1','v2'].every(id=>owned.includes(id))){
 console.error('FAIL: duplicate visits must stay owned exactly once',JSON.stringify(out.groups)); process.exit(1);
}
const event={...data.events[0],id:'fold-first',time:clock};
const settings={days:90,richCapture:true};
const first=addVisitResult([],event,settings,event.time);
const folded=addVisitResult(first.events,{...event,id:'fold-second',time:event.time+30000},settings,event.time+30000);
const distinct=addVisitResult(folded.events,{...event,id:'fold-third',reopenUrl:'https://example.com/c',url:'https://example.com/c',time:event.time+45000},settings,event.time+45000);
if(first.events.length!==1||!folded.folded||folded.events.length!==1||distinct.folded||distinct.events.length!==2){
 console.error('FAIL: extension duplicate folding did not match expected counts'); process.exit(1);
}
console.log('dedup check passed: 3 visits owned, instant duplicate folded, distinct visit kept');
