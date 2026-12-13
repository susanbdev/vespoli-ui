import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { verifyTag } from "./verify-tag.mjs";
import { pathToFileURL } from "node:url";
import { checkRelease, resolveRelease, releaseWorkflow } from "./prepare.mjs";

function readApi(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8" }));
}

export function resolveRun(repository, sha, requested, read = readApi) {
  if (requested) {
    assert.match(requested, /^[1-9][0-9]*$/, "Expected a numeric CI run ID");
    return requested;
  }
  const page = read("repos/" + repository + "/actions/workflows/ci.yml/runs?event=push&branch=main&status=success&head_sha=" + sha);
  assert.ok(page.total_count === 1 && page.workflow_runs?.length === 1,
    "Provide the successful push CI run ID for this commit");
  const [run] = page.workflow_runs;
  assert.ok(run.head_sha === sha && Number.isSafeInteger(run.id) && run.id > 0, "Unexpected CI run");
  return String(run.id);
}

export function verifyPublishedRelease(env, read = readApi) {
  assert.equal(env.GITHUB_EVENT_NAME, "release");
  assert.equal(env.RELEASE_ACTION, "published");
  assert.match(env.RELEASE_ID ?? "", /^[1-9][0-9]*$/);
  assert.ok(["true", "false"].includes(env.RELEASE_PRERELEASE));
  const target = resolveRelease(env.RELEASE_TAG, env.RELEASE_PRERELEASE === "true");
  assert.equal(env.GITHUB_REF, "refs/tags/" + env.RELEASE_TAG);
  assert.equal(env.GITHUB_WORKFLOW_REF, env.GITHUB_REPOSITORY + "/" + releaseWorkflow + "@" + env.GITHUB_REF);
  assert.equal(env.GITHUB_WORKFLOW_SHA, env.GITHUB_SHA);
  assert.equal(env.RELEASE_PACKAGE, target.packageId);
  assert.equal(env.RELEASE_VERSION, target.version);
  assert.equal(env.RELEASE_NAME, target.name);
  const source = read("repos/" + env.GITHUB_REPOSITORY);
  assert.ok(source.id === 1455515324 && source.owner?.id === 355701240 && source.full_name === env.GITHUB_REPOSITORY &&
    source.default_branch === "main" && source.visibility === "public" && source.private === false,
    "Expected the public canonical repository");
  const release = read("repos/" + env.GITHUB_REPOSITORY + "/releases/" + env.RELEASE_ID);
  assert.ok(String(release.id) === env.RELEASE_ID && release.draft === false && release.published_at &&
    release.tag_name === env.RELEASE_TAG && release.prerelease === (target.channel === "next"),
    "The GitHub release no longer matches the published event");
}

async function authorize(env) {
  const packageName = env.RELEASE_PACKAGE;
  assert.equal(env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.equal(env.GITHUB_REPOSITORY, "susanbdev/vespoli-ui");
  assert.equal(env.GITHUB_REPOSITORY_ID, env.RELEASE_REPOSITORY_ID);
  assert.equal(env.GITHUB_REPOSITORY_OWNER_ID, env.RELEASE_OWNER_ID);
  verifyPublishedRelease(env);
  assert.match(env.GITHUB_SHA ?? "", /^[a-f0-9]{40}$/);
  assert.match(env.GITHUB_REPOSITORY ?? "", /^[\w.-]+\/[\w.-]+$/);
  const base = execFileSync("git", ["rev-parse", env.GITHUB_SHA + "^"], { encoding: "utf8" }).trim();
  const release = checkRelease({ repo: process.cwd(), base, head: env.GITHUB_SHA, packageId: packageName });
  assert.ok(release.release && release.version === env.RELEASE_VERSION, "Expected an isolated, classified release commit");
  if (env.RELEASE_TAG_OBJECT) assert.ok(env.RELEASE_CI_RUN_ID, "Missing pinned CI run ID");
  const ciRunId = resolveRun(env.GITHUB_REPOSITORY, env.GITHUB_SHA, env.RELEASE_CI_RUN_ID);
  const { tagObject } = await verifyTag({
    repository: env.GITHUB_REPOSITORY, prefix: packageName, commit: env.GITHUB_SHA,
    version: env.RELEASE_VERSION, tagObject: env.RELEASE_TAG_OBJECT, ciRunId
  });
  if (!env.RELEASE_TAG_OBJECT) {
    appendFileSync(env.GITHUB_OUTPUT, "ci-run=" + ciRunId + "\ntag-object=" + tagObject + "\n");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await authorize(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
