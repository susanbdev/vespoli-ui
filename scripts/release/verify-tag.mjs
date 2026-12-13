import { resolveDistTag, resolveDistribution } from "./prepare.mjs";
import { execFileSync } from "node:child_process";

const sha = /^[0-9a-f]{40}$/;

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

export async function verifyTag(options, { cwd = process.cwd(), read = readGitHub } = {}) {
  const { repository, prefix, commit, ciRunId, tagObject, version: releaseVersion } = options;
  requireEvidence(typeof repository === "string" && /^[a-z\d][a-z\d-]*\/[a-z\d][a-z\d_.-]*$/i.test(repository), "Expected an owner/repository name");
  resolveDistTag(releaseVersion);
  const distribution = resolveDistribution(prefix);
  requireEvidence(sha.test(commit) && (tagObject === undefined || sha.test(tagObject)), "Expected exact lowercase Git object SHAs");
  requireEvidence(/^[1-9]\d*$/.test(ciRunId) && Number.isSafeInteger(Number(ciRunId)), "Expected a positive CI run ID");

  const tag = `${prefix}/v${releaseVersion}`;
  const path = `/repos/${repository}`;
  const ref = `refs/tags/${tag}`;
  // The organization already protects all tags. Recheck that rule on both passes.
  const policy = await read(path + "/rulesets/27139927");
  const refs = policy?.conditions?.ref_name;
  requireEvidence(policy?.id === 27139927 && policy.source_type === "Organization" &&
    policy.target === "tag" && policy.enforcement === "active" &&
    Array.isArray(refs?.include) && refs.include.includes("~ALL") &&
    Array.isArray(refs.exclude) && refs.exclude.length === 0 &&
    // GitHub may omit bypass actors for read-only tokens. Only the exact revision
    // checked with a visible empty list can stand in for that omitted field.
    (Object.hasOwn(policy, "bypass_actors")
      ? Array.isArray(policy.bypass_actors) && policy.bypass_actors.length === 0
      : Date.parse(policy.updated_at) === Date.parse("2026-11-12T17:29:44.372Z")) &&
    Array.isArray(policy.rules) && ["update", "deletion"].every((type) => policy.rules.some((rule) => rule.type === type)),
    "Expected the existing organization protection against moving or deleting tags");
  const remoteTag = await read(`${path}/git/ref/tags/${tag}`);
  const exactTag = remoteTag?.object?.sha;
  requireEvidence(remoteTag?.ref === ref && ["commit", "tag"].includes(remoteTag.object?.type) && sha.test(exactTag) &&
    (tagObject === undefined || exactTag === tagObject), "GitHub tag ref differs from the release object");

  // GitHub can create a lightweight tag at publication or use an existing annotated tag.
  const git = (...args) => execFileSync("git", ["--no-replace-objects", ...args], { cwd, encoding: "utf8" });
  requireEvidence(git("rev-parse", "--verify", ref).trim() === exactTag, "Local tag ref differs from GitHub");
  requireEvidence(git("rev-parse", "--verify", "HEAD").trim() === commit, "Local checkout HEAD differs from the release commit");
  requireEvidence(git("rev-parse", "--verify", ref + "^{commit}").trim() === commit, "Tag must identify the release commit");
  if (remoteTag.object.type === "tag") {
    requireEvidence(git("cat-file", "tag", exactTag).startsWith("object " + commit + "\ntype commit\ntag " + tag + "\n"),
      "Annotated tag must directly name the canonical tag and release commit");
  } else requireEvidence(exactTag === commit, "Lightweight tag differs from the commit");
  const source = await read(path + "/commits/" + commit);
  requireEvidence(source.sha === commit && source.commit?.verification?.verified === true && source.parents?.length === 1,
    "Expected a verified, single-parent release commit");
  const manifest = JSON.parse(git("show", `${commit}:packages/${prefix}/package.json`));
  requireEvidence(manifest?.name === distribution.name, "Signed tag names the wrong distribution");
  requireEvidence(manifest?.version === releaseVersion, "Signed release version does not match the package manifest");

  const repo = await read(path);
  requireEvidence(repo?.full_name === repository && repo.default_branch === "main", "GitHub repository must use main as its default branch");
  const branch = await read(`${path}/branches/main`);
  requireEvidence(branch?.name === "main" && branch.protected === true && sha.test(branch.commit?.sha),
    "Expected a protected main head");
  if (branch.commit.sha !== commit) {
    const history = await read(path + "/compare/" + commit + "..." + branch.commit.sha);
    requireEvidence(history.status === "ahead" && history.merge_base_commit?.sha === commit,
      "Release commit must be in protected main history");
  }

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

  return { repository, tag, tagObject: exactTag, commit, ciRunId: runId, ciRunAttempt: ci.run_attempt, ciJobId: job.id };
}
