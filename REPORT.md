# LevelLoop technical report

## Evidence and intended use

A survey team or student reviewing a field book can ask two different questions. Is there a disagreement on a loop? Could an error on a particular row ever cause one? [NOAA Manual NOS NGS 3, section 3, p. 3-66](https://www.ngs.noaa.gov/pub/corbin/precise%20leveling%20materials/precise-leveling-workshop/Manuals/Geodetic_Leveling_NOS_NGS_3.pdf#page=132) describes checking forward and backward runs and deciding when to relevel. [GNU Gama, chapter 5](https://www.gnu.org/software/gama/manual/gama.pdf#page=41) documents general network adjustment and residual analysis.

This implementation combines a local one-dimensional adjustment, the exact set of uncheckable rows, single-error ambiguity groups and a one-run coverage optimization. It does not implement a survey order, official rejection procedure, gravity correction or general geodetic package. No commercial comparisons or user trials were conducted. Usefulness for field planning beyond teaching and preliminary review is a hypothesis.

## Measurement facts and provenance

The [NOAA NGS project archive](https://ngs.noaa.gov/datasheets/leveling-projects/index.html) supplies line files and project summaries. The observations were collected by the agencies listed below. The CSV extracts assign row IDs by file order, retain the two local station identifiers and convert the recorded elevation difference from metres to mm and run length from kilometres to metres. Every row has an empty rejection flag and the expected units. No correction fields are applied. An empty flag is not a quality guarantee.

| Project and original input | Agency and region | Rows | Stations |
|---|---|---:|---:|
| [L18355](https://ngs.noaa.gov/datasheets/leveling-projects/data/lines/L18355_line.geojson) | Park Aerial Surveys Incorporated, Kentucky, 1960 | 73 | 54 |
| [L24718/51](https://ngs.noaa.gov/datasheets/leveling-projects/data/lines/L24718_51_line.geojson) | Florida Department of Natural Resources, Florida, 1982 | 41 | 22 |

Only numerical observations and identifiers were extracted. Personnel, geometry, maps and logos are excluded. Source credit follows the [NOAA National Ocean Service guidance](https://oceanservice.noaa.gov/about/faq.html). No agency endorsement is implied. The simulated errors and field plans are original analyses. For an optional online regeneration run the following. The script stops on a changed SHA-256 or loss of precision.

```sh
mkdir fresh-data
python3 -I -B prepare.py fresh-data
cmp examples/river.csv fresh-data/river.csv
cmp examples/keys.csv fresh-data/keys.csv
```

## Architecture and assumptions

**network.mjs** parses a connected multigraph. Rows are oriented for signed rise, undirected for walking. Removing one row and traversing from the datum gives the affected side of a bridge. A shift of that entire side fits any error on the bridge with unchanged residuals. Two opposite runs are separate edges. Their errors may share a systematic component in practice.

**adjust.mjs** fixes the first station by ASCII ID at zero. For an observation of length m metres, assume variance m/1000 in square millimetres, independent across observations. Minimize the sum of squared height-difference residuals divided by these variances. These weights are a modelling choice. Multiplying all variances by the same factor leaves heights and bridge coverage unchanged, while changing standard errors and normalized discrepancies.

A conventional anchored normal equation in station coordinates lost 2.78 mm on an intentionally inconsistent 200-station ring with a 100,000 to 1 length ratio. Instead, form a minimum-length spanning tree. The unknowns are corrections to tree rises in units of their assumed standard deviations. The initial station heights are sums along tree paths. In the whitened design X, tree rows form a signed identity. A chord row contains signed ratios of each path edge's standard deviation to the chord's. The minimum tree property bounds these coefficients by one. Thus the smallest eigenvalue of the normal matrix is at least one. Cholesky solves give the corrections and the covariance C of relative heights. The extreme ring now has maximum omitted-gap error below 0.000016 mm in this environment. This is a regression case, not a universal error bound.

For fitted residual e (observed minus fitted) and hat matrix H of the whitened fit, redundancy r is 1 minus the corresponding diagonal of H. When small, compute it from the squared norm of the corresponding column of I−H, an orthogonal projector. For non-bridges the omitted gap is e/r and z is e divided by the product of the observation standard deviation and √r. The z score assumes the stated variance is known. No automatic rejection threshold or significance claim is made. Bridges have zero residual by construction, with undefined omitted gap and z.

**groups.mjs** removes each checkable row and finds newly formed bridges by depth-first search. A pair forming a two-edge cut has single-error residual signatures equal up to sign. Shifting one side of the cut can absorb an appropriate signed combination of the two errors. Conversely, if removing the pair leaves the graph connected, the remaining observations force any such shift to be constant. This distinction is structural. Multiple errors can still mask one another. R002, R003 and R004 share the largest absolute z in Kentucky, about 4.794. Choosing just one would be unjustified.

**Design.** One additional independent observation between two existing endpoints restores a check for precisely the original bridges separating them. Any route between those endpoints has to traverse each such bridge. A shortest path therefore suffices. Dijkstra searches use integer metres and treat both directions as accessible. Among pairs within budget choose the largest number of newly checked rows, then the shortest route and then the first sorted ID pair. Zero gain produces no recommendation. The path is a route description only. The observation adds one equation, even across many sections.

For a proposed endpoint contrast vector a and new variance v, predicted gap variance is v + aᵀCa. Forecast covariance is C − CaaᵀC/(v + aᵀCa). The Kentucky example gives 3.394 mm gap standard error. A 25 mm fault on R027 would shift the expected gap by about 7.37 standard errors if the new run were independent and unbiased. This forecast is conditional. The new measurement has not been made.

## Results and counterexamples

For each case every rule sees the same network, one additional run and the same one-way budget. Residual and individual-length rules repeat one affordable existing section. The farthest-pair rule uses the full candidate set and spends as much of the allowance as possible on a shortest path. Ties use source order for section rules and sorted IDs for pairs. The score is the count of formerly blind observations gaining a check. No monetary objective is inferred.

| Network | Budget km | Largest residual | Longest section | Farthest pair | Optimized | Used m |
|---|---:|---:|---:|---:|---:|---:|
| river | 0 | 0 | 0 | 0 | 0 | 0 |
| river | 1 | 0 | 0 | 0 | 1 | 100 |
| river | 3 | 0 | 1 | 2 | 2 | 2030 |
| river | 6 | 0 | 1 | 4 | 5 | 5760 |
| river | 12 | 0 | 1 | 5 | 9 | 11650 |
| keys | 0 | 0 | 0 | 0 | 0 | 0 |
| keys | 1 | 0 | 1 | 0 | 1 | 1000 |
| keys | 3 | 0 | 1 | 0 | 1 | 1000 |
| keys | 6 | 0 | 1 | 1 | 1 | 1000 |
| keys | 12 | 0 | 1 | 1 | 1 | 1000 |

The Florida network has just one bridge. Repeating its longest section already attains the optimum at 1 km. Kentucky at 6 km gains five checks, compared with four for the farthest pair. All five new checks depend on the same closure. Neither archive supports unique single-error identification for any original observation. Repeating a high-residual row may help localize an existing discrepancy even if it adds no bridge coverage.

[Per-observation experiments](evidence/comparison.json) add 25 mm to one row at a time and refit, recalculating residuals from heights. On 33 of 114 trials the altered row still had absolute residual below 1 mm and **every** residual stayed unchanged within 0.000001 mm. These were exactly the 32 Kentucky and one Florida bridges. The threshold is an illustrative naive rule. These are deterministic perturbations of two historical networks, not estimates of field error rates. The experiment also compares the full response vectors for ambiguity and inserts a hypothetical reading 25 mm above prediction to verify the new gap calculation.

## Independent verification and resource budget

* [Reference results](evidence/oracle.json) use NumPy least squares on a whitened incidence matrix and refit after each deletion. The independent design enumerates 6,838 pairs across 252 networks, adding each candidate and removing original bridges to test connectivity. Seed 709137 produces 250 small networks, plus the two archives at five budgets each. All 260 comparisons passed. There were 2,278 deletion refits and 175 augmented fits. Maximum numerical discrepancy below 1e-9 mm. Nine deliberately wrong answers were rejected.
* Fourteen Node tests cover malformed, disconnected and reversed rows, parallel routes, budget limits, extreme sizes, a distinct chord and tampered exports. All 624 connected four-station multigraphs with up to two edges per pair were checked by independent single and double deletions.
* [Stress results](evidence/time.json) on Linux x64, AMD EPYC 9V74, Node 24.22.3, one logical CPU. Seed 932705, 180 stations, 500 observations, 45 bridges. Five trials in rotating order. Median full computation 54.832 ms and process peak 68,612 KiB. Design alone took 9.8143 ms on a built graph. The three baselines together took 21.194 ms with the adjusted rows supplied and Floyd–Warshall distances recomputed. Different preprocessing and distance methods preclude a speed ranking. Parsing, rendering and serialization were outside the timed sections.
* The dense fit and pair search target small field books. The bridge and two-edge cut scans take O(E(V+E)), the fit and design take O(V³ + EV²) with V stations and E rows. The app bounds both dimensions. No regional-scale or field-instrument integration test was conducted.
* Chromium checks on the /levelloop/ subpath cover reload, English and Chinese, keyboard navigation and focus, local imports, invalid budget recovery, small height spans, switching networks, simulation, three downloads against CLI bytes, request monitoring and asset hashes. Sizes are 1366×900, 390×844, 320×720 and 768×1024. These are emulated viewports. Physical phones and screen readers were not tested.

During product review the budget could disappear on import, five close heights could display the same tick, and a long list could require hundreds of Tab presses. Regression tests now exercise each condition. Remaining limitations include unmodelled correlation, historical station changes, route direction, access, terrain, return travel and unequal costs. A route that covers more rows may be inferior for precision or fault isolation.

## Reproduction

Use the versions in runtime.lock. Core functions and the sample need only Node. For the optional independent checks install the pinned Python packages into a virtual environment and place Chromium on PATH. Commands assume Linux with logical CPU 0 available.

```sh
node --test verify.mjs
node cli.mjs demo | cmp - evidence/demo.json
node benchmark.mjs | cmp - evidence/comparison.json
taskset -c 0 node benchmark.mjs --stress
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -B -I oracle.py
.venv/bin/python -B browser.py new-screenshots
python3 -I -B release.py LevelLoop.zip
```

Numerical libraries and timings can differ across machines. Compare with declared tolerances. The ZIP contains a manifest for `sha256sum -c MANIFEST.sha256` from the extracted LevelLoop directory. The static bundle is the ten files in the WEB list of release.py. Runtime dependencies use browser and Node built-ins only. Optional NumPy and Playwright dependencies are installed separately and retain their own licences.
