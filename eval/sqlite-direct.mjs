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
 {id:'r0',url:'https://sqlite.org/wal.html',pageTitle:'Write-Ahead Logging — SQLite',time:clock},
 {id:'r1',url:'https://docs.python.org/3/library/sqlite3.html#sqlite3.connect',pageTitle:'sqlite3.connect — Python docs',time:clock+M*4},
 {id:'r2',url:'https://sqlite.org/isolation.html',pageTitle:'Isolation In SQLite',time:clock+M*8},
 {id:'r3',url:'https://en.wikipedia.org/wiki/SQLite',pageTitle:'SQLite — Wikipedia',time:clock+M*40},
];
const data=readDay(rows);
const out=analyzeDay(data.events,encode,false);
const groups=out.groups.filter(g=>g.id!=='loose');
if(groups.length<1){ console.error('FAIL: no project formed'); process.exit(1); }
const loose=out.groups.find(g=>g.id==='loose');
const wikiLoose=loose&&loose.ids.some(id=>data.events.find(e=>e.id===id)?.pageTitle==='SQLite — Wikipedia');
if(!wikiLoose){ console.error('FAIL: wikipedia not loose'); process.exit(1); }
console.log('sqlite-direct check passed; groups=',groups.length);