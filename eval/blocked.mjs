#!/usr/bin/env node
import {researchAddress} from '../apps/extension/projects-capture.mjs';
// Blocked/challenge paths must be redacted (no reopenUrl).
const r = researchAddress('https://example.com/captcha/verify', []);
if (r && r.reopenUrl) { console.error('FAIL: captcha path not redacted'); process.exit(1); }
const r2 = researchAddress('https://example.com/blocked/page', []);
if (r2 && r2.reopenUrl) { console.error('FAIL: blocked path not redacted'); process.exit(1); }
console.log('blocked check passed');