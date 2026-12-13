# vespoli-ui

**Zero-runtime-CSS, stateless `1-In -> 1-Out` React UI primitives, pure-Rust static `styled` compiler, and `OffscreenCanvas` high-density telemetry visualization.**

`vespoli-ui` eliminates runtime style engines, provider trees, hidden component state, inline styles, and vector markup bloat. Every component is a pure function mapping props directly to a single honest native HTML element, backed by layered CSS compiled ahead of time by `crates/compiler` (`#![forbid(unsafe_code)]` Rust compiler engine) and `@vespoli/styled-compiler` (`packages/styled-compiler` TypeScript AST extraction pipeline).

---

## Seven Architectural Laws

| Law | Guarantee | Enforcement |
| :--- | :--- | :--- |
| **1. Stateless `1-In -> 1-Out`** | `0` `useState`, `useReducer`, `useContext`, network calls, or timers inside `packages/ui`. Identical behavior across React 18/19 SPAs, SSR, and RSC with `0` providers. | `vui-compile audit` + AST gate |
| **2. Honest Native HTML** | `1` JSX tag = `1` semantic native HTML element (`Button` -> `<button>`, `Dialog` -> `<dialog>`, `Disclosure` -> `<details>`, `Table` -> `<table>`, `CanvasStage` -> `<canvas>`). | Static DOM + naming gate |
| **3. `0 B` Runtime Style Engine** | Colocated `styled.<tag>` and `css` templates erase at build time into modular `.scss` partials, `@layer` CSS bundles, and zero-dependency ESM modules. | `check-package.ts` (`styleRuntimeBytes == 0`) |
| **4. Strict `style-src 'self'` CSP** | `0` JSX or DOM inline `style` attributes and `0` `dangerouslySetInnerHTML` across all components and build outputs. | CSP + output scanner |
| **5. Zero Vector Markup & `OffscreenCanvas`** | `0` inline vector markup elements, `0` vector asset files, `< 2 KB` WOFF2 monochrome glyph subset, pure CSS geometric affordances, and `100,000+` point `OffscreenCanvas` ring buffers at `60-120 fps`. | Static asset + bundle gate |
| **6. 12-Column Structural CSS Grid** | 2D page structure uses `Container`, `Row`, and `Col` (`repeat(12, minmax(0, 1fr))` with `min-width: 0`); 1D `Stack` and `Toolbar` compose strictly inside grid tracks. | Layout & SCSS checks |
| **7. Conservation of UI Matter** | `0` standalone `<Spinner />` components. Loading states, dialogs, and inspectors morph continuously from their user-activated origin via native View Transitions and `@starting-style`. | `transitionTo` + `trackOrigin` |

---

## Historical Benchmarks (`bench/run-bench.ts`)

| Metric | Historical Measurement | Historical Budget Ceiling |
| :--- | :--- | :--- |
| Full 66-component `styles.css` | `6,122 B` | `<= 6,144 B` |
| Subset monochrome glyph font (`.woff2`) | `551 B` | `<= 2,048 B` |
| Standalone `vespoli-ui/Button` module | `443 B` | `<= 614 B` |
| Runtime style engine overhead | `0 B` | `0 B` |
| Initial component mount (`p95`) | `0.28 ms` | `<= 1.0 ms` |
| `500`-row `Table` single-row update | `2` fiber commits | Row-isolated |
| `100,000+` point `OffscreenCanvas` stream | `0` React commits (`1000 fps`) | `>= 60 fps` |
| CSP & Accessibility violations | `0` | `0` |

The historical canvas throughput figure measures interpolation in a synthetic harness. The rendered frame-rate requirement requires a real OffscreenCanvas transition.

### Historical V1 release limits

These limits applied to the December 4, 2026 V1 acceptance decision.

| Metric | Acceptance candidate measurement | Approved ceiling | Original optimization target |
| :--- | ---: | ---: | ---: |
| Aggregate `styles.css`, gzip | 10,981 B | 16,384 B | 6,144 B |
| Generated `packages/ui/REFERENCE.md` | 4,914 B | 8,192 B | 3,072 B |

Approval records are in [SUS-8](https://linear.app/susanb/issue/SUS-8/independent-acceptance-of-vui-v1), [SUS-21](https://linear.app/susanb/issue/SUS-21/prepare-vui-v1-release-evidence), and the [VUI V1 project](https://linear.app/susanb/project/vui-v1-08610483b340).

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

## Quickstart

### 1. Zero-Config Usage (`0%` Dial)

Import the prebuilt layered stylesheet once and render stateless native primitives with standard HTML attributes:

```tsx
import 'vespoli-ui/styles.css';
import {
  Container,
  Row,
  Col,
  Card,
  Stack,
  Heading,
  Input,
  Button,
  Dialog,
  transitionTo,
} from 'vespoli-ui';

export function AccessPanel({
  query,
  open,
  onQueryChange,
  onToggleDialog,
}: {
  query: string;
  open: boolean;
  onQueryChange: (next: string) => void;
  onToggleDialog: (next: boolean) => void;
}) {
  return (
    <Container>
      <Row>
        <Col xs={12} lg={8}>
          <Card>
            <Stack direction="column" gap="md">
              <Heading level={2}>Active Sessions</Heading>
              <Input
                value={query}
                placeholder="Filter by principal or repo..."
                onChange={(e) => onQueryChange(e.currentTarget.value)}
              />
              <Button
                variant="primary"
                onClick={() => transitionTo(() => onToggleDialog(true))}
              >
                Inspect Policy
              </Button>
            </Stack>
          </Card>
        </Col>
      </Row>

      <Dialog open={open} onClose={() => onToggleDialog(false)}>
        <Heading level={3}>Session Scope</Heading>
      </Dialog>
    </Container>
  );
}
```

### 2. Token & SCSS Customization (`50%` Dial)

Override `--vui-*` custom properties in CSS or configure SCSS `!default` module variables at build time:

```scss
@use 'vespoli-ui/scss' with (
  $ButtonPaddingX: 10px,
  $color-accent: #38bdf8
);
```

### 3. Cascade & Static Compiler Overrides (`100%` Dial)

Every component ships inside `@layer vui.reset, vui.tokens, vui.grid, vui.components, vui.transitions, vui.utilities;`. Standard unlayered `.vui-Button { ... }` rules override component defaults naturally without `!important`, or author zero-runtime extensions with `@vespoli/styled`:

```tsx
import { styled, t } from '@vespoli/styled';
import { Button } from 'vespoli-ui';

export const CommandTrigger = styled(Button)`
  padding-inline: ${t.spaceMd};
  border-color: ${t.colorAccent};
`;
```

---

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
- `packages/styled` -- `@vespoli/styled` authoring tags (`styled`, `css`, `media`, `t`, `configure`) and 42 semantic design tokens.
- `packages/styled-compiler` -- `@vespoli/styled-compiler` TypeScript AST extractor, SCSS partial emitter, CSS bundle builder, and Vite/esbuild plugins.
- `packages/ui` -- `vespoli-ui` stateless primitives, View Transition origin tracking, roving-focus keyboard navigation, and `OffscreenCanvas` workers.
- `packages/state` -- [Vespoli State](packages/state/README.md) (`@susanbdev/state`), an independently packaged React store with Pinia-style state, getters, and actions.
- `bench/` -- Bundle measurements, consumer workload budgets, React `<Profiler>` row-isolation, strict CSP, and accessibility verification benchmarks.
- `scripts/` -- Deterministic build (`build.ts`), package/CSP gate (`check-package.ts`), SCSS partial gate (`check-scss.ts`), and end-to-end `./scripts/check`.

---

## Documentation site

From a clean checkout, use Node 24+, the pinned Rust toolchain, and Chromium (a system
installation or Playwright Chromium). Install both lockfiles before building:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix bench/competitive --ignore-scripts --no-audit --no-fund
npm run docs:site
```

The command prints the site directory and the SHA-256 of its provenance manifest.
Serve the site directory at a local HTTP root and open `/docs/`. The manifest records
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

**Free for personal, educational, and individual non-commercial use.** Commercial and enterprise use requires a paid commercial license -- see [`LICENSE`](LICENSE) for full terms.
