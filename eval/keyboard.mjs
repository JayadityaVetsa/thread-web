#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay} from '../packages/core/day.mjs';
const vocab=JSON.parse(await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/vocab.json','utf8'));
const buf=await readFile('C:/Jayaditya/Projects/Thread-FCC/models/potion/weights.i8');
const encode=createEncoder(vocab,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
const clock=Date.parse('2026-12-19T10:00:00Z');
const M=60000;
const rows=[
 {id:'r0',url:'https://www.google.com/search?q=quiet+mechanical+keyboard',pageTitle:'quiet mechanical keyboard',time:clock},
 {id:'r1',url:'https://nuphy.com/products/air75-v3',pageTitle:'nuphy air75 v3',time:clock+M*2},
 {id:'r2',url:'https://en.wikipedia.org/wiki/Sourdough',pageTitle:'Sourdough',time:clock+M*30},
];
const data=readDay(rows);
const out=analyzeDay(data.events,encode,false);
const groups=out.groups.filter(g=>g.id!=='loose');
if(groups.length<1){ console.error('FAIL: no project'); process.exit(1); }
const loose=out.groups.find(g=>g.id==='loose');
if(!loose||!loose.ids.some(id=>data.events.find(e=>e.id===id)?.pageTitle==='Sourdough')){ console.error('FAIL: sourdough not loose'); process.exit(1); }
console.log('keyboard check passed; groups=',groups.length);