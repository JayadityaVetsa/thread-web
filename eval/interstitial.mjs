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
const ev=data.events.find(e=>e.pageTitle==='Just a moment...');
if(!ev){ console.log('interstitial skipped at capture (ok)'); process.exit(0); }
if(!ev.failed||ev.reopenUrl!==null){ console.error('FAIL: not marked failed'); process.exit(1); }
console.log('interstitial check passed');