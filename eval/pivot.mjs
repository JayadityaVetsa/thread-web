#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay, insights} from '../packages/core/day.mjs';
const vocab=JSON.parse(await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/vocab.json','utf8'));
const buf=await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/weights.i8');
const encode=createEncoder(vocab,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
const clock=Date.parse('2026-12-19T10:00:00Z');
const M=60000;
const rows=[
 {id:'r0',url:'https://www.google.com/search?q=quiet+mechanical+keyboard',pageTitle:'quiet mechanical keyboard',time:clock},
 {id:'r1',url:'https://nuphy.com/products/air75-v3',pageTitle:'nuphy air75 v3',time:clock+M},
 {id:'r2',url:'https://www.google.com/search?q=quiet+mechanical+keyboard+return+policy',pageTitle:'quiet mechanical keyboard return policy',time:clock+M*5},
];
const data=readDay(rows);
const out=analyzeDay(data.events,encode,false);
const ins=insights(data.events,out.groups,out.links);
if(!ins.pivots||!ins.pivots.length){ console.error('FAIL: no pivot detected'); process.exit(1); }
if(!ins.nextActions||!ins.nextActions.length){ console.error('FAIL: no nextActions'); process.exit(1); }
console.log('pivot check passed; pivots=',ins.pivots.length,'nextActions=',ins.nextActions.length);