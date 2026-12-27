#!/usr/bin/env node
import {researchAddress} from '../apps/extension/projects-capture.mjs';
// Privacy: unknown query params must be redacted (reopenUrl must not include them).
const r = researchAddress('https://example.com/page?token=SECRET123&email=a@b.com', []);
if (r && r.reopenUrl && /SECRET123|a@b.com/.test(r.reopenUrl)) { console.error('LEAK: sensitive param in reopenUrl'); process.exit(1); }
console.log('privacy check passed');