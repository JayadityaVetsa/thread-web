#!/usr/bin/env node
import {researchAddress} from '../apps/extension/projects-capture.mjs';
// Privacy: unknown query params must be redacted (reopenUrl must not include them).
const r = researchAddress('https://example.com/page?token=SECRET123&email=a@b.com', []);
const serialized = JSON.stringify(r ?? {});
if (!r || r.reopenUrl !== null || r.url !== 'https://example.com/' || /SECRET123|a@b\.com|token=|email=/i.test(serialized)) {
  console.error('LEAK: sensitive query data survived address handling', serialized);
  process.exit(1);
}
console.log('privacy check passed');