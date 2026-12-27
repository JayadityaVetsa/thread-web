# Evaluation Audit

## Actual evaluation entrypoints

- `eval/runner.mjs:1-115` — primary portable runner. Loads `models/potion/vocab.json` and `weights.i8` (lines 11-14), imports `eval/scenarios.mjs` (line 16), runs `readDay`/`analyzeDay` (lines 26-27), prints JSON summary and exits nonzero on failure (lines 113-115).
- `eval/runner-heldout.mjs:1-30` — held-out runner. Imports `eval/heldout.mjs` (line 8), thresholds `cov>=0.6`, `detScore>=0.8`, `grpOk` (line 26).
- `eval/adversarial.mjs:1-8` — scorer control asserting deliberately broken outputs fail.
- `eval/README.md:5` documents `node eval/runner.mjs`.

## Current failure categories

Defined in `eval/runner.mjs`:
- `missing` (line 33, incremented line 48): expected relevant page not present in events.
- `looseRelevant` (line 35, line 56): relevant page left loose.
- `contaminated` (line 36, line 54): detour placed in a group (`fp++`).
- `fragmented` (line 78): one expected group spans multiple output groups.
- `falseMerge` (line 83-94): one output group contains multiple expected groups.
- Pass condition (line 101): `missing===0 && looseRelevant===0 && contaminated===0 && falseMerge===0`.

Held-out runner categories (`eval/runner-heldout.mjs:15-26`): coverage (`cov`), detour rejection (`detScore`), group count (`grpOk`).

## Template reuse

- `eval/scenarios.mjs:40-56` generates 96 near-identical domain scenarios using a single template (`${d.kw} ${g} source ${i}`) with expectedGroup = `d.kw.toLowerCase()` (line 52).
- `eval/heldout.mjs:3` uses `expectedGroup: detour ? null : (eg||'heldout')`, so every non-detour row shares the literal label `'heldout'` (lines 8-32).- `eval/scenarios.mjs:2` helper `S(..., eg, ...)` propagates labels.

## Label leakage

- `eval/heldout.mjs:1` marks labels frozen; all held-out non-detour rows use the same `'heldout'` token (`eval/heldout.mjs:3`), so grouping assertions cannot distinguish intended clusters beyond count.- `eval/runner.mjs:45,70,86` compares against `r.expectedGroup`, which for held-out is uniformly `'heldout'`.

## Concrete reproducible test command

```
node eval/runner.mjs
node eval/runner-heldout.mjs
node eval/adversarial.mjs
```

Exit 0 = all pass; nonzero = failure (`eval/runner.mjs:115`, `eval/runner-heldout.mjs:30`).

## Limitations

- Audit only; no code or fixtures changed.
- Counts depend on frozen held-out labels (`eval/heldout.mjs:1`).
- Runner uses fixed clock `2026-12-19T10:00:00Z` (`eval/runner.mjs:21`).
