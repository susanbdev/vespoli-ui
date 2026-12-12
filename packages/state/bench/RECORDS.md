# Record store benchmark

Install the pinned tools with `npm ci` at the repository root, then run
`npm --prefix packages/state run bench:records` from the same directory.
For JSON output with sample ranges and the bundle fingerprint, run
`npm --silent --prefix packages/state run bench:records -- --json`.

The benchmark gives both implementations separate unfrozen records with fixed
string IDs for every store initialization and update. Record copies are
prepared outside the timer, so the indexed store's shallow freezing work
is timed on each ingest.
The array implementation stores the initial array in `defineStore`, uses
`find` for lookup, and uses `findIndex` and a shallow array copy for point
replacement. Batch replacement indexes the incoming IDs and scans the array
once. The indexed store builds its lookup map during initialization. The
writes replace existing IDs, and 5% of lookups query an absent ID.

Each workload alternates the two implementations, with two warmups and
seven timed samples. The table reports median elapsed time for all
iterations in a sample. The initial load workload retains the stores until
verification, while the list startup workload retains the ID snapshots.
Input creation and correctness checks run outside the timer. These
measurements cover imperative store operations, with React subscription
behavior covered by the Chromium tests.

Measured with Node v24.22.3 on linux/x64 (INTEL(R) XEON(R) PLATINUM 8573C).
The records entry is 1,547 bytes, or 730 bytes at gzip level 9.
SHA-256 `d22055da598cd46754aa5b39ecc7bc477a2929dc2edc67299ee636123534b5cc`.

| Records | Operation | Iterations | Indexed (ms) | Array (ms) |
| ---: | --- | ---: | ---: | ---: |
| 10,000 | initialize store | 10 | 15.875 | 0.069 |
| 10,000 | initialize and list IDs | 10 | 12.798 | 1.210 |
| 10,000 | lookup (5% missing) | 2,000 | 0.413 | 44.536 |
| 10,000 | point replacement | 500 | 0.214 | 23.091 |
| 10,000 | batch replacement (500 records) | 16 | 1.808 | 7.490 |
| 50,000 | initialize store | 10 | 82.495 | 0.079 |
| 50,000 | initialize and list IDs | 10 | 63.324 | 5.877 |
| 50,000 | lookup (5% missing) | 2,000 | 0.247 | 225.387 |
| 50,000 | point replacement | 500 | 0.415 | 197.152 |
| 50,000 | batch replacement (500 records) | 16 | 2.567 | 38.628 |
