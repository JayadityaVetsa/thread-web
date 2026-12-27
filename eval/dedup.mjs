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
 {id:'r0',url:'https://example.com/a',pageTitle:'Example A',time:clock},
 {id:'r1',url:'https://example.com/a',pageTitle:'Example A',time:clock+M},
 {id:'r2',url:'https://example.com/b',pageTitle:'Example B',time:clock+M*2},
];
const data=readDay(rows);
const out=analyzeDay(data.events,encode,false);
const loose=out.groups.find(g=>g.id==='loose');
if(loose && loose.ids.length!==1){ console.error('FAIL: dedup not applied, loose=',loose.ids.length); process.exit(1); }
console.log('dedup check passed');