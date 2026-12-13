import { resolveDistribution, packageIds, releaseWorkflow } from "../scripts/release/prepare.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { hashArchive, verifyArchive } from "../scripts/release/archive.mjs";
import { resolveRun, verifyPublishedRelease } from "../scripts/release/authorize.mjs";

const root = resolve(import.meta.dirname, "..");
const repository = "susanbdev/vespoli-ui";
function withReleaseFiles(callback: (directory: string) => void) {
  const parent = join(root, "dist");
  mkdirSync(parent, { recursive: true });
  const directory = mkdtempSync(join(parent, "release-workflow-"));
  try {
    callback(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("automatically selects one exact push and pins the run through approval", () => {
  const sha = "a".repeat(40);
  const page = { total_count: 1, workflow_runs: [{ id: 42, head_sha: sha }] };
  assert.equal(resolveRun(repository, sha, "", (url: string) => {
    assert.ok(url.endsWith("event=push&branch=main&status=success&head_sha=" + sha));
    return page;
  }), "42");
  assert.equal(resolveRun(repository, sha, "42", () => assert.fail()), "42");
  assert.throws(() => resolveRun(repository, sha, "1e2"), /numeric/);
  assert.throws(() => resolveRun(repository, sha, "", () => ({ ...page, total_count: 2 })), /Provide/);
  assert.throws(() => resolveRun(repository, "b".repeat(40), "", () => page), /Unexpected/);
});

test("only the live published release can identify a single package, version, tag and source", () => {
  for (const [id, version, prerelease] of [["state", "0.1.1-rc.1", true], ["ui", "1.0.1", false]] as const) {
    const tag = id + "/v" + version;
    const ref = "refs/tags/" + tag;
    const release = { id: 17, tag_name: tag, draft: false, published_at: "2026-12-13", prerelease };
    const source = { id: 1455515324, owner: { id: 355701240 }, full_name: repository, default_branch: "main",
      private: false, visibility: "public" };
    const env = {
      GITHUB_EVENT_NAME: "release", RELEASE_ACTION: "published", RELEASE_ID: "17",
      RELEASE_TAG: tag, RELEASE_PRERELEASE: String(prerelease), GITHUB_REF: ref, GITHUB_REPOSITORY: repository,
      GITHUB_SHA: "a".repeat(40), GITHUB_WORKFLOW_SHA: "a".repeat(40),
      GITHUB_WORKFLOW_REF: repository + "/" + releaseWorkflow + "@" + ref,
      RELEASE_PACKAGE: id, RELEASE_VERSION: version, RELEASE_NAME: "@susanbdev/" + id
    };
    const read = (path: string) => path === "repos/" + repository ? source : release;
    assert.doesNotThrow(() => verifyPublishedRelease(env, read));
    for (const changes of [
      { GITHUB_EVENT_NAME: "workflow_dispatch" }, { RELEASE_ACTION: "edited" }, { RELEASE_ID: "18" },
      { RELEASE_TAG: "data/v1.0.1" }, { RELEASE_TAG: tag + "\n" }, { RELEASE_PRERELEASE: String(!prerelease) },
      { RELEASE_PACKAGE: id === "ui" ? "state" : "ui" }, { RELEASE_VERSION: "1.1.1" },
      { GITHUB_REF: "refs/heads/main" }, { GITHUB_WORKFLOW_SHA: "b".repeat(40) }
    ]) assert.throws(() => verifyPublishedRelease({ ...env, ...changes }, read));
    assert.throws(() => verifyPublishedRelease(env, path => ({ ...read(path), draft: true })), /published event/);
    assert.throws(() => verifyPublishedRelease(env, path => ({ ...read(path), private: true })), /public canonical/);
  }
});

test("either artifact digest changing blocks publication", () => {
  withReleaseFiles((directory) => {
    const archive = join(directory, "package.tgz");
    writeFileSync(archive, gzipSync("the tested package"));
    const digest = hashArchive(archive);
    verifyArchive(archive, digest.sha256, digest.integrity);
    assert.throws(() => verifyArchive(archive, "1".repeat(64), digest.integrity), /SHA-256 mismatch/);
    assert.throws(() => verifyArchive(archive, digest.sha256, `sha512-${"A".repeat(86)}==`), /SHA-512 integrity mismatch/);
    writeFileSync(archive, gzipSync("a different package"));
    assert.throws(() => verifyArchive(archive, digest.sha256, digest.integrity), /SHA-256 mismatch/);
  });
});

test("only UI and State publication is enabled and isolated from preparation", () => {
  const workflow = readFileSync(join(root, releaseWorkflow), "utf8");
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.ok(workflow.includes("options: [ui, state]"));
  assert.ok(workflow.includes("types: [published]"));
  assert.ok(workflow.includes("github.event_name == 'release'"));
  assert.doesNotMatch(workflow, /environment:|PUBLICATION_ENABLED|SIGNER_|npm_token/i);
  assert.ok(ci.includes("for (const packageId of packageIds)"));
  assert.ok(ci.includes("github.event.repository.private && github.event.pull_request.head.repo.id == github.event.repository.id"));
  assert.ok(ci.includes("steps.classify.outputs.candidate"));
  assert.ok(workflow.includes("needs.artifact.outputs.ci-run"));
  // ID downloads otherwise introduce an artifact-name directory above package.tgz.
  assert.match(workflow, /artifact-ids: \x24\{\{ needs\.artifact\.outputs\.id \}\}\s+merge-multiple: true\s+path: \x24\{\{ runner\.temp \}\}\/vui-release\/artifact\n/);
  for (const id of packageIds) {
    const target = resolveDistribution(id);
    const manifest = JSON.parse(readFileSync(join(root, target.directory, "package.json"), "utf8"));
    assert.equal(manifest.name, target.name);
    assert.equal(manifest.private, undefined);
    assert.equal(manifest.license, "MIT");
    assert.equal(manifest.repository.directory, target.directory);
    assert.equal(manifest.repository.url, "git+https://github.com/" + repository + ".git");
    assert.deepEqual(manifest.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" });
    assert.ok(readFileSync(join(root, target.directory, "CHANGELOG.md"), "utf8")
      .startsWith("# Changelog\n\n## [" + manifest.version + "]\n"));
  }
  for (const id of ["docs", "../state", "STATE", "ui\n", ""]) assert.throws(() => resolveDistribution(id));
});

test("an archive with the wrong package name or version fails even with matching digests", () => {
  withReleaseFiles((directory) => {
    const packageDir = join(directory, "package");
    mkdirSync(packageDir);
    writeFileSync(join(packageDir, "package.json"), JSON.stringify({
      name: "@susanbdev/state", version: "1.0.1",
      repository: { url: `git+https://github.com/${repository}.git`, directory: "packages/state" },
      publishConfig: { registry: "https://registry.npmjs.org/", access: "public" }
    }));
    const archive = join(directory, "package.tgz");
    assert.equal(spawnSync("tar", ["-czf", archive, "-C", directory, "package"]).status, 0);
    const { sha256, integrity } = hashArchive(archive);
    function verify(version: string, name = "@susanbdev/state") {
      return spawnSync(process.execPath, ["scripts/release/archive.mjs", "verify", archive, sha256, integrity], {
        cwd: root, encoding: "utf8", env: {
          ...process.env, RELEASE_NAME: name, RELEASE_VERSION: version,
          RELEASE_PACKAGE: "state", GITHUB_REPOSITORY: repository
        }
      });
    }
    assert.equal(verify("1.0.1").status, 0);
    const wrongScope = verify("1.0.1", "@other/state");
    assert.equal(wrongScope.status, 1);
    assert.match(wrongScope.stderr, /Archive package name differs from the release/);
    const rejected = verify("1.0.0");
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /Archive version differs from the release/);
  });
});

test("publication verifies twice around preflight and checks the registry after a write", () => {
  withReleaseFiles((directory) => {
    const bin = join(directory, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "node"), `#!/bin/bash
set -eu
case "${"$"}{1##*/}" in
  archive.mjs) printf 'archive\\n' >> "$EVENT_LOG"; test "${"$"}{CASE:-}" != artifact-changed ;;
  authorize.mjs)
    printf 'authorize\\n' >> "$EVENT_LOG"
    if [[ "${"$"}{CASE:-}" == main-moved && $(grep -c authorize "$EVENT_LOG") == 2 ]]; then exit 1; fi
    ;;
  registry.mjs)
    printf '%s\\n' "$2" >> "$EVENT_LOG"
    test -z "${"$"}{ACTIONS_ID_TOKEN_REQUEST_URL:-}${"$"}{GH_TOKEN:-}"
    if [[ "$2" == registration ]]; then
      if [[ "${"$"}{CASE:-}" == initial ]]; then echo unregistered; else echo registered; fi
    fi
    if [[ "$2" == preflight ]]; then
      if [[ "${"$"}{CASE:-}" == already-published ]]; then echo verified; else echo absent; fi
      if [[ "${"$"}{CASE:-}" == preflight-error ]]; then exit 1; fi
    fi
    test "${"$"}{CASE:-}:$2" != registry-mismatch:verify
    ;;
  trusted-npm.mjs) exec "$REAL_NODE" "$@" ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
    writeFileSync(join(bin, "npm"), `#!/bin/bash
set -eu
printf 'npm\\n' >> "$PWD/../../events"
test "$1" = publish
test "$3" = --ignore-scripts
test "$6" = --provenance
test "$7" = --registry=https://registry.npmjs.org/
if [[ "$(cat "$PWD/../../case")" = prerelease ]]; then test "$8" = --tag=next; else [[ "$8" = --userconfig=* ]]; fi
test -n "$ACTIONS_ID_TOKEN_REQUEST_URL"
test -z "${"$"}{NODE_AUTH_TOKEN:-}${"$"}{NPM_TOKEN:-}${"$"}{GH_TOKEN:-}${"$"}{NPM_ID_TOKEN:-}${"$"}{SIGSTORE_ID_TOKEN:-}${"$"}{npm_config_fixture:-}"
! printenv 'npm_config_//registry.npmjs.org/:_authToken' > /dev/null
printf 'oidc-only\\n' >> "$PWD/../../events"
test "$(cat "$PWD/../../case")" != write-error
`, { mode: 0o700 });

    function run(scenario: string) {
      const scratch = mkdtempSync(join(directory, "run-"));
      mkdirSync(join(scratch, "vui-release", "artifact"), { recursive: true });
      writeFileSync(join(scratch, "vui-release", "artifact", "package.tgz"), "fixture");
      const log = join(scratch, "events");
      writeFileSync(log, "");
      writeFileSync(join(scratch, "case"), scenario);
      const executed = spawnSync("bash", ["scripts/release/publish"], {
        cwd: root, encoding: "utf8", env: {
          PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: scratch, GITHUB_OUTPUT: join(scratch, "out"), EVENT_LOG: log, CASE: scenario,
          RUNNER_ENVIRONMENT: "github-hosted",
          REAL_NODE: process.execPath,
          RELEASE_TAG_OBJECT: "1".repeat(40), RELEASE_VERSION: scenario === "prerelease" ? "1.2.3-rc.1" : "1.2.3", GITHUB_SHA: "2".repeat(40),
          RELEASE_SHA256: "3".repeat(64), RELEASE_INTEGRITY: "fixture",
          ACTIONS_ID_TOKEN_REQUEST_URL: "fixture", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fixture",
          GH_TOKEN: "fixture", NODE_AUTH_TOKEN: "fixture", NPM_TOKEN: "fixture",
          NPM_ID_TOKEN: "fixture", SIGSTORE_ID_TOKEN: "fixture", npm_config_fixture: "fixture",
          "npm_config_//registry.npmjs.org/:_authToken": "fixture"
        },
      });
      return { status: executed.status, calls: readFileSync(log, "utf8").trim().split("\n").filter(Boolean) };
    }

    assert.deepEqual(run("initial"), { status: 0, calls: ["archive", "authorize", "preflight", "registration"] });
    const published = ["archive", "authorize", "preflight", "registration", "archive", "authorize", "npm", "oidc-only", "verify"];
    assert.deepEqual(run("prerelease"), { status: 0, calls: published });
    assert.deepEqual(run("first-publish"), { status: 0, calls: published });
    assert.deepEqual(run("write-error"), { status: 0, calls: published });
    assert.deepEqual(run("registry-mismatch"), { status: 1, calls: published });
    assert.deepEqual(run("already-published"), { status: 0, calls: ["archive", "authorize", "preflight"] });
    assert.deepEqual(run("preflight-error"), { status: 1, calls: ["archive", "authorize", "preflight"] });
    assert.deepEqual(run("artifact-changed"), { status: 1, calls: ["archive"] });
    assert.deepEqual(run("main-moved"), { status: 1, calls: ["archive", "authorize", "preflight", "registration", "archive", "authorize"] });
  });
});
