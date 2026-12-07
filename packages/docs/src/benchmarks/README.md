# Performance dashboard

The docs build emits `packages/docs/dist/site/benchmarks/index.html`, with
the compiled Vespoli UI stylesheet and markup rendered by the library's
actual primitives. The unified static site links to the dashboard from its
shared navigation. Framework filters use a same-origin script, so the page
needs no hydration or client dependency.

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

## Build the static documentation site

Run `npm run docs:site` from the clean checkout with both lockfile installs.
It refreshes measurements, runs the existing documentation generator, and
writes a standalone artifact under `packages/docs/dist/pages-*/`. Host the
artifact root to serve the documentation at `/docs/` and benchmarks at
`/docs/benchmarks/`. Pages and styles use relative URLs. The artifact
includes the rendered component catalog, generated Markdown references,
and compiled dashboard assets. It excludes the server build and the local
benchmark run archive.

### Private GitHub Pages

Select GitHub Actions as the Pages source and set visibility to Private.
Pages grants access to repository readers. For owner-only access, verify the
repository's effective read grants first.

Set the `VUI_DOCS_PAGES_URL` Actions variable to the exact HTTPS `html_url`
from the authenticated repository Pages API. Set `VUI_DOCS_BUILD_RUNNER` and
`VUI_DOCS_DEPLOY_RUNNER` to labels on separate, restricted self-hosted Linux
x64 runner pools with ephemeral workers and the GitHub CLI. The build pool
also requires Node 24 and Rust 1.100.1. Restrict the `github-pages`
environment to `main`.

A push to `main` runs verification. For promotion, a maintainer must verify the
private site and destination, effective reader grants (including inherited team
and organization access), and runner isolation. Record the verification by
manually dispatching the CI workflow from `main` with the reviewed full commit
SHA and the access verification checkbox selected. The dispatch records the
operator and inputs. The build and deploy jobs each require a private Pages
site at the configured URL. Deployment also requires the run to match current
`main`. The deployment environment links to `/docs/`. GitHub retains the
deployment artifact for one day.
