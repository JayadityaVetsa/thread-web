#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createEncoder} from '../packages/core/embeddings.mjs';
import {readDay, analyzeDay} from '../packages/core/day.mjs';
const vocab=JSON.parse(await readFile(new URL('../models/potion/vocab.json', import.meta.url),'utf8'));
const buf=await readFile(new URL('../models/potion/weights.i8', import.meta.url));
const encode=createEncoder(vocab,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
// Empty input throws
try { readDay([]); console.error('FAIL: empty did not throw'); process.exit(1); } catch(e){ /* ok */ }
// Invalid input throws
try { readDay('not an array'); console.error('FAIL: invalid did not throw'); process.exit(1); } catch(e){ /* ok */ }
// analyzeDay empty throws
try { analyzeDay([],encode,false); console.error('FAIL: empty analyze did not throw'); process.exit(1); } catch(e){ /* ok */ }
console.log('edgecase check passed');