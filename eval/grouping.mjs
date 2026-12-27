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
 {id:'r0',url:'https://svelte.dev/docs/kit/adapter-static',pageTitle:'SvelteKit adapter-static',time:clock},
 {id:'r1',url:'https://docs.github.com/en/pages',pageTitle:'What is GitHub Pages',time:clock+M*10},
 {id:'r2',url:'https://developers.cloudflare.com/pages',pageTitle:'Deploy a SvelteKit site on Cloudflare Pages',time:clock+M*20},
 {id:'r3',url:'https://docs.fly.io/volumes/overview',pageTitle:'Fly Volumes overview',time:clock+M*5},
 {id:'r4',url:'https://neon.com/docs/connect/connection-pooling',pageTitle:'Neon connection pooling',time:clock+M*15},
 {id:'r5',url:'https://en.wikipedia.org/wiki/Sourdough',pageTitle:'Sourdough',time:clock+M*30},
];
const data=readDay(rows);
const out=analyzeDay(data.events,encode,false);
const groups=out.groups.filter(g=>g.id!=='loose');
if(groups.length!==2){ console.error('FAIL: expected 2 groups, got',groups.length); process.exit(1); }
const loose=out.groups.find(g=>g.id==='loose');
if(!loose||!loose.ids.some(id=>data.events.find(e=>e.id===id)?.title==='Sourdough')){ console.error('FAIL: sourdough not loose'); process.exit(1); }
console.log('grouping check passed; groups=',groups.length);