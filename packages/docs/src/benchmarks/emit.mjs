import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderBenchmarks } from "./page.mjs";
import { loadBenchmarks } from "./report.mjs";

export function writeBenchmarks(repository, docsOutput, siteOutput, checkOnly) {
  const directory = join(siteOutput, "benchmarks");
  const files = [
    ["index.html", renderBenchmarks(loadBenchmarks(repository, docsOutput))],
    ["dashboard.css", readFileSync(new URL("./dashboard.css", import.meta.url), "utf8")],
    ["controls.mjs", readFileSync(new URL("./controls.mjs", import.meta.url), "utf8")]
  ];
  if (!checkOnly) mkdirSync(directory, { recursive: true });
  for (const [name, content] of files) {
    const output = join(directory, name);
    if (checkOnly) {
      assert.equal(readFileSync(output, "utf8"), content, `Benchmark dashboard drift: ${name}. Run npm run docs:build.`);
    } else {
      writeFileSync(output, content, "utf8");
    }
  }
}
