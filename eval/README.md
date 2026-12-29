# Thread Evaluation

Reproducible evaluation harness for project grouping, decision pivots, retrieval, and privacy.

Run the green check gate from the repository root:

```sh
npm test
```

That runs `check`, extension tests, held-out tests, all regression scripts (including `eval/tooling-regressions.mjs`), and release checks (`eval/release.mjs`: temporary package build and contents, manifest/import/asset policy, and preview server allowlist, symlink, Host, and security-header policy). The default `npm test` gate does not include the development benchmark.

Run the development benchmark on its own:

```sh
node eval/runner.mjs
# or: npm run eval:dev / npm run test:dev
```

`eval/runner.mjs` is the development benchmark. Its current baseline is 121 scenarios with 21 failures and 100 passes, so it exits nonzero until those known privacy-filter and grouping gaps are fixed. Its scenarios and thresholds are intentionally unchanged. Use `npm run test:all` to run the green gate first and then the development benchmark.

The runner exports `scoreScenario()`. `eval/adversarial.mjs` uses that same scorer and checks that missing pages, loose relevant pages, contaminated detours, false merges, fragmented themes (`strictPass`), wrong non-loose group counts, and ownership-invariant failures (duplicate ownership, dangling IDs, duplicate group IDs, and unowned usable events; valid failed backup rows may stay unowned) are detected. `fragmented`, `groupCount`, `groupCountOk`, and `strictPass` are reported quality metrics; the legacy `pass` rule keeps the documented 121/21 baseline because split themes and group-count drift are known gaps.

Held-out tests: `node eval/runner-heldout.mjs` (25 scenarios). Rows match events by URL and time, with a title fallback, so Google search rows with rewritten titles are found, and an event is never reused across rows. The module runs its benchmark only as a main script so its helpers can be imported. The legacy pass rule and threshold keep the existing 25/0 result. The output also reports `strictFailed` and `missing`; the strict signal counts missing non-detour rows as uncovered, which exposes missing search rows without changing the legacy gate.

Release checks: `npm run test:release` rejects symlinked output ancestors before packaging, builds a temporary package in a unique hidden `dist/.release-*` folder, verifies package contents, strict manifest CSP (including duplicate directives), required fields, key allowlist, versions, the Chrome 109 minimum, `LICENSE`, concrete imports, HTML/CSS assets, and explicit ES module syntax, rejects runtime symlinks and a symlinked `models` parent, then removes the temporary package and exercises the preview server path, method, symlink root and index containment, `PORT=0`, Host, and HTML security-header rules. Run `npm run package:extension` separately to keep the normal `dist/thread-extension` folder.

Performance report: `npm run test:perf` (no pass/fail threshold).
