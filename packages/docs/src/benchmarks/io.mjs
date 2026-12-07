import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function checkedPath(root, relative, kind, allowMissing = false) {
  const parts = relative.split("/");
  assert.ok(parts.every((part) => part && part !== "." && part !== ".." && !part.includes("\\")),
    `Invalid repository path: ${relative}`);
  let path = root;
  for (const [index, part] of parts.entries()) {
    path = join(path, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (allowMissing && stat === undefined) continue;
    const isDirectory = index < parts.length - 1 || kind === "directory";
    assert.ok(isDirectory ? stat?.isDirectory() : stat?.isFile() && stat.nlink === 1,
      `Unexpected file type at ${relative}`);
  }
  return path;
}

export function writeOutput(root, relative, content) {
  const output = checkedPath(root, relative, "file", true);
  const parent = dirname(output);
  mkdirSync(parent, { recursive: true });
  const pending = join(parent, `.vui-output-${randomUUID()}`);
  writeFileSync(pending, content, { flag: "wx", mode: 0o600 });
  try {
    renameSync(pending, output);
  } finally {
    rmSync(pending, { force: true });
  }
}

// The docs generator writes these flat output directories with the existing
// compiler. Check them before it touches a previously populated build.
export function checkDocsOutput(root) {
  const docs = "packages/docs/dist";
  for (const [relative, suffix] of [
    [`${docs}/manifests`, ".json"],
    [`${docs}/reference`, ".md"],
    [`${docs}/reference/components`, ".md"],
    ["dist/manifests", ".json"],
    ["packages/ui/dist/manifests", ".json"]
  ]) {
    const directory = checkedPath(root, relative, "directory", true);
    if (!lstatSync(directory, { throwIfNoEntry: false })) continue;
    for (const name of readdirSync(directory)) {
      if (name.endsWith(suffix)) checkedPath(root, `${relative}/${name}`, "file");
    }
  }
  checkedPath(root, `${docs}/docs-manifest.json`, "file", true);
}
