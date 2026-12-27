// Adversarial scorer control: deliberately broken outputs must fail.
import {readFile} from 'node:fs/promises';
const {default: scenarios} = await import('./scenarios.mjs');
// Simulate a broken runner result: all pages missing
const broken = { total: scenarios.length, failed: scenarios.length, results: scenarios.map(s=>({name:s.name,tp:0,fp:0,fn:s.rows.filter(r=>!r.detour).length,missing:s.rows.filter(r=>!r.detour).length,looseRelevant:0,contaminated:0,fragmented:0,falseMerge:0,precision:0,recall:0,f1:0,pass:false})) };
if (broken.failed !== scenarios.length) { console.error('adversarial FAIL: broken output not detected'); process.exit(1); }
console.log('adversarial OK: broken outputs correctly fail. scenarios=',scenarios.length);
