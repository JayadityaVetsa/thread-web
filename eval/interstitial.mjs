#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay} from '../packages/core/day.mjs';
const vocab=JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url),'utf8'));
const buf=await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode=createEncoder(vocab,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
const clock=Date.parse('2026-12-19T10:00:00Z');
const rows=[
 {id:'r0',url:'https://sqlite.org/wal.html',pageTitle:'Write-Ahead Logging — SQLite',time:clock},
 {id:'r1',url:'https://sqlite.org/isolation.html',pageTitle:'Just a moment...',time:clock+60000},
];
const data=readDay(rows);
const failed=data.events.filter(e=>e.failed===true);
const usable=data.events.filter(e=>e.failed!==true);
const ev=failed[0];
if(data.events.length!==2||failed.length!==1||usable.length!==1||!ev||ev.reopenUrl!==null||ev.url!=='https://sqlite.org/isolation.html'||usable[0].reopenUrl!=='https://sqlite.org/wal.html'){
 console.error('FAIL: interstitial row was not captured as exactly one failed row',JSON.stringify(data.events));process.exit(1);
}
console.log('interstitial check passed');