# Record store benchmark

Run `npm run bench:records --workspace @vespoli/state` from the repository root.
For JSON output with sample ranges and the bundle fingerprint, run
`npm run --silent bench:records --workspace @vespoli/state -- --json`.

The benchmark passes prebuilt records with fixed string IDs to both stores.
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
The records entry is 1,450 bytes, or 700 bytes at gzip level 9.
SHA-256 `5af064e71c032c487b48614b4c812fa8b7c232aaa9313ed280cff39da355fa67`.

| Records | Operation | Iterations | Indexed (ms) | Array (ms) |
| ---: | --- | ---: | ---: | ---: |
| 10,000 | initialize store | 10 | 10.163 | 0.056 |
| 10,000 | initialize and list IDs | 10 | 8.005 | 0.857 |
| 10,000 | lookup (5% missing) | 2,000 | 0.069 | 285.194 |
| 10,000 | point replacement | 500 | 0.077 | 22.074 |
| 10,000 | batch replacement (500 records) | 16 | 0.863 | 7.260 |
| 50,000 | initialize store | 10 | 68.955 | 0.081 |
| 50,000 | initialize and list IDs | 10 | 51.880 | 5.795 |
| 50,000 | lookup (5% missing) | 2,000 | 0.177 | 1527.834 |
| 50,000 | point replacement | 500 | 0.157 | 239.549 |
| 50,000 | batch replacement (500 records) | 16 | 1.350 | 40.810 |
