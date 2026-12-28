# Thread-FCC Evaluation

Reproducible evaluation harness for project grouping, decision pivots, retrieval and privacy.

Run the green check gate from the repository root:

```sh
npm test
```

That runs `check`, extension tests, held-out tests, all regression scripts, and release checks (`eval/release.mjs`: package contents plus preview server allowlist and Host policy). The default `npm test` gate does not include the development benchmark.

Run the development benchmark on its own:

```sh
node eval/runner.mjs
# or: npm run eval:dev / npm run test:dev
```

`eval/runner.mjs` is the development benchmark. Its current baseline is 121 scenarios with 21 failures and 100 passes, so it exits nonzero until those known privacy-filter and grouping gaps are fixed. Its scenarios and thresholds are intentionally unchanged. Use `npm run test:all` to run the green gate first and then the development benchmark.

The runner exports `scoreScenario()`. `eval/adversarial.mjs` uses that same scorer and checks that missing pages, loose relevant pages, contaminated detours, false merges, fragmented themes (`strictPass`), and wrong non-loose group counts are detected. `fragmented`, `groupCount`, `groupCountOk`, and `strictPass` are reported quality metrics; the legacy `pass` rule keeps the documented 121/21 baseline because split themes and group-count drift are known gaps.

Held-out tests: `node eval/runner-heldout.mjs` (25 scenarios).
Release checks: `npm run test:release` — builds `dist/thread-extension`, verifies package contents and versions, and exercises the preview server path, method, and Host rules.
Performance report: `npm run test:perf` (no pass/fail threshold).
