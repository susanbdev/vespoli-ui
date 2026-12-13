import { resolveDistribution } from "./prepare.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const sha = /^[0-9a-f]{40}$/;
const fingerprint = /^(?:[0-9A-F]{40}|[0-9A-F]{64})$/;
const version = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

function requireEvidence(condition, message) {
  if (!condition) throw new Error(message);
}

async function readGitHub(path) {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const headers = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`https://api.github.com${path}`, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(15_000)
  });
  requireEvidence(response.ok, `GitHub read ${path} failed with HTTP ${response.status}`);
  return response.json();
}

function run(command, args, cwd, env, failure) {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  requireEvidence(!result.error && result.status === 0, failure);
  return result;
}

function verifySignature(cwd, tagObject, certificate, owner) {
  const parent = process.env.RUNNER_TEMP || join(cwd, "dist");
  mkdirSync(parent, { recursive: true });
  const home = mkdtempSync(join(parent, "release-tag-"));
  try {
    const keyring = join(home, "owner.gpg");
    const verifier = join(home, "verify-openpgp");
    const env = { ...process.env, TMPDIR: home, RELEASE_GPG_HOME: home, RELEASE_GPG_KEYRING: keyring };
    run("gpg", ["--no-options", "--batch", "--homedir", home, "--dearmor", "--output", keyring, "--", certificate],
      cwd, env, "Could not read the configured OpenPGP certificate");
    writeFileSync(verifier, `#!/bin/sh
set -eu
test "$#" -eq 5
test "$1" = --keyid-format=long
test "$2" = --status-fd=1
test "$3" = --verify
test "$5" = -
exec gpgv --homedir "$RELEASE_GPG_HOME" --keyring "$RELEASE_GPG_KEYRING" --status-fd=1 "$4" "$5"
`, { mode: 0o700 });
    const { stderr } = run("git", ["--no-replace-objects", "-c", "gpg.format=openpgp", "-c", `gpg.openpgp.program=${verifier}`,
      "-c", "gpg.ssh.program=/bin/false", "-c", "gpg.x509.program=/bin/false", "verify-tag", "--raw", tagObject],
    cwd, env, "git verify-tag could not verify the signed tag with the configured certificate");
    const events = stderr.split("\n").filter((line) => line.startsWith("[GNUPG:] "))
      .map((line) => line.slice("[GNUPG:] ".length).split(" "));
    const signatures = events.filter(([name]) => name === "VALIDSIG");
    const good = events.filter(([name]) => name === "GOODSIG");
    requireEvidence(signatures.length === 1 && good.length === 1 &&
      !events.some(([name]) => /^(BADSIG|ERRSIG|NO_PUBKEY|REVKEYSIG|EXPKEYSIG|EXPSIG|KEYEXPIRED|KEYREVOKED|SIGEXPIRED)$/.test(name)),
    "git verify-tag did not report exactly one valid OpenPGP signature");
    const [, signer, , , , , , , , , primary = signer] = signatures[0];
    requireEvidence(fingerprint.test(signer) && primary === owner, "Tag signer does not match the configured primary fingerprint");
    return signer;
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
}

export async function verifyTag(options, { cwd = process.cwd(), read = readGitHub } = {}) {
  const { repository, prefix, commit, publicKey, ciRunId, tagObject, version: releaseVersion } = options;
  const owner = options.fingerprint?.toUpperCase();
  requireEvidence(typeof repository === "string" && /^[a-z\d][a-z\d-]*\/[a-z\d][a-z\d_.-]*$/i.test(repository), "Expected an owner/repository name");
  requireEvidence(typeof prefix === "string" && /^[a-z][a-z\d-]*$/.test(prefix) && version.test(releaseVersion), "Expected a tag prefix and version X.Y.Z");
  requireEvidence(sha.test(commit) && (tagObject === undefined || sha.test(tagObject)), "Expected exact lowercase Git object SHAs");
  requireEvidence(typeof publicKey === "string" && publicKey.length > 0 && fingerprint.test(owner), "Expected an OpenPGP public certificate and full fingerprint");
  requireEvidence(/^[1-9]\d*$/.test(ciRunId) && Number.isSafeInteger(Number(ciRunId)), "Expected a positive CI run ID");

  const tag = `${prefix}/v${releaseVersion}`;
  const path = `/repos/${repository}`;
  const ref = `refs/tags/${tag}`;
  const remoteTag = await read(`${path}/git/ref/tags/${tag}`);
  const exactTag = remoteTag?.object?.sha;
  requireEvidence(remoteTag?.ref === ref && remoteTag.object?.type === "tag" && sha.test(exactTag) &&
    (tagObject === undefined || exactTag === tagObject), "GitHub tag ref does not match the exact annotated tag object");

  const git = (...args) => run("git", ["--no-replace-objects", ...args], cwd, process.env, "Could not read the exact local release Git object").stdout;
  requireEvidence(git("rev-parse", "--verify", ref).trim() === exactTag, "Local tag ref differs from GitHub's annotated tag object");
  requireEvidence(git("rev-parse", "--verify", "HEAD").trim() === commit, "Local checkout HEAD differs from the release commit");
  requireEvidence(git("cat-file", "-t", exactTag).trim() === "tag" &&
    git("cat-file", "tag", exactTag).startsWith(`object ${commit}\ntype commit\ntag ${tag}\n`),
  "Annotated tag must directly name the canonical tag and release commit");
  const signer = verifySignature(cwd, exactTag, resolve(cwd, publicKey), owner);
  const manifest = JSON.parse(git("show", `${commit}:packages/${prefix}/package.json`));
  requireEvidence(manifest?.name === resolveDistribution(prefix).name, "Signed tag names the wrong distribution");
  requireEvidence(manifest?.version === releaseVersion, "Signed release version does not match the package manifest");

  const repo = await read(path);
  requireEvidence(repo?.full_name === repository && repo.default_branch === "main", "GitHub repository must use main as its default branch");
  const branch = await read(`${path}/branches/main`);
  requireEvidence(branch?.name === "main" && branch.protected === true && branch.commit?.sha === commit,
    "Release commit must be the current protected main head");

  const runId = Number(ciRunId);
  const ci = await read(`${path}/actions/runs/${runId}`);
  requireEvidence(ci?.id === runId && ci.path === ".github/workflows/ci.yml" && ci.event === "push" &&
    ci.head_branch === "main" && ci.head_sha === commit && ci.repository?.full_name === repository &&
    ci.head_repository?.full_name === repository && ci.status === "completed" && ci.conclusion === "success" &&
    Number.isSafeInteger(ci.run_attempt) && ci.run_attempt > 0, "CI must be a successful push run for this exact main commit");
  const jobPage = await read(`${path}/actions/runs/${runId}/attempts/${ci.run_attempt}/jobs?per_page=100`);
  const jobs = jobPage?.jobs;
  requireEvidence(Array.isArray(jobs) && jobs.length === jobPage.total_count, "GitHub CI job evidence is incomplete");
  const verify = jobs.filter((job) => job.name === "verify");
  const job = verify[0];
  const requiredSteps = ["Classify and verify package version changes", "Run full 7-Law verification gate",
    "Verify release archives in React 18 and 19 consumers"];
  requireEvidence(verify.length === 1 && Number.isSafeInteger(job.id) && job.run_id === runId &&
    job.run_attempt === ci.run_attempt && job.head_sha === commit && job.status === "completed" && job.conclusion === "success" &&
    requiredSteps.every((name) => job.steps?.some((step) => step.name === name && step.status === "completed" && step.conclusion === "success")),
  "Exact CI run attempt must have a successful verify job, version classification and full verification step");

  return { repository, tag, tagObject: exactTag, commit, signer, owner, ciRunId: runId, ciRunAttempt: ci.run_attempt, ciJobId: job.id };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: Object.fromEntries([
      "repository", "prefix", "version", "commit", "ci-run-id", "public-key", "fingerprint", "tag-object"
    ].map((name) => [name, { type: "string" }])) });
    const proof = await verifyTag({ ...values,
      ciRunId: values["ci-run-id"], publicKey: values["public-key"], tagObject: values["tag-object"] });
    console.log(JSON.stringify(proof));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
