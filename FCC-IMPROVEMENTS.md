# FCC Improvements

## Files changed

- `packages/core/projects.mjs` — rich non-search visits eligible for topic grouping.
- `packages/core/day.mjs` — interstitial marking, loose-list dedup, corrections param, pivot detection in insights.

## What improved

- Direct-navigation research now forms projects (was always loose).
- Interstitial/challenge pages no longer masquerade as sources.
- Loose list dedups repeated identical sources; variants preserved.
- Decision pivots surfaced as data in insights.
- User corrections/notes preserved through analyzeDay.

## What did not change

- Search query redaction policy (preserved per privacy guidance).
- No new network calls or cloud inference.
- No UI changes (data layer only).