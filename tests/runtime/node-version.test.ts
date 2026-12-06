import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const guardUrl = new URL("../../scripts/require-node.mjs", import.meta.url).href;

function runGuard(version: string) {
  return spawnSync(process.execPath, ["--input-type=module", "--eval", `
    Object.defineProperty(process, "version", { value: ${JSON.stringify(`v${version}`)} });
    await import(${JSON.stringify(guardUrl)});
  `], { encoding: "utf8" });
}

test("the development toolchain rejects Node versions below 24", () => {
  const result = runGuard("23.11.1");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires? Node\.js >=24\.0\.0 \(found 23\.11\.1\)/);
});

test("a Node 24.0.0 prerelease does not satisfy the stable minimum", () => {
  const result = runGuard("24.0.0-rc.1");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires? Node\.js >=24\.0\.0 \(found 24\.0\.0-rc\.1\)/);
});

test("the development toolchain accepts the minimum Node version", () => {
  const result = runGuard("24.0.0");
  assert.equal(result.status, 0, result.stderr);
});
