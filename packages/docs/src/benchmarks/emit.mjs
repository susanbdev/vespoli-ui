import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkedPath, writeOutput } from "./io.mjs";
import { renderBenchmarks, renderRaceLaneDocument } from "./page.mjs";
import { loadBenchmarks } from "./report.mjs";

export function writeBenchmarks(repository, checkOnly, liveRun) {
  const evidence = loadBenchmarks(repository, liveRun);
  const files = [
    ["index.html", renderBenchmarks(evidence)],
    ["race-lane.html", renderRaceLaneDocument()],
    ["evidence.json", JSON.stringify(evidence, null, 2) + "\n"]
  ];
  for (const name of ["controls.mjs", "race-lane.js", "evidence/qualification.json"]) {
    const source = checkedPath(repository, `packages/docs/src/benchmarks/${name}`, "file");
    files.push([name.split("/").at(-1), readFileSync(source, "utf8")]);
  }
  for (const [name, content] of files) {
    const relative = `packages/docs/dist/site/benchmarks/${name}`;
    if (checkOnly) {
      const output = checkedPath(repository, relative, "file");
      assert.equal(readFileSync(output, "utf8"), content, `Benchmark dashboard drift: ${name}. Run npm run docs:build.`);
    } else {
      writeOutput(repository, relative, content);
    }
  }
}
