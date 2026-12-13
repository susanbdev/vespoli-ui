# Performance dashboard

The docs build emits `packages/docs/dist/site/benchmarks/index.html`, with
the compiled Vespoli UI stylesheet and markup rendered by the library's
actual primitives. The unified static site links to the dashboard from its
shared navigation. Framework filters use a same-origin script, so the page
needs no hydration or client dependency.

## Read the retained qualification

Every build includes the [200-service comparison](../benchmarks/evidence/qualification.json)
at /docs/benchmarks/#qualification. It preserves the competitive report and
browser samples for ccdc7c592621d20f812fbc738245da76f8da9073. The source
digest covers the original full refresh record. The smaller downloadable
extract has its own pinned digest in report.mjs. This run predates the package
rename. A fresh run cannot replace it. The older historical comparison,
current build and fixture-specific results are labeled separately.

## Update the measurements

Use the repository's Node 24 and Rust 1.100.1 baseline. Install the root
and benchmark workspace's locked dependencies using their existing lockfiles
before running the command from a clean, approved checkout:

```sh
npm run benchmarks:refresh
```

Run refresh in an owner-controlled checkout with its approved toolchain and
installed dependencies. Refresh verifies tracked files against the Git
commit, builds VUI, and checks the compiled asset manifest against the files
used by the harness. The harness returns its report directly to the docs
builder. Refresh checks the rendered output and saves the report with its
revision and build fingerprint to `packages/docs/dist/benchmarks-live.json`
for inspection.

Ordinary docs builds always measure the available compiled stylesheet, API
reference, and glyph assets. The comparison uses the hash-pinned historical
snapshot. Ordinary builds never import the saved refresh report.
`npm run docs:build -- --check` verifies an ordinary docs build. Refresh runs
its own drift check with the same in-memory measurements it rendered.

The retained component comparison, browser, edge, and agent evidence is
from V1 at `621deeff1f827636ccae0a2be6a75c0ae4a78bd8`. The emitted
dashboard keeps these records distinct from newly generated comparisons.
PR #7 provides the base/candidate size baseline for the change to
relative performance review.

The Chrome 158 framework evidence has the original source URL, Git blob ID,
operations, and all 213 keyed implementations. Columns report medians,
nearest-rank p95 for repeated samples, and sample counts. The dataset is
from an external published fixture and has no Vespoli UI entry. Verify
and record a new release as a unit when refreshing this dataset.

The current harness compares VUI, native HTML, Material UI and Ant Design.
React is external to size measurements. Browser bundles use production
esbuild, gzip level 9 and Brotli quality 11. Static CSS is counted alongside
JS. Both Vespoli workloads include the six shared foundations and ordered
component styles. Runtime styling code is included in JS. The separate style engine column
is a reference bundle and must not be added again.

For SSR each library renders the same native three-column table, 200 service
names and IDs and 200 status buttons. An untimed pass verifies every row,
label and button type before five warmups and 30 production server renders.
The median averages the two center samples. The p95 uses nearest rank.
The multi-surface samples have different feature sets. They are illustrative.
Bootstrap, Radix Tabs, a handwritten static class model and StyleX use distinct
workloads. The historical vanilla-extract identifier denotes the class map.
No vanilla-extract compiler ran. A local rendering result cannot establish
a universal ranking, network latency or hosted edge performance.

## Browser comparison

The same server fixture seeds a fresh Chromium document for each trial.
An in-memory route serves the production JS, markup and CSS. The browser
hydrates the original button, then a click changes the first service from
paused to active. The test fails on replacement, a recoverable React error,
or an unexpected control count or status. Four warmup rounds precede 20
measured rounds. The starting library rotates each round. Raw samples,
Chromium version, medians and nearest-rank p95 values are in the JSON.

First contentful paint includes these local responses. Hydration spans the
hydrate call to a layout effect. Update spans the click handler to that
effect, excluding input delay and presentation. These timings cannot measure
field INP or predict network performance. Compare within a single run on
an idle machine. Repeat before drawing conclusions about small differences.

## Build the static documentation site

Run `npm run docs:site` from the clean checkout with both lockfile installs.
It refreshes measurements, runs the existing documentation generator, and
writes a standalone artifact under `packages/docs/dist/pages-*/`. Host the
artifact root to serve the documentation at `/docs/` and benchmarks at
`/docs/benchmarks/`. Pages and styles use relative URLs. The artifact
includes the rendered component catalog, generated Markdown references,
and compiled dashboard assets. It excludes the server build and the local
benchmark run archive.

### GitHub Pages

The [documentation](https://susanbdev.github.io/vespoli-ui/docs/) and
[benchmarks](https://susanbdev.github.io/vespoli-ui/docs/benchmarks/) deploy
after successful main push CI. Retry the Documentation workflow on main to
rebuild the current verified revision. The build rechecks the source,
refreshes measurements, verifies accessibility and validates every file.
The deployment rechecks main and the public Pages destination, then compares
the live pages and benchmark JSON with the signed source build's manifest.
The [manifest](https://susanbdev.github.io/vespoli-ui/provenance.json)
identifies the deployed revision and file digests.
