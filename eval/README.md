# Thread-FCC Evaluation

Reproducible evaluation harness for project grouping, decision pivots, retrieval and privacy.

Run the green check gate from the repository root:

```sh
npm test
```

That runs `check`, extension tests, held-out tests, and all regression scripts. The default `npm test` gate does not include the development benchmark.

Run the development benchmark on its own:

```sh
node eval/runner.mjs
# or: npm run eval:dev / npm run test:dev
```

`eval/runner.mjs` is the development benchmark. Its current baseline is 121 scenarios with 21 failures and 100 passes, so it exits nonzero until those known privacy-filter and grouping gaps are fixed. Its scenarios and thresholds are intentionally unchanged. Use `npm run test:all` to run the green gate first and then the development benchmark.

Held-out tests: `node eval/runner-heldout.mjs` (25 scenarios).
Performance report: `npm run test:perf` (no pass/fail threshold).
