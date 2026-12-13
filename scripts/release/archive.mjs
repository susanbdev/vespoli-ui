import { resolveDistribution } from "./prepare.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, lstatSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function hashArchive(path) {
  assert.ok(lstatSync(path).isFile(), "Expected a regular archive file");
  const bytes = readFileSync(path);
  assert.ok(bytes.length && bytes[0] === 0x1f && bytes[1] === 0x8b, "Expected a gzip archive");
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`
  };
}

export function verifyArchive(path, sha256, integrity) {
  assert.match(sha256 ?? "", /^[a-f0-9]{64}$/, "Missing artifact SHA-256");
  assert.match(integrity ?? "", /^sha512-[A-Za-z0-9+/]{86}==$/, "Missing artifact SHA-512 integrity");
  const actual = hashArchive(path);
  assert.equal(actual.sha256, sha256, "Artifact SHA-256 mismatch");
  assert.equal(actual.integrity, integrity, "Artifact SHA-512 integrity mismatch");
}

export function verifyManifest(manifest, { name, version, repository, directory }) {
  assert.equal(manifest.name, name, "Archive package name differs from the release");
  assert.equal(manifest.version, version, "Archive version differs from the release");
  assert.equal(manifest.repository?.url, `git+https://github.com/${repository}.git`, "Archive source differs from the release");
  assert.equal(manifest.repository?.directory, directory, "Archive package directory differs from the release");
  assert.deepEqual(manifest.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" },
    "Archive must use public npm Trusted Publishing");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , action, file, sha256, integrity] = process.argv;
    if (action !== "record" && action !== "verify") throw new Error("Expected record or verify");
    if (action === "verify") verifyArchive(file, sha256, integrity);
    const manifest = JSON.parse(execFileSync("tar", ["-xOzf", file, "package/package.json"], { encoding: "utf8" }));
    const target = resolveDistribution(process.env.RELEASE_PACKAGE);
    assert.equal(process.env.RELEASE_NAME, target.name, "Archive package name differs from the release");
    verifyManifest(manifest, {
      name: process.env.RELEASE_NAME,
      version: process.env.RELEASE_VERSION,
      repository: process.env.GITHUB_REPOSITORY,
      directory: target.directory
    });
    if (action === "record") {
      const digest = hashArchive(file);
      appendFileSync(process.env.GITHUB_OUTPUT, `sha256=${digest.sha256}\nintegrity=${digest.integrity}\n`);
      console.log(JSON.stringify(digest));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
