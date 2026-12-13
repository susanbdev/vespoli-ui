import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkRelease, resolveDistribution, releaseWorkflow } from "./prepare.mjs";

function readApi(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8" }));
}

export function verifyPublicationPolicy(settings, read = readApi) {
  assert.equal(settings.enabled, "true", "The operator has not enabled publication");
  const path = `repos/${settings.repository}`;
  const repository = read(path);
  assert.equal(String(repository.id), settings.repositoryId, "Unexpected release repository ID");
  assert.equal(repository.full_name, settings.repository, "Unexpected release repository");
  assert.equal(repository.default_branch, "main", "The default branch must be main");
  assert.ok(repository.private === false && repository.visibility === "public",
    "npm provenance requires public source. Keep publication disabled until the operator approves an eligible source.");

  const deployment = `${path}/environments/${encodeURIComponent(settings.environment)}`;
  const environment = read(deployment);
  assert.equal(environment.name, settings.environment, "Unexpected npm deployment environment");
  assert.equal(environment.can_admins_bypass, false, "Disable administrator bypass for the npm environment");
  assert.ok(environment.protection_rules?.some(({ type, prevent_self_review, reviewers }) =>
    type === "required_reviewers" && prevent_self_review === true && reviewers?.length > 0),
  "The npm environment must require an independent reviewer");
  assert.deepEqual(environment.deployment_branch_policy, {
    protected_branches: false,
    custom_branch_policies: true
  }, "Restrict the npm environment to an explicit branch");
  const policies = read(`${deployment}/deployment-branch-policies?per_page=100`);
  assert.equal(policies.total_count, 1, "The npm environment must allow only main");
  assert.equal(policies.branch_policies?.length, 1, "Missing npm deployment branch policy");
  const [policy] = policies.branch_policies;
  assert.ok(policy.name === "main" && policy.type === "branch", "The npm environment must allow only the main branch");
}

function runScript(script, args) {
  return execFileSync(process.execPath, [`scripts/release/${script}`, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"]
  });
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

function authorize(operation, env) {
  assert.ok(operation === "verify" || operation === "publish", "Unknown release operation");
  const packageName = env.RELEASE_PACKAGE;
  const target = resolveDistribution(packageName);
  assert.equal(env.RELEASE_NAME, target.name);
  assert.equal(env.RELEASE_ENVIRONMENT, target.environment);
  assert.equal(env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.equal(env.GITHUB_REPOSITORY, "susanbdev/vespoli-ui");
  assert.equal(env.GITHUB_REPOSITORY_ID, env.RELEASE_REPOSITORY_ID);
  assert.equal(env.GITHUB_REPOSITORY_OWNER_ID, env.RELEASE_OWNER_ID);
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_WORKFLOW_REF,
    `${env.GITHUB_REPOSITORY}/${releaseWorkflow}@refs/heads/main`);
  assert.match(env.GITHUB_SHA ?? "", /^[a-f0-9]{40}$/);
  assert.match(env.GITHUB_REPOSITORY ?? "", /^[\w.-]+\/[\w.-]+$/);
  assert.match(env.RELEASE_PUBLIC_KEY ?? "", /^-----BEGIN PGP PUBLIC KEY BLOCK-----\r?\n/);

  const base = execFileSync("git", ["rev-parse", env.GITHUB_SHA + "^"], { encoding: "utf8" }).trim();
  const release = checkRelease({ repo: process.cwd(), base, head: env.GITHUB_SHA, packageId: packageName });
  assert.ok(release.release && release.version === env.RELEASE_VERSION, "Expected an isolated, classified release commit");
  if (operation === "publish") {
    verifyPublicationPolicy({
      enabled: env.RELEASE_ENABLED,
      repository: env.GITHUB_REPOSITORY,
      repositoryId: env.RELEASE_REPOSITORY_ID,
      environment: env.RELEASE_ENVIRONMENT
    });
  }

  if (env.RELEASE_TAG_OBJECT) assert.ok(env.RELEASE_CI_RUN_ID, "Missing pinned CI run ID");
  const run = resolveRun(env.GITHUB_REPOSITORY, env.GITHUB_SHA, env.RELEASE_CI_RUN_ID);
  const scratch = mkdtempSync(join(env.RUNNER_TEMP, "release-signer."));
  try {
    const certificate = join(scratch, "signer.asc");
    writeFileSync(certificate, env.RELEASE_PUBLIC_KEY, { mode: 0o600 });
    const args = [
      "--repository", env.GITHUB_REPOSITORY,
      "--prefix", packageName,
      "--version", env.RELEASE_VERSION,
      "--commit", env.GITHUB_SHA,
      "--ci-run-id", run,
      "--public-key", certificate,
      "--fingerprint", env.RELEASE_FINGERPRINT
    ];
    if (env.RELEASE_TAG_OBJECT) args.push("--tag-object", env.RELEASE_TAG_OBJECT);
    const { tagObject } = JSON.parse(runScript("verify-tag.mjs", args));
    assert.match(tagObject, /^[a-f0-9]{40}$/);
    runScript("check-rules.mjs", [
      "verify", env.GITHUB_REPOSITORY, env.RELEASE_REPOSITORY_ID, env.RELEASE_OWNER_ID,
      packageName, tagObject
    ]);
    const main = readApi(`repos/${env.GITHUB_REPOSITORY}/branches/main`);
    assert.ok(main.name === "main" && main.protected === true && main.commit?.sha === env.GITHUB_SHA,
      "Protected main advanced during release authorization");
    if (!env.RELEASE_TAG_OBJECT) appendFileSync(env.GITHUB_OUTPUT, "ci-run=" + run + "\n" + `tag-object=${tagObject}\n`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    authorize(process.argv[2], process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
