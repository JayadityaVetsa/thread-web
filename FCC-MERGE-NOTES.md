# FCC Merge Notes

- Branch: `fcc-improvements` at `977f1c166e8e61bfcc77c1a707ab8f23b81a62a9`
- Base: `b33b814` on `main`
- Pushed to: https://github.com/JayadityaVetsa/thread-web/tree/fcc-improvements

## Conflicts with main

Likely conflicts if main changed: `packages/core/day.mjs` and `packages/core/projects.mjs` (both modified on branch). Merge carefully; prefer re-applying the small hunks.

## Recommended merge strategy

Squash-merge or rebase onto main after review. Preserve the four logical commits if possible for blame clarity.

## Reproduction

```
node --check packages/core/day.mjs
node --check packages/core/projects.mjs
# Run harnesses in C:/tmp/thread-scratch/ (harness*.mjs) against models/potion.
```

## Known regressions

None observed in the 9 benchmark harnesses. Performance degrades >1000 visits (analyzeDay ~11s at 2000). Pivot heuristic may over-fire.