# Performance dashboard

The docs build emits `packages/docs/dist/site/benchmarks/index.html`, with
the compiled Vespoli UI stylesheet and markup rendered by the library's
actual primitives. The showcase links to the dashboard. Framework filters
use a same-origin script, so the page needs no hydration or client dependency.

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

The current competitive harness covers VUI, a raw HTML/CSS baseline,
Material UI, and Ant Design with comparable fixtures. Bootstrap CSS,
Radix Primitives, vanilla-extract, and StyleX have separately labeled
workloads. Add peers to the harness with equivalent Button, multi-surface,
and 200-row SSR fixtures to expand this same-run comparison. Browser and
app framework comparisons need separately matched fixtures. The page
shows coverage gaps instead of estimates.
