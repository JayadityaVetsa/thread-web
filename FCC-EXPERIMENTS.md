# FCC Experiments

## Experiment 1: Include rich non-search visits in topic grouping

- Hypothesis: Excluding rich (non-search) visits from topic rules causes direct-navigation research to never form projects.
- Baseline: SQLite direct-navigation scenario produced 0 projects (all loose).
- Change: `packages/core/projects.mjs:112` — filter allows rich visits unless search-anchored (semanticIds) or manually assigned.
- Result: 2 projects formed. No regression on search flow or bundled sample.
- Verdict: Retained.

## Experiment 2: Mark interstitial/challenge pages as failed

- Hypothesis: Challenge pages (Cloudflare CAPTCHA etc.) masquerade as normal sources; marking them failed excludes them from grouping and surfaces as blocked.
- Change: `packages/core/day.mjs` readDay computes `challenge=isInterstitial(...)` and sets `failed:true, reopenUrl:null`.
- Result: challenge-titled page on valid URL marked failed; normal visits unaffected; capture-time exclusion still works.
- Verdict: Retained.

## Experiment 3: Dedup repeat visits in loose list

- Hypothesis: Repeated identical sources (same reopenUrl) bury first-party evidence in chronological noise.
- Change: `analyzeDay` collapses loose entries by reopenUrl, keeping earliest; distinct variants (different reopenUrl) preserved.
- Result: SQLite scenario unchanged; reduces duplicate rows.
- Verdict: Retained.

## Experiment 4: Decision pivot detection in insights

- Hypothesis: Later searches that revise an earlier one (shared subject, different qualifier) indicate decision pivots worth surfacing.
- Change: `insights()` adds `pivots` array; `analyzeDay` accepts `corrections` param passed to `inferProjects`.
- Result: Pivot detected across sequential searches ("quiet mechanical keyboard" → "quiet mechanical keyboard return policy").
- Caveat: Heuristic (shared >=2 words, >=60s gap) may produce false positives on routine reformulations. Needs precision tuning with real data.
- Verdict: Retained as experimental signal.

## Unsuccessful / not attempted

- Semantic threshold tuning: not attempted; risk of breaking existing grouping. Deferred.
- Performance optimization of inferProjects: deferred; correctness prioritized. Would require caching embeddings and reducing redundant filtering.
- UI integration of pivots: not wired into day app UI; data layer only.<|end|><|start|>Write to=assistant<|channel|>analysis<|message|>File created successfully at: C:\Jayaditya\Projects\Thread-FCC\FCC-EXPERIMENTS.md (file state is current in your context — no need to Read it back)<|end|><|start|>Write to=assistant<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="file_path">
C:\Jayaditya\Projects\Thread-FCC\FCC-IMPROVEMENTS.md