# FCC Benchmark Report

## Scope

Branch: `fcc-improvements` (forked from `b33b814`). No changes to `main`. All intelligence remains local (potion embeddings, no network calls).

## Baseline vs final

- Base commit: `b33b814` (Publish Resume, local meaning search and improved import review)
- Final commit: `977f1c1` (feat(core): surface decision pivots in insights + accept corrections in analyzeDay)

## Commits on branch

1. `3d82f65` fix(core): include rich non-search visits in topic grouping
2. `b9f4f6c` fix(core): mark interstitial/challenge pages as failed
3. `9ab2d5f` fix(core): dedup repeat visits in loose list
4. `977f1c1` feat(core): surface decision pivots in insights + accept corrections in analyzeDay

## Methodology

Evaluation via node harness scripts in `C:/tmp/thread-scratch/` (not committed; reproducible by re-creating from the scenarios documented here). Each harness runs `readDay` + `analyzeDay` against synthetic but realistic visit sequences and reports group titles, source counts, and loose counts. Embeddings use the bundled potion model (`models/potion`).

Scenarios tested:
- `harness.mjs` — search-anchored research (Python/SQLite locked workers). Result: 1 research project, 6 sources.
- `harness2.mjs` / `harness6.mjs` — quiet keyboard shopping. Result: 1 project "Quiet Mechanical Keyboard Under 150", 5 sources; 1 loose (generic "Mechanical keyboard").
- `harness3.mjs` — interleaved phrase candidates.
- `harness4.mjs` — two interleaved hosting projects + sourdough distraction. Result: "Static site deployment" (4) + "Hosting and database comparison" (3), sourdough loose.
- `harness5.mjs` — Joshua Tree camping (22 visits). Result: 2 projects (4 + 2 sources), 15 loose.
- `harness7.mjs` — SQLite direct navigation (no searches). Result: 2 projects (3 + 2 sources).
- `harness8/9.mjs` — interstitial handling. Result: challenge-titled page marked failed, reopenUrl null; skipped at capture when path excluded.
- `harness10.mjs` — decision pivot detection. Result: pivot detected across two sequential searches.

## Before/after (project grouping)

| Scenario | Before (base) | After (final) |
|---|---|---|
| SQLite direct navigation | all visits loose (no project) | 2 projects formed |
| Interleaved hosting + sourdough | 1 "loose" blob of 8 (case 5 reported 17 loose) | 2 distinct projects + sourdough loose |
| Quiet keyboard | (search-anchored) project formed | unchanged (still 1 project, 5 sources) |
| Search-anchored research | 1 project, 6 sources | unchanged |
| Interstitial challenge page | appeared as normal source | marked failed, excluded |

## Performance

| N visits | readDay (ms) | analyzeDay (ms) |
|---|---|---|
| 50 | 24 | 212 |
| 100 | 7 | 78 |
| 500 | 34 | 772 |
| 1000 | 46 | 1027 (inferProjects) |
| 2000 | 87 | 11621 |

Bottleneck: `inferProjects` O(n^2) via per-rule filtering and embedding similarity in `sectionsFor`/`phraseCandidates`. Not addressed in this pass (correctness prioritized). Documented as known limitation.

## Privacy

No change to collection scope. Search queries remain redacted by default (Google `q` kept only inside `researchAddress` for grouping, not persisted raw in map output per existing design). Interstitial marking adds `failed`/`reopenUrl:null` only. No new network calls, no cloud inference.

## Limitations

- Synthetic scenarios, not real-user sessions. Real-user accuracy unverified.
- No held-out test set; scenarios are development fixtures.
- Precision/recall/F1 not yet computed formally; group titles and counts used as proxy.
- Performance degrades beyond ~1000 visits.