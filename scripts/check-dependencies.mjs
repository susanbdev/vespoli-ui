import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const resolve = path => new URL("../" + path, import.meta.url);
const workflows = ".github/workflows/";
const allowed = {
  "ci.yml": [2, []],
  "docs.yml": [2, ["pages", "id-token"]],
  "publish.yml": [3, ["contents", "pull-requests", "id-token", "attestations"]]
};
assert.deepEqual(readdirSync(resolve(workflows)).sort(), Object.keys(allowed));
for (const [file, [count, writes]] of Object.entries(allowed)) {
  const workflow = readFileSync(resolve(workflows + file), "utf8");
  const runners = workflow.match(/^ +runs-on:.*$/gm) ?? [];
  assert.equal(runners.length, count);
  for (const line of runners) assert.equal(line.trim(), "runs-on: ubuntu-24.04");
  assert.doesNotMatch(workflow, /pull_request_target|self-hosted|\bsecrets\s*[.[]/);
  if (file === "docs.yml") {
    for (const guard of ["workflows: [ci]", "types: [completed]", "branches: [main]", "workflow_run.event == 'push'",
      "workflow_run.conclusion == 'success'", "workflow_run.head_repository.id == github.event.repository.id",
      "workflow_run.head_sha == github.sha", "workflow_run.head_branch == 'main'", "needs: build"]) {
      assert.ok(workflow.includes(guard), guard);
    }
  } else assert.doesNotMatch(workflow, /\bworkflow_run:/);
  const grants = [...workflow.matchAll(/^ +([a-z-]+): write$/gm)].map(match => match[1]);
  assert.deepEqual(grants, writes);
}
assert.doesNotMatch(readFileSync(resolve("Cargo.lock"), "utf8"), /^(source|dependencies) =/m);
console.log("Verified hosted runner and workflow permission declarations, dependency-free Rust workspace");

// No private workspace names, lockfiles, registry tokens or paths leave this process.
const inventory = new Map();
const read = path => JSON.parse(readFileSync(resolve(path), "utf8"));
for (const dir of [".", "bench/competitive", "tests/browser/compat", "tests/browser/quality"]) {
  const manifest = read(dir + "/package.json");
  const lock = read(dir + "/package-lock.json");
  assert.equal(lock.lockfileVersion, 3);
  const locals = new Set(["", ...manifest.workspaces ?? []]);
  for (const kind of ["dependencies", "devDependencies"]) {
    assert.deepEqual(lock.packages[""][kind], manifest[kind], dir + " lock mismatch");
    for (const [name, version] of Object.entries(manifest[kind] ?? {})) {
      assert.equal(lock.packages["node_modules/" + name]?.version, version, name + " must be exact");
    }
  }
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (locals.has(key)) continue;
    if (entry.link) {
      assert.ok(entry.resolved && locals.has(entry.resolved));
      assert.equal(key, "node_modules/" + read(entry.resolved + "/package.json").name);
      continue;
    }
    const name = entry.name ?? key.split("node_modules/").at(-1);
    assert.match(name, /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i);
    const url = new URL(entry.resolved);
    assert.equal(url.href, "https://registry.npmjs.org/" + name + "/-/" + name.split("/").at(-1) + "-" + entry.version + ".tgz");
    assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
    assert.ok(entry.license, "Missing third-party license for " + name);
    const versions = inventory.get(name) ?? new Set();
    versions.add(entry.version);
    inventory.set(name, versions);
  }
}
console.log("Verified exact direct versions, registry URLs, SHA-512 pins and license metadata for", inventory.size, "dependencies");
if (process.argv.includes("--advisories")) {
  const response = await fetch("https://registry.npmjs.org/-/npm/v1/security/advisories/bulk", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.fromEntries([...inventory].map(([k, v]) => [k, [...v]])))
  });
  assert.ok(response.ok, "npm advisory service unavailable: HTTP " + response.status);
  const report = await response.json();
  assert.ok(report && typeof report === "object" && !Array.isArray(report));
  for (const [name, advisories] of Object.entries(report)) {
    assert.ok(inventory.has(name) && Array.isArray(advisories));
    console.error(name, advisories.length, "published advisories");
  }
  assert.equal(Object.keys(report).length, 0, "Review published npm advisories before release");
  console.log("No published npm advisories matched the locked versions");
}
