# Contributing to Vespoli UI

Start with a small failing example and the expected native behavior. Include
the browser, React version and a reduced fixture using synthetic data. For a
security concern use [private reporting](SECURITY.md).

## Get a working build

Use a clean Git checkout, Node 24, npm 11, Rust 1.100.1 with rustfmt and
Clippy, Python 3, tar and Chromium. The Rust workspace has no external crates.
From the repository root, run the following commands.

```sh
npm run check:dependencies
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm run test:unit
./scripts/check
```

If the Rust check fails, confirm the active version with `rustc --version`
and install the matching rustfmt and Clippy components. A missing browser
requires system Chromium or Playwright Chromium. A missing stylesheet usually
means a component dependency was omitted. Try the aggregate CSS first.

## Exercise a public change

- Edit source in `packages/<name>/src`. Keep generated output out of the diff.
  Use semantic HTML, visible labels, native keyboard behavior and external CSS.
  Keep component state and data fetching in the application.
- Run `npm run test:packages` after building. This installs the seven archives
  with both React peer versions using the lockfiles. The first run needs
  network access to fetch pinned public dependencies.
- Install the secondary browsers with `npm exec --offline -- playwright install firefox webkit`
  on a supported host. After the docs build, run
  `node tests/browser/run-browser-tests.ts --require-secondary`.
- For a clean, committed docs build, install the competitive and accessibility
  lockfiles with `npm ci --prefix bench/competitive --ignore-scripts` and
  `npm ci --prefix tests/browser/quality --ignore-scripts`. Run
  `VUI_LIGHTHOUSE=1 npm run docs:site`. Check keyboard focus, high contrast,
  reduced motion and real screen reader output on changed controls.
- On Linux with AT-SPI 2, dbus-run-session and Python 3 GObject bindings,
  run `npm run test:assist` after the docs build. This uses an isolated
  accessibility bus to activate the form and read its status. Also verify
  spoken labels, errors and focus restoration with a screen reader.
- Run `npm run bench:canvas` alone. Record browser, load, draw rate, longest
  interval and React commits. Include misses as well as passes. See the
  [benchmark notes](packages/docs/src/benchmarks/README.md) for comparison scope.

## Submit a pull request

Describe the user-visible behavior, compatibility impact, tests and remaining
gaps. Use signed commits. Preserve lockfile integrity and source attribution.
Include the license and origin for redistributed material. Contributions are
under [MIT](LICENSE). Exclude credentials, private data, debugging profiles,
generated bundles and unrelated formatting.

CI checks the exact revision and compares asset sizes against the base.
Independent review must cover both revisions and changes to the measurement
inputs. Resolve feedback and rerun checks after changes. Pull requests do not
deploy or publish packages. Release decisions belong to the operators.
