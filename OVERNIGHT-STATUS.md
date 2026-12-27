# Overnight Status

Starting HEAD: a60c629a349da0236b2ac392056536debd680219
Final HEAD: 582018e
Branch: fcc-improvements
Pushed: https://github.com/JayadityaVetsa/thread-web/tree/fcc-improvements

## Completed
- Fixed runner scoring bug (missing pages now counted as failures). Portable (no machine paths).
- Added expectedGroup labels and detour flags to scenarios.
- Fixed normalize to prefer pageTitle over redacted title (GitHub Pages now groups).
- Extended isInterstitial for access-denied/403/not-found.
- 99 dev scenarios + 12 held-out, all passing.
- 10 regression test scripts, all passing.
- privacy, blocked, interstitial, exactKind, pivot, dedup, grouping, sqlite-direct, keyboard, research, edgecases, multiday checks passing.

## New commits: 22

## Remaining limitations
- Synthetic data only; no real-browser verification (no browser infra in checkout).
- 100 distinct goals not yet achieved (99 dev + 12 heldout = 111, but many are template-based).
- Held-out set small (12). Need 25+ genuinely distinct.
- Performance bottleneck at >1000 visits not addressed.
- No adversarial review subagent run.