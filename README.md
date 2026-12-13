# Vespoli UI

Build accessible React interfaces with native elements and ahead-of-time CSS.
Application code owns state, data and event handling. A Button renders one
button. A Dialog uses the native dialog element. You can use the components
without providers or a runtime styling engine.

## Try one component

Use Node 24, npm 11 and Rust 1.100.1 with Cargo in a clean checkout.
The commands below build a local archive. They require no publishing rights.

```sh
npm run check:dependencies
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm pack ./packages/ui --ignore-scripts --pack-destination dist
```

Install the resulting `dist/susanbdev-ui-1.0.0.tgz` by absolute path in an
ESM application with React and React DOM 18.3 or 19. Load the stylesheet
once. This example also works during server rendering.

```tsx
import "@susanbdev/ui/styles.css";
import { Button, Field, Input, Label } from "@susanbdev/ui";

export function Search() {
  return (
    <form method="get">
      <Field>
        <Label htmlFor="term">Search</Label>
        <Input id="term" name="q" type="search" />
      </Field>
      <Button type="submit">Find results</Button>
    </form>
  );
}
```

For granular CSS, first load the foundations from `@susanbdev/ui/manifest.json`
in order (reset, tokens, typography, grid, motion, utilities). Then load the
selected component's `cssDependencies` from the manifest's `components` array.
For example, `@susanbdev/ui/manifests/Button.json` also exposes this list under
`styles.cssDependencies`. Import `@susanbdev/ui/Button` for a single component.
The prebuilt CSS needs no Vespoli compiler. Keep event handlers, lifecycle
hooks, dialogs and canvas workers behind a client boundary in server-component
applications. The React 19 server export check covers static controls.
Test the routing and hydration behavior of your framework separately.

## Choose a package

| Package | Start here |
| --- | --- |
| [@susanbdev/ui](packages/ui/README.md) | Native controls, layout, styles and canvas |
| [@susanbdev/state](packages/state/README.md) | Request-scoped stores, selectors and indexed records |
| [@susanbdev/lifecycle](packages/lifecycle/README.md) | Paint, motion and operation hooks |
| [@susanbdev/data](packages/data/README.md) | Typed Fetch and TanStack Query integration |
| [@susanbdev/contracts](packages/contracts/README.md) | Schemas, OpenAPI and validation |
| [@susanbdev/styled](packages/styled/README.md) | Compile-time tags and design tokens |
| [@susanbdev/styled-compiler](packages/styled-compiler/README.md) | Vite and esbuild extraction |

All public imports use the directory under the @susanbdev scope. Preserve
subpaths when migrating, including Button, canvas, styles.css and records.
An archive built here does not establish npm availability. See the
[distribution and release guide](RELEASING.md).
[Build the docs](#documentation-site) to try eight recipes and browse component
imports, CSS and props. See [contributing](CONTRIBUTING.md) for local tests,
[security](SECURITY.md) for reporting and [notices](THIRD_PARTY.md) for licenses.

## Seven Architectural Laws

| Law | Guarantee | Enforcement |
| :--- | :--- | :--- |
| **1. Stateless `1-In -> 1-Out`** | `0` `useState`, `useReducer`, `useContext`, network calls, or timers inside `packages/ui`. Stateless controls support server rendering without providers. | `vui-compile audit` + AST gate |
| **2. Honest Native HTML** | `1` JSX tag = `1` semantic native HTML element (`Button` -> `<button>`, `Dialog` -> `<dialog>`, `Disclosure` -> `<details>`, `Table` -> `<table>`, `CanvasStage` -> `<canvas>`). | Static DOM + naming gate |
| **3. `0 B` Runtime Style Engine** | Colocated `styled.<tag>` and `css` templates erase at build time into modular `.scss` partials, `@layer` CSS bundles, and zero-dependency ESM modules. | `check-package.ts` (`styleRuntimeBytes == 0`) |
| **4. Strict `style-src 'self'` CSP** | `0` JSX or DOM inline `style` attributes and `0` `dangerouslySetInnerHTML` across all components and build outputs. | CSP + output scanner |
| **5. Zero Vector Markup & `OffscreenCanvas`** | `0` inline vector markup elements, `0` vector asset files, `< 2 KB` WOFF2 monochrome glyph subset, pure CSS geometric affordances, and `100,000+` point `OffscreenCanvas` ring buffers. Measure draw cadence with `npm run bench:canvas`. | Static asset + bundle gate |
| **6. 12-Column Structural CSS Grid** | 2D page structure uses `Container`, `Row`, and `Col` (`repeat(12, minmax(0, 1fr))` with `min-width: 0`); 1D `Stack` and `Toolbar` compose strictly inside grid tracks. | Layout & SCSS checks |
| **7. Conservation of UI Matter** | `0` standalone `<Spinner />` components. Loading states, dialogs, and inspectors morph continuously from their user-activated origin via native View Transitions and `@starting-style`. | `transitionTo` + `trackOrigin` |

---

## Measurements

Run `npm run bench` for deterministic workload checks and synthetic interpolation
throughput. Run `npm run bench:canvas` separately on an idle Chromium host for
100,000-point drawing and React commit evidence. Use
`npm run bench:canvas -- --headed` on a host with a foreground display.
Each of five trials pairs an idle worker clock with actual worker draws.
The command prints every sample before judging the unchanged 60 fps limit.
Pixel readback proves output on the canvas. It cannot establish physical
display presentation.

### Historical V1 release limits

These limits applied to the December 4, 2026 V1 acceptance decision.

| Metric | Acceptance candidate measurement | Approved ceiling | Original optimization target |
| :--- | ---: | ---: | ---: |
| Aggregate `styles.css`, gzip | 10,981 B | 16,384 B | 6,144 B |
| Generated `packages/ui/REFERENCE.md` | 4,914 B | 8,192 B | 3,072 B |

## Pull request size review

Compare the exact pull request base and candidate with the same build and measurement settings. The report records raw bytes and gzip level-9 bytes for aggregate CSS and JavaScript, standalone component CSS and JavaScript, shared assets, generated reference documentation, and Button and Table consumer workloads. Standalone bundles externalize React. Marginal consumer cost is the difference between the same workload with and without a component, after tree shaking and compression. Compressed sizes of standalone bundles cannot be added to predict the cost of a combined bundle.

The provisional thresholds flag growth of an existing component above both 10% and 64 compressed bytes, and shared foundation growth above both 5% and 128 compressed bytes. Reviewers evaluate a new component by its standalone and consumer costs. The glyph font limit and consumer workload budgets remain hard gates.

Record material growth explanations and independent review of the exact candidate in the pull request. The independent reviewer verifies the base, measurement settings, coverage, and results, including when the measurement tooling itself changes. Missing baseline evidence must be resolved before accepting the comparison.

CI selects the measurement harness from the PR base when available. Changes to the harness also run a supplemental comparison from the candidate commit. The base report retains its own status when an older harness cannot compare an input that the supplemental harness supports. The supplemental report requires independent verification. Each hosted run includes a base64-encoded gzip archive of its JSON evidence and the SHA-256 of each record.

To reproduce a report on Linux x86-64 with Docker, use a clean export of the independently reviewed harness commit. Set `REPOSITORY` to the local repository containing both commits. Use absolute paths for the new `HARNESS_DIR`, `NODE_ROOT`, and `OUTPUT_DIR` directories. Use full commit IDs for `BASE_SHA`, `CANDIDATE_SHA`, and `HARNESS_SHA`.

```sh
mkdir "$HARNESS_DIR"
export GIT_NO_REPLACE_OBJECTS=1
git --no-replace-objects -C "$REPOSITORY" archive "$HARNESS_SHA" | tar -xf - -C "$HARNESS_DIR"
cd "$HARNESS_DIR"
sh scripts/install-node "$NODE_ROOT"
export PATH="$NODE_ROOT/bin:$PATH"
npm ci --ignore-scripts --no-audit --no-fund
node scripts/report-performance.ts "$REPOSITORY" "$BASE_SHA" "$CANDIDATE_SHA" \
  "$NODE_ROOT" "$OUTPUT_DIR" "$HARNESS_SHA"
```

The runner measures each Git snapshot in a network-disabled build using the same pinned Rust 1.100.1 image, Node.js version, and lockfile dependencies. The output includes build logs, per-revision JSON evidence, and the comparison report.

---

## Customize a control

Use a separate, same-origin stylesheet. Unlayered rules override the default
component layer. Keep the focus indicator and check contrast in each theme.

```css
.vui-button.search-action {
  padding-inline: 1rem;
  min-height: 44px;
}
```

Pass `className="search-action"` to Button. To author new statically extracted
components, see [Styled](packages/styled/README.md) and the
[compiler](packages/styled-compiler/README.md).

## Stateless Primitives & Ergonomic Helpers

| Category | Representative Exports |
| :--- | :--- |
| **Grid & Structure** | `Shell`, `Container`, `Row`, `Col`, `Stack`, `Toolbar`, `SplitView`, `Card`, `Empty` |
| **Actions & Navigation** | `Button`, `IconButton`, `Tabs`, `Tab`, `TabPanel`, `Segments`, `Segment`, `Breadcrumbs`, `Crumb`, `Pagination` |
| **Forms & Filtering** | `Field`, `Label`, `FieldHint`, `FieldError`, `Input`, `Select`, `Checkbox`, `RangeField`, `Chip`, `ChipBar`, `FacetBar`, `FacetGroup`, `FacetList`, `FacetItem` |
| **Data & Provenance** | `Table`, `VirtualTable`, `TreeTable`, `TableHead`, `TableBody`, `TableRow`, `TreeRow`, `VirtualSpacer`, `HeaderCell`, `TableCell`, `Properties`, `PropertyItem`, `JsonTree`, `DagRail`, `DagLane`, `DigestChip`, `ProofBadge` |
| **Overlays & Feedback** | `Dialog`, `Inspector`, `Disclosure`, `Summary`, `AlertBanner`, `Notice`, `Badge`, `Metrics`, `MetricItem`, `Heading`, `Code`, `CodeBlock`, `Icon` |
| **Canvas & Motion** | `CanvasStage`, `HeatmapCanvas`, `RangeBar`, `transitionTo`, `trackOrigin`, `moveFocus`, `decimateMinMax` |

Full prop, element, and SCSS variable signatures are cataloged in [`packages/ui/REFERENCE.md`](packages/ui/REFERENCE.md).

---

## Workspace Architecture

- `crates/compiler` -- `#![forbid(unsafe_code)]` pure-Rust SCSS compiler, CSS minifier, WOFF2 subset glyph generator, and source-law auditor (`vui-compile`).
- `packages/styled` -- `@susanbdev/styled` authoring tags (`styled`, `css`, `media`, `t`, `configure`) and semantic design tokens.
- `packages/styled-compiler` -- `@susanbdev/styled-compiler` TypeScript AST extractor, SCSS partial emitter, CSS bundle builder, and Vite/esbuild plugins.
- `packages/ui` -- `@susanbdev/ui` stateless primitives, View Transition origin tracking, roving-focus keyboard navigation, and `OffscreenCanvas` workers.
- `packages/state` -- [Vespoli State](packages/state/README.md) (`@susanbdev/state`), an independently packaged React store with Pinia-style state, getters, and actions.
- `bench/` -- Bundle measurements, consumer workload budgets, React `<Profiler>` row-isolation, strict CSP, and accessibility verification benchmarks.
- `scripts/` -- Deterministic build (`build.ts`), package/CSP gate (`check-package.ts`), SCSS partial gate (`check-scss.ts`), and end-to-end `./scripts/check`.

---

## Documentation site

[Browse documentation](https://susanbdev.github.io/vespoli-ui/docs/) or
[explore benchmarks](https://susanbdev.github.io/vespoli-ui/docs/benchmarks/).
The Documentation workflow deploys each successful current main build.


From a clean checkout, use Node 24+, the pinned Rust toolchain, and Chromium (a system
installation or Playwright Chromium). Install both lockfiles before building:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix bench/competitive --ignore-scripts --no-audit --no-fund
npm run docs:site
```

The command prints the site directory and the SHA-256 of its provenance manifest.
Use `python3 -m http.server 8000 --bind 127.0.0.1 --directory <parent-of-docs>` and open `http://127.0.0.1:8000/docs/`. The manifest records
the exact commit, toolchain, lockfile digests, VUI build identity, and each file digest.
The build assembles the site twice from the same evidence and checks the output in
Chromium. Measurement timings vary when the benchmarks are run again.

The dashboard combines current asset and consumer bundle measurements, the competitive
harness, and labeled historical browser, edge, and agent evidence. Its linked JSON
contains the underlying records. Hosted edge latency, equivalent browser and hydration
comparisons, canvas frame rate, and compiler-only timings require separate measurements.

## Offline Verification

Use Node.js `>=24.0.0` and the pinned Rust toolchain. Install the verification-only
Rust components with `rustup component add rustfmt clippy` before running the gate.

```sh
./scripts/check
```

Enforces pure 7-bit ASCII hygiene, workflow pin verification, `cargo fmt --check`, `cargo clippy -- -D warnings`, Rust compiler unit tests, `vui-compile audit`, zero-runtime ESM/SCSS determinism, behavioral component tests (`tests/*.test.ts`), and performance/accessibility budgets completely offline.

---

## License

The first-party code, documentation and glyphs in this repository use the [MIT license](LICENSE). See [Third-party notices](THIRD_PARTY.md) for the two optional OFL fonts and other dependencies. This grant is confined to Vespoli UI.
