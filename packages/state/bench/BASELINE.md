# State performance baseline

Install the pinned tools with `npm ci` at the repository root, then run
`npm --prefix packages/state run bench` from the same directory.
After building, run `node packages/state/bench/run.ts --json` for a machine-readable
report. Add `--entry path/to/bundle.mjs` to measure a saved build. The alternate
entry path is relative to the current directory. Put alternate builds where
Node can resolve the repository's installed React peer.

Measured with Node v24.22.3 on linux/x64 (INTEL(R) XEON(R) PLATINUM 8573C).
Each workload runs two warmups and seven timed samples. The table reports the
median elapsed time for all iterations in a sample. JSON includes the minimum
and maximum sample times. Setup and correctness checks run outside the timer.
Each subscription churn iteration includes one registration and its removal.
These workloads exercise the JavaScript store API. The Chromium suite covers
React rendering and hydration.

| Operation | Iterations | Before (ms) | Candidate (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| create scoped store | 10,000 | 116.14 | 66.20 | -43.0% |
| read field | 1,000,000 | 18.41 | 17.97 | -2.4% |
| read cached getter | 1,000,000 | 51.93 | 50.15 | -3.4% |
| write field | 100,000 | 6.64 | 6.86 | +3.4% |
| no-op write | 1,000,000 | 17.93 | 16.37 | -8.7% |
| action (2 writes) | 100,000 | 15.03 | 15.77 | +4.9% |
| object patch (2 writes) | 100,000 | 14.68 | 13.62 | -7.2% |
| callback patch (2 writes) | 100,000 | 14.40 | 13.86 | -3.7% |
| reset changed store | 8,000 | 6.44 | 9.44 | +46.4% |
| write + notify (1 subscriber) | 100,000 | 8.01 | 9.08 | +13.4% |
| write + notify (100 subscribers) | 50,000 | 19.31 | 23.15 | +19.9% |
| subscribe + unsubscribe (1000 pairs) | 1,000 | 7.72 | 0.18 | -97.6% |
| subscribe + unsubscribe (8000 pairs) | 8,000 | 170.74 | 1.40 | -99.2% |

Build identities and bundle size at gzip level 9

| Build | SHA-256 | Bytes | Gzip bytes |
| --- | --- | ---: | ---: |
| Adversarial review build | `5fa904aa7980620a5899f50aec19206dde4320e3da0a1361406c5f652c706ec7` | 2,822 | 1,329 |
| Release candidate | `11834db91014b312f73fb7ecaf77ab026f2b2eb603f399f85b71d8bd13d14697` | 3,169 | 1,459 |
