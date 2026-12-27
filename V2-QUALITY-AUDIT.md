# V2 Quality Audit: 119-Case Thread-FCC Dataset

**Scope:** `eval/scenarios.mjs` (the 119-case development set), the scorers in `eval/runner.mjs` and `eval/runner-heldout.mjs`, and the related evaluation documentation.
**Method:** static read-only audit of the checked-in source. No files, fixtures, labels, or assertions were changed. No test results are invented; where I cite a recorded result, it is from the repository file named.
**Bottom line:** the 119 cases are real synthetic fixtures, but they are not a balanced evaluation set. 96 of 119 scenarios (80.7%) are one generated template repeated 12 times per domain. Distractors are a tiny stock library: 134 of 719 rows are detours, and 130 of those 134 are repeats of just 19 URLs. Most distractors are trailing in fixture order, though a minority have timestamps that fall mid-timeline after time sorting. Labels are free-text and semantically inconsistent; one scenario's comment, labels, and `expectedGroupCount` all disagree (and the intended count may be 2, not 3). Several explicit scenarios use real domains/brands without any per-row synthetic marker. The primary scorer also ignores `expectedGroupCount` and fragmentation for pass/fail, so several dataset defects are latent rather than caught. True interleaving is rare: only three of the 23 explicit scenarios are interleaved in their source arrays, and most explicit scenarios are blocked or trailing.

---

## 1. What the 119 cases are

`eval/scenarios.mjs` builds scenarios through the `S` helper at lines 1-2, the `scenarios` array at line 4, and `add()` at lines 5-7.

- **96 generated scenarios** from the loop at lines 40-56: 8 domains (`React`, `Python`, `Docker`, `Travel`, `Cooking`, `Fitness`, `Finance`, `Gardening`) × 12 seeds (`g = 0..11`). Each has 4 same-label pages on `https://example.com/<kw>/<g>/<i>` and one Wikipedia "Unrelated" detour. All have `expectedGroupCount = 1`.
- **23 explicit scenarios** added directly: `sqlite-debugging`, `quiet-keyboard`, `interleaved-hosting`, `multi-day-research`, `shopping-comparison`, `troubleshooting-python`, `travel-itinerary`, `academic-research`, `community-college-transfer`, `python-memory-leak-hosting`, `rooftop-solar-financing-roof-repair`, `battery-degradation-hypothesis-revision`, `japan-trip-visa-flight-rail`, `hearing-accessible-student-event-venue`, `home-router-outage-dns-vs-wifi`, `open-source-license-third-party-dataset`, `archival-newspaper-conflicting-dates-family-history`, `used-bicycle-frame-fit-repair-commute`, `school-garden-water-conservation-seasonal-restrictions`, `numerical-solver-divergence-step-size-vs-boundary`, `accessible-museum-visit-transit-tickets`, `citation-managers-collaborative-screening-dedup`, and `aerobrew-3000-noise-manuals-recalls-forums`.

Arithmetic from the source: 96 × 5 rows = 480 generated rows; the 23 explicit scenarios contain 239 rows (5+6+7+3+5+3+5+4+7+8+14+11+14+10+17+12+12+15+20+13+15+18+15). **Total: 119 scenarios, 719 rows.** Of those rows, 134 are detours (`detour: true` or `expectedGroup: null`): 96 generated + 38 explicit. The remaining 585 rows are intended relevant.

The generated scenarios dominate both scenario count (96/119 = 80.7%) and row count (480/719 = 66.8%). Any headline metric such as "119 cases" or "719 visits" is therefore mostly a measure of one template, not 119 independent problems.

### Generated template, concretely

For every domain and seed, `eval/scenarios.mjs:51-54` emits:

- rows `https://example.com/<kw>/<g>/0..3`, titles `<kw> <g> source 0..3`, descriptions `<kw> research`, offsets `0, 5, 10, 15` minutes;
- one row `https://en.wikipedia.org/wiki/Unrelated<g>`, title `Unrelated wiki <g>`, `expectedGroup: null`, `detour: true`, offset 100 minutes;
- `expectedGroupCount: 1`.

All 96 generated scenarios are structurally identical: one group, five rows, four relevant pages in a tight block, one trailing distractor. The 12 seeds differ only in numbers. The 8 domains differ only in the keyword and the four fixed page slugs. This is a template family, not 96 distinct tasks.

---

## 2. Repeated distractors

The dataset has a small, recurring distractor zoo rather than a diverse adversarial set.

### Generated distractors

The generated loop builds the distractor URL as `'https://en.wikipedia.org/wiki/Unrelated' + g` at line 53. Across the 96 generated scenarios, only **12 unique URLs** exist (`Unrelated0` … `Unrelated11`), and each is used **8 times** (once per domain for each `g`). The same is true of the 12 titles (`Unrelated wiki 0` … `Unrelated wiki 11`). So 96 detour rows collapse to 12 repeated items.

### Explicit stock distractors

The explicit scenarios repeatedly use three stock items:

| Distractor | URL | Rows | Where |
|---|---|---:|---|
| Sourdough | `https://en.wikipedia.org/wiki/Sourdough` | 16 | `eval/scenarios.mjs:25,36,115,132,147,165,179,200,216,232,251,274,290,309,331,350` |
| Homemade Pizza | `https://www.allrecipes.com/recipe/pizza` | 13 | `eval/scenarios.mjs:133,148,166,180,201,217,233,252,273,291,310,332,351` |
| Sports stats database | five `sports-reference.com/.../league-stats`-style paths | 5 | `eval/scenarios.mjs:275,292,311,333,352` |

The five sports paths are different URLs but one title ("Sports stats database"), e.g. `/schools/garden-track`, `/numerical-methods/league-stats`, `/museums/league-stats`, `/citation-managers/league-stats`, `/appliances/league-stats`.

There are also four single-use near-miss Wikipedia detours: `SQLite — Wikipedia` (line 15), `Laptop Wikipedia` (line 70), `Tokyo Wikipedia` (line 82), and `Community college — Wikipedia` (line 103). These are topically related to their scenarios, which is useful, but they are still only four items and all are trailing in fixture order.

### Repetition arithmetic

- 134 detour rows total.
- 96 generated detours = 12 unique URLs × 8.
- 34 explicit detours use the three stock items: 16 Sourdough + 13 Pizza + 5 sports-reference paths.
- 4 explicit detours are single-use Wikipedia pages.
- Unique distractor URLs: 12 generated + 7 stock URLs (Sourdough, Pizza, and five distinct sports-reference paths) + 4 single-use Wikipedia pages = **23 unique URLs** for 134 rows, about 5.8 rows per URL.
- **130 of 134 detour rows (97.0%) are repeats of one of 19 URLs** (12 generated + Sourdough + Pizza + the five sports paths). The remaining 4 are the single-use near-miss Wikipedia pages.

### What this means for evaluation quality

1. **Distractor generalization is not tested.** A scorer or model that learns to suppress these specific pages/domains/titles can score well without learning general distractor rejection. The same stock items recur in the dedicated regression scripts (`eval/grouping.mjs:16`, `eval/keyboard.mjs:13`, `eval/sqlite-direct.mjs:21` all use Sourdough or SQLite Wikipedia).
2. **Near-miss distractors are rare and trailing.** Only four scenarios use a same-topic Wikipedia detour (`sqlite-debugging`, `shopping-comparison`, `travel-itinerary`, `community-college-transfer`). The other 130 detours are obviously off-topic (Sourdough, pizza, sports stats, or literally named "Unrelated").
3. **Trailing in fixture order, not necessarily in time.** In source order, every one of the 134 detours is the last row (or last two/three rows) of its scenario: the generated detour is at offset 100 minutes after relevant pages at 0-15 minutes, and the explicit detours are the final rows of their source arrays. The fixture arrays never place a detour before a relevant row. However, `readDay` sorts events by time (`packages/core/day.mjs:34`), and in several multi-day scenarios a detour's timestamp falls before later relevant rows — for example, `battery-degradation-hypothesis-revision`'s Sourdough at 24h200m precedes the 48h45m integrated-model row, and `rooftop-solar-financing-roof-repair`'s detours at 24h200m/48h200m precede rows up to 72h10m. About 13 of the 134 detours are mid-timeline after sorting; the rest are trailing. A strategy that drops trailing content by source order may still see interleaved detours at runtime.
4. **No near-duplicate or confusable relevant pages.** There are no pairs of pages that are topically close but must be separated, no repeated visits to the same URL with different titles that I found, and no cross-group pages that share strong terms. The generated pages differ only by a numeric seed, so the only discrimination signal is the domain keyword in the URL/title.

---

## 3. Template families

### Family A: generated domain template (96 scenarios)

As described above: 8 domain templates × 12 seeds, 5 rows each, one group, one trailing distractor, `example.com` pages, Wikipedia detour. This family is 80.7% of scenarios and 66.8% of rows. It tests whether the scorer can group four pages whose distinguishing token is the domain keyword, while rejecting a trailing unrelated Wikipedia page. It does not test multi-group decisions, interleaving, near-miss distractors, or realistic page diversity.

### Family B: single-group explicit scenarios (7)

`multi-day-research` (3 rows), `shopping-comparison` (5 rows, one near-miss detour), `troubleshooting-python` (3 rows, no detour), `travel-itinerary` (5 rows, one near-miss detour), `academic-research` (4 rows, no detour), `community-college-transfer` (7 rows, one near-miss detour), and `quiet-keyboard` (6 rows, one unrelated detour). These test basic grouping but not separation of multiple intents. Several are very small: `multi-day-research` and `troubleshooting-python` have only three rows.

### Family C: blocked multi-group scenarios (13)

These 13 scenarios have source arrays that place each group's rows consecutively, so the grouping task is closer to "separate consecutive blocks" than to interleaving:

`sqlite-debugging` (one label but `expectedGroupCount: 3`; see section 4), `rooftop-solar` (solar rows 1-8, roof rows 9-12), `battery-degradation` (initial rows 1-4, revised rows 5-9), `japan-trip` (visa 1-4, flight 5-8, rail 9-12), `hearing-accessible` (venue 1-4, policy 5-8), `home-router` (DNS 1-6, Wi-Fi 7-12, abandoned 13-15), `open-source-license` (project 1-6, dataset 7-10), `archival-newspaper` (birth 1-4, death 5-7, archive 8-10), `used-bicycle` (frame 1-4, repair 5-7, inspection 8-10, commute 11-13), `school-garden` (drip 1-4, rainwater 5-8, mulch 9-13, seasonal 14-17), `numerical-solver` (step 1-5, boundary 6-10), `accessible-museum` (transit 1-4, accessibility 5-8, tickets 9-12), and `aerobrew` (manual 1-4, recall 5-8, forum 9-12).

"Blocked" here means blocked in the fixture/source order. Runtime order is a separate question: `day.mjs:34` sorts by time, and a few source-blocked scenarios have out-of-order offsets that make them interleaved at execution time (see Limitations, especially `rooftop-solar` and `home-router`). The family split below is by fixture construction, not by effective execution order.

### Family D: genuinely interleaved multi-group cases (3)

- `python-memory-leak-hosting` (`eval/scenarios.mjs:107-116`): memory rows at offsets 0, 4, 8, 12 minutes and hosting rows at 2, 6, 10 minutes — true alternation.
- `citation-managers-collaborative-screening-dedup` (`eval/scenarios.mjs:315-334`): dedup rows at 7-10 and 15, screening rows at 11-14, so the dedup group is split in time by the screening block.
- `interleaved-hosting` (`eval/scenarios.mjs:29-37`): static rows at offsets 0, 10, 20 and hosting rows at 5, 15, 25, so the effective order is static→hosting→static→hosting→static→hosting, with the Sourdough detour at 30.

These three are the only interleaved cases inside the 119. The related `eval/grouping.mjs` fixture (`:11-16`) has the same time pattern — static at 0/10/20, hosting at 5/15, Sourdough at 30 — although its source array is blocked; it is a runtime fixture outside the 119 and illustrates why fixture order and execution order can diverge.

### Family E: synthetic product and archival narratives (2)

- `aerobrew-3000-...` uses `aerobrew.example` manuals/parts/recall pages and a fictional appliance, but two CPSC recall rows use the real `cpsc.gov` domain (`eval/scenarios.mjs:342-343`); the other two recall rows (344-345) use `aerobrew.example`, and the forum rows (346-349) use Reddit, iFixit, DIY, and AppliancePartsPros.
- `archival-newspaper-conflicting-dates-family-history` uses real archive domains (`newspapers.com`, `chroniclingamerica.loc.gov`, `findagrave.com`, `ancestry.com`, `loc.gov`) and a fictional person/"John Doe" with a birth date, death date, and obituary (`eval/scenarios.mjs:221-234`). Only the Find a Grave row says "(synthetic)" (line 226); the other rows do not carry a synthetic marker.

These two are the most narrative and realistic, but they also show the inconsistency in synthetic marking discussed in section 5. Family E is a cross-cutting theme, not a separate partition: `aerobrew` and `archival-newspaper` also appear in Family C.

---

## 4. Ambiguous and inconsistent labels

Labels are free strings used as grouping keys. `eval/runner.mjs:45-63` treats a row as a detour when `expectedGroup == null` or `detour` is true; otherwise it checks that the row is in a non-loose group, that each expected group maps to exactly one output group, and that no output group contains two expected groups (lines 66-94). The scorer never compares output group names to `expectedGroup`, and `expectedGroup` is scenario-local. This makes labels flexible but semantically unmanaged.

### Concrete label problems

1. **`sqlite-debugging` — comment/labels/count disagree.** The comment at `eval/scenarios.mjs:9` says "2 groups (wal/isolation vs forum/python), wikipedia detour," but lines 11-14 all use the single label `'sqlite'`, and line 16 passes `expectedGroupCount = 3`. The comment, the labels, and the count all disagree; the intended count may be 2 rather than 3. This is a fixture ambiguity, not only a scorer gap: the runner cannot reward separating WAL/isolation from forum/python because all four rows carry one expected label. The main runner computes `groupCountOk` at line 100 but does not include it in the `pass` expression at line 101, so the mismatch is not caught. The recorded `eval/current-result.json` shows the consequence: `sqlite-debugging` has `fragmented: 1` but `pass: true` (`:5-22`), and `quiet-keyboard` likewise has `fragmented: 1` and `pass: true` (`:23-40`). Note that `current-result.json` is stale (104 scenarios, 5 failures), so this is recorded evidence from an older run, not a current 119-case score. `eval/runner-heldout.mjs` cannot evaluate this scenario: its line 8 imports `./heldout.mjs`, not `./scenarios.mjs`, and its line 25 count check only applies to the single-label `heldout.mjs` fixtures (line 6 sets `expectedGroupCount: 1` for every heldout scenario). Adding a multi-group held-out suite remains a valid recommendation; the current heldout runner simply cannot test multi-group separation.

2. **Covidence deduplication labeled `screening`** (`eval/scenarios.mjs:315-334`). Other deduplication pages are labeled `'dedup'`: Zotero duplicate items (line 322), Mendeley deduplication guide (line 323), EndNote duplicate finder (line 324), CrossRef DOI matching (line 325), and Zotero library merge (line 330). Covidence "automatic deduplication" (line 329) is labeled `'screening'`. Same concept, two labels. The dataset's `dedup`/`screening` boundary is therefore inconsistent at the exact concept the scenario name advertises.

3. **Appliance parts store labeled `forum`** (`eval/scenarios.mjs:337-353`). The AeroBrew rows at lines 346-349 are Reddit, iFixit, DIY forum, and `appliancepartspros.com/aerobrew-3000-blower-motor` ("parts sourcing for repair"). The last is a commercial parts retailer, not a forum. The `'forum'` group therefore mixes community content with a parts vendor. If the intended group is "repair/parts," the label should say so; if it is strictly forum, the row is mislabeled.

4. **Census search page labeled `birth-date`** (`eval/scenarios.mjs:221-234`). The 1880 U.S. Federal Census search page (line 229, "census index methodology") is labeled `'birth-date'` alongside actual records (1880 enumeration notice, birth announcement, 1850 household listing). The Chronicling America collection guide and Newspapers.com search tips (lines 230-231) are labeled `'newspaper-archive'`. The boundary between "record about the person" and "archive/search methodology" is not consistent: a census index methodology page is as much an archive/method page as the collection guide, yet it is in the birth-date group.

5. **Room booking guide labeled `policy`** (`eval/scenarios.mjs:170-181`). The "Student event room booking guide" (line 178, "booking process") is labeled `'policy'` with the accessibility policy/interpreting/captioning pages (lines 175-177). Booking logistics is not an accessibility policy. Meanwhile `'venue'` includes "Assistive listening systems" and "Quiet rooms and sensory spaces" (lines 173-174), which are accommodation/policy content. The venue/policy split cuts across content type rather than a clean distinction.

6. **Accessibility accommodation labeled `tickets`** (`eval/scenarios.mjs:296-312`). "Accessibility accommodations for ticketed exhibition" (line 307, "companion tickets and priority entry") is labeled `'tickets'`, while the museum's general accessibility pages (lines 301-304) are labeled `'accessibility'`. The page is both; the dataset forces it into tickets. This is a legitimate ambiguity, not a clear error, but it shows the labels encode the decision the annotator chose rather than a stable topic ontology.

7. **Abandoned fixes labeled by outcome, not topic** (`eval/scenarios.mjs:184-202`). The Reddit rows "Rebooted modem, no change (abandoned)" (line 197), "Factory reset router (abandoned)" (line 198), and "Firmware update then rollback (abandoned)" (line 199) are labeled `'abandoned-fixes'`, while DNS pages are `'dns'` and Wi-Fi pages are `'wifi'`. The first post is about router DNS not resolving, so it could be DNS; the label encodes the fact that the fix was abandoned, not the subject. This is a different labeling ontology from the domain-labeled scenarios.

8. **Scholarships folded into `transfer`** (`eval/scenarios.mjs:96-104`). `community-college-transfer` labels transfer agreements, pathways, prerequisite equivalencies, Cal State requirements, and both scholarship items (CSUN deadlines, line 100, and College Board finder, line 102) with the single label `'transfer'`, and expects one group (`expectedGroupCount: 1`, line 104). The scenario description itself says "compare transfer pathways, prerequisite equivalencies, scholarship deadlines," so the grouping is intentional. But scholarships are a distinct decision from transfer articulation; the single label overgeneralizes and the count of 1 removes any chance to test whether the scorer should split them.

9. **Solar/roof boundary is genuinely fuzzy** (`eval/scenarios.mjs:119-134`). Solar installer reviews (line 124), Tesla Solar panels/equipment quote (line 125), and Enphase/SunPower warranty rows (lines 126-127) are `'solar'`; Angie's List roof repair, Home Advisor roof leak, GAF shingles, and Owens Corning roofing are `'roof'`. Solar mounting often involves roof work, and installer reviews may discuss roof penetration/warranties. The dataset asserts a clean split, but the content overlap is real. This is a labeling-guideline gap, not necessarily a wrong label.

10. **Label semantics differ across scenarios.** The same conceptual axis is labeled differently: task domains (`visa`/`flight`/`rail`), techniques (`drip-irrigation`/`rainwater-harvesting`/`mulching`/`seasonal-restrictions`), document/source types (`manual`/`recall`/`forum`), evidence stance (`initial-hypothesis`/`revised-hypothesis`), and outcome (`abandoned-fixes`). Because the runner uses labels only as within-scenario keys, this does not affect the current pass/fail logic, but it makes cross-scenario aggregation, label-based error analysis, and any future label-leakage check unreliable. The 96 generated labels (`react`, `python`, `docker`, etc.) are a fourth, purely topic-keyword style.

### ExpectedGroupCount enforcement gap

`eval/runner.mjs:100` computes `groupCountOk`, but `eval/runner.mjs:101` defines `pass` using only `missing`, `looseRelevant`, `contaminated`, and `falseMerge`. `fragmented` is computed at lines 78-79 but is also absent from `pass`. Consequently:

- A scenario with `expectedGroupCount: 3` but one actual group can pass if no other failure is present.
- A scenario whose one expected group is split across multiple output groups can pass if those groups do not contain two different expected labels (fragmentation is reported but not fatal).
- `fragmented` is counted per expected group (line 79), but a group split into three output groups still counts as one fragmented expected group, not three.

The recorded `eval/current-result.json` demonstrates this for `sqlite-debugging` and `quiet-keyboard`: both have `fragmented: 1` and `pass: true` (`:5-22`, `:23-40`). `sqlite-debugging` also carries `expectedGroupCount: 3`, so it passes with a count mismatch that the primary scorer ignores. The file is stale at 104 scenarios and 5 failures (`:2`), so it is evidence of the scorer's behavior, not a current 119-case result.

`eval/runner-heldout.mjs:25` does enforce `expectedGroupCount`, but its line 8 imports `./heldout.mjs`, not `./scenarios.mjs`, and `eval/heldout.mjs:6` sets `expectedGroupCount: 1` for every scenario. The heldout runner therefore cannot exercise multi-group count enforcement at all: it can only run the 25 single-label heldout fixtures, not the 119-case set. The result is that the 119-case set's multi-group expectations are largely unenforced by the primary scorer.

---

## 5. Synthetic realism and provenance

The dataset is synthetic by construction: rows are fabricated URLs/titles/descriptions and fixed offsets, and the runner uses a fixed clock (`eval/runner.mjs:21`). But synthetic status is not consistently marked in the data.

### Clearly synthetic rows

- The 96 generated scenarios use `https://example.com/...` (`eval/scenarios.mjs:52`) and titles like `React 0 source 0`; these are unmistakable placeholders.
- `aerobrew-3000-...` uses `https://www.aerobrew.example/...` for its manuals (lines 338-341) and two recall pages (344-345); the `.example` TLD is reserved and clearly synthetic.
- `home-router-outage-dns-vs-wifi` uses `https://www.isp.example/support/dns-outage` (line 188), clearly synthetic.
- `archival-newspaper-...` marks its Find a Grave row "(synthetic)" (line 226), but not the other rows.

### Real-domain / real-brand rows without a synthetic marker

Most explicit scenarios use real-looking domains, real organizations, and real product/company names. Examples:

- Rooftop solar: EnergySage, DSIRE, SEIA, energy.gov, SolarReviews, Tesla, Enphase, SunPower, Angie's List, HomeAdvisor, GAF, Owens Corning (`eval/scenarios.mjs:120-131`).
- Battery degradation: nature.com, ACS, arXiv, ScienceDirect, RSC, Science, OSTI (`eval/scenarios.mjs:138-146`).
- Japan trip: mofa.go.jp, japan.travel, ANA, JAL, Skyscanner, Google Flights, JR Pass sites, Japan Guide, Seat61 (`eval/scenarios.mjs:153-164`).
- Home router: Cloudflare, Google, Super User, TP-Link, MetaGeek, NetSpot, ExtremeTech, How-To Geek, Wi-Fi Alliance, SmallNetBuilder, Reddit (`eval/scenarios.mjs:185-199`).
- Open-source licenses: opensource.org, choosealicense.com, apache.org, Creative Commons, Open Data Commons, Kaggle, TL;DR Legal (`eval/scenarios.mjs:206-215`).
- Citation managers: Zotero, Mendeley, EndNote, CrossRef, Rayyan, Covidence (`eval/scenarios.mjs:316-330`).
- Used bicycle: BikeCalc, REI, BikeForums, Sheldon Brown, Park Tool, BikeRadar, ConsumerAffairs, NYC DOT, Transportation Alternatives, Reddit (`eval/scenarios.mjs:238-250`).
- School garden: EPA, DripWorks, extension.org, Rain Barrel Guide, Gardeners.com, PermaCulture News, RHS, Almanac, Garden.org, and a `.gov` water district/city (`eval/scenarios.mjs:257-272`).
- Numerical solver: SciPy, Wikipedia, Math StackExchange, MATLAB, SciComp StackExchange, FEniCS, COMSOL, ScienceDirect (`eval/scenarios.mjs:280-292`).
- Accessible museum: CityTransit, museum.org, and university-hosted pages (`eval/scenarios.mjs:297-311`).
- Community college: ASSIST, SMC, CSUN, Cal State, College Board (`eval/scenarios.mjs:97-103`).

These are synthetic *visits* (fabricated events), but they are not marked as such row-by-row. A consumer who sees `https://www.tesla.com/solar` or `https://www.nature.com/articles/...` cannot tell from the row data that the visit is fabricated. The dataset has no `synthetic`, `source`, `provenance`, `annotator`, or `realUser` field. The `S` helper returns only `url`, `title`, `description`, `timeOffset`, `expectedGroup`, and `detour` (`eval/scenarios.mjs:2`). The only synthetic signals are URL patterns (`example.com`, `.example`, one "(synthetic)" title) and comments.

This matters for the task's constraint: synthetic visits must be clearly synthetic and must not be presented as real user histories. The dataset as a whole is synthetic, and this audit does not claim otherwise, but many individual rows look like real browsing history. The realistic mix is useful for testing embedding/grouping robustness, but it weakens provenance and could mislead reuse. A minimal fix would be a global `synthetic: true` manifest or a per-row `synthetic` flag, plus clear separation of clearly synthetic placeholder rows from realistic-looking simulated rows.

### Other realism issues

- **Fictional product on a real agency domain.** The AeroBrew CPSC recall rows use `cpsc.gov` for a nonexistent product (`eval/scenarios.mjs:342-343`); the other recall rows use `aerobrew.example` (344-345). The product is fictional; the agency domain is real. This is a plausible-looking but fabricated regulatory record.
- **Fictional person on real archive domains.** The archival scenario invents a birth/death/obituary narrative and uses real newspaper/archive domains (`eval/scenarios.mjs:222-231`). Only one row is marked synthetic. The "without using actual personal data" comment (line 220) is good, but the synthetic person's details are still presented in a realistic archive format.
- **Placeholder domains that are not obviously synthetic.** `university.edu`, `citytransit.gov`, `waterdistrict.gov`, and `city.gov` (`eval/scenarios.mjs:171-178, 269-272, 297-300`) look like real institutions/governments. `.gov` and `.edu` are real TLDs; the generic names make them ambiguous. By contrast, `example.com` and `.example` are unambiguous.
- **Time realism.** Offsets are multiples of 5 minutes, often 60 minutes/day. Some scenarios span 24 hours or more (e.g., rooftop rows up to `M*60*24*3`, line 127), but `multi-day-research` only spans 24 hours: offsets 0, `M*5`, and `M*60*24` (lines 61-63). Its name says "multi-day," but the last row is exactly 24 hours after the first, not a second full day. The fixed clock is `2026-12-19T10:00:00Z` (`eval/runner.mjs:21`), so all dates are synthetic and relative to that clock.
- **No real-user claim is made in the data, but the documentation is mixed.** `FCC-BENCHMARK-REPORT.md:61` says "Synthetic scenarios, not real-user sessions. Real-user accuracy unverified." That is the right caveat, but it is documentation-level, not per-row. `OVERNIGHT-STATUS.md:23` also records that real-browser verification is a blocker. The audit should therefore describe the 119 cases as synthetic fixtures, not as evidence about real users.

---

## 6. Additional dataset/scorer limitations

1. **No train/test separation inside the 119.** The 96 generated scenarios reuse the same 8 domains and 12 numeric seeds; the explicit scenarios reuse stock distractors and several real domains. There is no held-out split in `eval/scenarios.mjs`. `eval/heldout.mjs` is a separate 25-scenario file, but it is not part of the 119 and uses a different, even more templated structure (20 of 25 scenarios have exactly 3 rows — lines 12, 13, and 15-32; 4 have 4 rows — lines 9-11 and 14; 1 has 5 rows — line 8; all non-detour rows use the literal label `'heldout'`; all have `expectedGroupCount: 1` via line 6; only 3 detours total, at lines 8, 9, and 28). It cannot test multi-group separation. Moreover, `eval/runner-heldout.mjs:8` imports `./heldout.mjs`, not `./scenarios.mjs`, so that runner cannot evaluate the 119-case set without modification; its count check (line 25) only applies to the single-label heldout fixtures. A multi-group held-out suite with non-`'heldout'` labels and varied expected counts would be needed to test merge/fragmentation on held-out data.
2. **Duplicate content across scenarios.** The 119 includes repeated pages across scenarios in some cases (e.g., the stock distractors, and some real-domain pages such as JR Pass and Python docs appear in related scenarios). The scorer matches by `pageTitle` (`eval/runner.mjs:44,71,87`), not URL, so within a scenario duplicate titles would be a scoring hazard; the current 119 appears to avoid exact duplicate titles within a scenario, but the title-based lookup is brittle and would conflate same-titled pages if added.
3. **Expected group counts are mostly 1 in the generated family.** 96 generated scenarios have `expectedGroupCount: 1` with one label. The explicit set has 2-group, 3-group, and 4-group cases, but the main runner does not enforce the count. The dataset therefore contains multi-group intent that the primary scorer may not penalize.
4. **No negative/ambiguous controls.** There are no cases where two pages should be in the same group despite different domains, no cases where a page should be loose despite being topically relevant (e.g., a search result that is not a source), and no cases testing near-duplicate detection within a group. The dataset is positive-heavy: most rows are intended relevant, and detours are a small minority.
5. **Fixed clock and synthetic dates.** All scenarios run against `2026-12-19T10:00:00Z` (`eval/runner.mjs:21`). This is good for reproducibility but means the dataset cannot test real-world date/day-boundary behavior beyond the constructed offsets. `eval/multiday.mjs` tests `dayKey` separately with 2026-12-19/20, not the 119 cases.
6. **Documentation/result staleness.** `eval/current-result.json` reports `"total": 104` and five failing scenarios (`multi-day-research`, `shopping-comparison`, `troubleshooting-python`, `travel-itinerary`, `academic-research`), while the current `eval/scenarios.mjs` has 119 scenarios. The result snapshot predates the later scenario additions and should not be treated as a current score. `OVERNIGHT-STATUS.md:17-18` documents the same 104/5 state. The same file shows the fragmentation gap directly: `sqlite-debugging` and `quiet-keyboard` pass with `fragmented: 1`. Any quality claim based on those files is stale relative to the 119-case set.
7. **The 15 case commits.** Git history shows 15 sequential "Thread sprint: case-XX" commits after the audit commit (`.git/logs/HEAD` lines 41-56). The current 119-case set includes the later explicit scenarios; the rapid commit series is consistent with incremental fixture addition rather than a designed balanced split. This is context for why template families and stock distractors dominate, but it is not itself a measurement.

---

## 7. Concrete examples worth preserving

- **Template repetition:** `react-research-0` through `react-research-11` differ only in `g` and the resulting numbers; all have four `example.com` pages and one `Unrelated wiki <g>` detour (`eval/scenarios.mjs:40-56`). The same is true for the other seven domains.
- **Distractor repetition:** `Sourdough` appears at lines 25, 36, 115, 132, 147, 165, 179, 200, 216, 232, 251, 274, 290, 309, 331, and 350. `Homemade Pizza` appears at lines 133, 148, 166, 180, 201, 217, 233, 252, 273, 291, 310, 332, and 351.
- **Trailing in fixture order:** in `rooftop-solar-financing-roof-repair` (lines 119-134), the two distractions are the final rows (132-133); in `school-garden-...` (lines 256-276), the three distractions are the final rows (273-275). In source order no scenario has a distraction before a relevant row. After time sorting, however, a minority of detours (about 13 of 134) fall before later relevant rows, so "trailing" describes fixture order rather than the effective browsing timeline.
- **Label inconsistency:** `citation-managers` line 329 labels Covidence dedup as `screening`, while lines 322-325 and 330 label equivalent dedup work as `dedup`.
- **Count/label mismatch:** `sqlite-debugging` lines 11-14 use one label `sqlite`, the line 9 comment says 2 groups, and line 16 asks for 3 groups.
- **Synthetic/real mix:** `aerobrew` lines 338-341 and 344-345 use `aerobrew.example`, lines 342-343 use `cpsc.gov`, and lines 346-349 use Reddit/iFixit/DIY/AppliancePartsPros; `archival-newspaper` lines 222-231 use real newspaper/archive domains, with only line 226 marked "(synthetic)".
- **Interleaving:** `python-memory-leak-hosting` (lines 107-116) alternates memory/hosting at 0/4/8/12 and 2/6/10; `citation-managers...` (lines 315-334) places dedup at 7-10 and 15 around a screening block at 11-14; and `interleaved-hosting` (lines 29-37) places static at 0/10/20 around hosting at 5/15/25. `eval/grouping.mjs:11-16` uses the same static/hosting time pattern outside the 119.

---

## 8. Recommendations (not applied)

These are audit recommendations only; no files were changed.

1. **Add provenance metadata.** Include a dataset-level `synthetic: true` and per-row `source`/`provenance` (or at least a clear `synthetic` flag) so realistic-looking domains cannot be mistaken for real histories. Keep `example.com`/`.example` rows as an explicit "clearly synthetic" tier and label the realistic-looking simulated rows as such.
2. **Diversify distractors.** Add many more unique distractor URLs/titles, including near-miss same-topic pages, topically similar but out-of-scope pages, and pages that share entities/terms with the target. Replace the 12 `Unrelated<g>` URLs and the Sourdough/Pizza/Sports stock with a larger generated pool. Ensure at least some distractors are early and interleaved, not only trailing.
3. **Add interleaving and confusable controls.** Increase the number of true multi-group interleaved scenarios beyond the three current cases (`python-memory-leak-hosting`, `citation-managers...`, and `interleaved-hosting`), and add same-topic cross-group pairs, repeated visits with variant URLs/titles, and near-duplicate pages within a group. Keep `eval/grouping.mjs`'s interleaved pattern as a regression fixture, but do not treat source order as execution order.
4. **Define a label ontology and enforce it.** Use a controlled vocabulary per scenario (or a global one) and document whether labels mean topic, task, source type, evidence stance, or outcome. Resolve `sqlite-debugging` (comment 2 groups vs. one label vs. count 3), the Covidence dedup/screening inconsistency, the parts-store-as-forum row, the census search page as birth-date, the booking guide as policy, and the accessibility accommodation as tickets. Decide whether scholarships belong with transfer pathways or form their own group.
5. **Fix the scorer gate.** Include `fragmented === 0` and `expectedGroupCount` (when not null) in the primary runner's `pass` condition, or document explicitly why they are advisory. Add a separate held-out multi-group suite with non-`'heldout'` labels and varied expected group counts so the held-out runner can test merge/fragmentation; note that `eval/runner-heldout.mjs:8` currently imports `./heldout.mjs` only, so it cannot run the 119-case multi-group scenarios without modification. Fix the stale `current-result.json` or regenerate it from the 119-case set.
6. **Reduce template dominance.** Keep the 96 generated cases only if they are intentionally a smoke/regression template; otherwise replace most of them with varied scenarios. Report metrics separately for generated vs. explicit and for single-group vs. multi-group/interleaved cases, so a high aggregate score is not driven by the template family.
7. **Clarify synthetic status in documentation.** State that all 119 are synthetic fixtures, that real domains/brands are used as simulated content, and that no row is a real user history. Keep the existing caveat in `FCC-BENCHMARK-REPORT.md:61` but make it machine-readable and per-tier.

---

## 9. Limitations of this audit

- This is a static source audit. I did not run the scorer on the current 119-case set, so I am not asserting current pass/fail rates. The recorded `eval/current-result.json` is for 104 scenarios and is stale.
- Label appropriateness is a judgment call. I identify internal inconsistencies and content/boundary ambiguities; I do not claim a single ground-truth ontology. Some rows I flag as ambiguous may be intentional under the dataset's decision model.
- The Family C/D split is by fixture/source order, not runtime order. `day.mjs:34` sorts events by time, and `rooftop-solar` (roof rows at 4h/24h2h/48h15m/72h10m against solar rows at 0/6h/24h/24h30m/48h/48h45m/48h90m/72h) and `home-router` (abandoned rows at 5m/15m/35m against DNS at 0-20m and Wi-Fi at 25-50m) are source-blocked but time-interleaved. If classification used runtime order, they would belong in Family D, making D=5 and C=11. The audit reports 13/3 because this audit defines the blocked/interleaved split by fixture construction; the runtime-order ambiguity is a real limitation of that taxonomy.
- The heldout runner scope: `eval/runner-heldout.mjs:8` imports `./heldout.mjs`, not `./scenarios.mjs`, so its count enforcement applies only to the 25 single-label heldout fixtures (line 6 sets `expectedGroupCount: 1`). It cannot test multi-group separation from the 119-case set.
- The audit covers `eval/scenarios.mjs`, `eval/heldout.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, and the named documentation. It does not audit every regression script or the core grouping implementation; those are out of scope for this dataset-quality review.
- Git history was inspected only for commit context; the case commits' individual diffs were not exhaustively replayed. The 119 count and row arithmetic are from the current `eval/scenarios.mjs` source.
- No real-user or browser data was used or claimed. All described visits are synthetic fixtures; the audit itself does not assert that any explicit-scenario page content is real.
