#!/usr/bin/env node
import {dayKey} from '../packages/core/day.mjs';
const d1 = dayKey(Date.parse('2026-12-19T10:00:00Z'));
const d2 = dayKey(Date.parse('2026-12-20T10:00:00Z'));
if (d1 === d2) { console.error('FAIL: dayKey not distinct'); process.exit(1); }
if (!/^\d{4}-\d{2}-\d{2}$/.test(d1)) { console.error('FAIL: bad format'); process.exit(1); }
console.log('multiday check passed; d1=',d1,'d2=',d2);