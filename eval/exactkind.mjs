#!/usr/bin/env node
import {researchAddress} from '../apps/extension/projects-capture.mjs';
const r = researchAddress('https://sqlite.org/wal.html#section', []);
if (!r || r.exactKind !== 'Section') { console.error('FAIL: section not recovered'); process.exit(1); }
const r2 = researchAddress('https://nuphy.com/products/air75-v3?variant=123', []);
if (!r2 || r2.exactKind !== 'Variant') { console.error('FAIL: variant not recovered'); process.exit(1); }
console.log('exactKind check passed');