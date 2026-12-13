import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { verifyTag } from "../scripts/release/verify-tag.mjs";

test("release tag requires a verified commit, protected main history and exact CI", async (context) => {
  const output = join(import.meta.dirname, "..", "dist");
  mkdirSync(output, { recursive: true });
  const cwd = mkdtempSync(join(output, "tag-test-"));
  context.after(() => rmSync(cwd, { recursive: true, force: true }));
  function git(...args: string[]) {
    const result = spawnSync("git", ["--no-replace-objects", ...args], { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    return result.stdout.trim();
  }
  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.name", "Release fixture");
  git("config", "user.email", "owner@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "tag.gpgsign", "false");
  mkdirSync(join(cwd, "packages", "state"), { recursive: true });
  writeFileSync(join(cwd, "packages", "state", "package.json"), '{"name":"@susanbdev/state","version":"0.1.0"}\n');
  git("add", "packages");
  git("commit", "-m", "Fixture release");
  const commit = git("rev-parse", "HEAD");
  const tag = "state/v0.1.0";
  const ref = `refs/tags/${tag}`;
  git("tag", "-a", "-m", "Fixture tag", tag, commit);
  const tagObject = git("rev-parse", ref);

  const repository = "susanbdev/fixture";
  const repoPath = `/repos/${repository}`;
  const tagPath = `${repoPath}/git/ref/tags/${tag}`;
  const branchPath = `${repoPath}/branches/main`;
  const runPath = `${repoPath}/actions/runs/11`;
  const jobPath = `${runPath}/attempts/2/jobs?per_page=100`;
  const repo = { full_name: repository, default_branch: "main" };
  const branch = { name: "main", protected: true, commit: { sha: commit } };
  const ci = { id: 11, path: ".github/workflows/ci.yml", event: "push", head_branch: "main", head_sha: commit,
    repository: repo, head_repository: repo, status: "completed", conclusion: "success", run_attempt: 2 };
  const job = { id: 12, run_id: 11, run_attempt: 2, name: "verify", head_sha: commit, status: "completed", conclusion: "success",
    steps: ["Classify and verify package version changes", "Run full 7-Law verification gate",
    "Verify release archives in React 18 and 19 consumers"]
      .map((name) => ({ name, status: "completed", conclusion: "success" })) };
  const api = new Map<string, unknown>([[repoPath, repo], [tagPath, { ref, object: { type: "tag", sha: tagObject } }],
    [branchPath, branch], [runPath, ci], [jobPath, { total_count: 1, jobs: [job] }]]);
  const policyPath = repoPath + "/rulesets/27139927";
  const policy = {
    id: 27139927, source_type: "Organization", target: "tag", enforcement: "active",
    conditions: { ref_name: { include: ["~ALL"], exclude: [] } }, bypass_actors: [],
    rules: [{ type: "update" }, { type: "deletion" }]
  };
  api.set(policyPath, policy);
  const commitPath = repoPath + "/commits/" + commit;
  const verified = { sha: commit, commit: { verification: { verified: true } }, parents: [{}] };
  api.set(commitPath, verified);
  const options = { repository, prefix: "state", commit, version: "0.1.0", ciRunId: "11" };
  async function verify(overrides: Partial<typeof options> & { tagObject?: string } = {}, replies = api) {
    return verifyTag({ ...options, ...overrides }, { cwd, read: async (path: string) => {
      assert.ok(replies.has(path), `Unexpected GitHub API path ${path}`);
      return replies.get(path);
    } });
  }
  const change = (path: string, response: unknown) => new Map(api).set(path, response);
  const withTag = (object: string, type = "tag") => change(tagPath, { ref, object: { type, sha: object } });

  await context.test("distinguishes invalid package selectors from invalid RC versions before GitHub lookup", async () => {
    for (const prefix of ["STATE", "state/v0.1.1-rc.1", "unknown"]) {
      await assert.rejects(verify({ prefix, version: "0.1.1-rc.1" }, new Map()), /Unknown release package/);
    }
    await assert.rejects(verify({ version: "0.1.1-rc.0" }, new Map()), /X.Y.Z-rc.N/);
  });
  await context.test("requires the active inherited rule on every release authorization", async () => {
    const { bypass_actors, ...visible } = policy;
    const snapshot = { ...visible, updated_at: "2026-11-12T11:29:44.372-06:00" };
    assert.equal((await verify({ tagObject }, change(policyPath, snapshot))).commit, commit);
    await assert.rejects(verify({}, change(policyPath, { ...snapshot, bypass_actors: [{}] })), /organization protection/);
    await assert.rejects(verify({}, change(policyPath, { ...snapshot, updated_at: "2026-11-12T17:29:44.373Z" })),
      /organization protection/);
    await assert.rejects(verify({}, change(policyPath, visible)), /organization protection/);
    for (const changeToRule of [
      { enforcement: "evaluate" }, { target: "branch" }, { bypass_actors: [{}] }, { bypass_actors: undefined },
      { rules: [{ type: "update" }] }, { rules: [{ type: "deletion" }] },
      { conditions: { ref_name: { include: ["~ALL"], exclude: [ref] } } },
      { conditions: { ref_name: { include: ["refs/tags/ui/**"], exclude: [] } } }
    ]) {
      await assert.rejects(verify({ tagObject }, change(policyPath, { ...policy, ...changeToRule })), /organization protection/);
    }
  });
  await context.test("accepts a native annotated or lightweight release tag only on verified commits", async () => {
    assert.deepEqual(await verify(), { repository, tag, tagObject, commit, ciRunId: 11, ciRunAttempt: 2, ciJobId: 12 });
    await assert.rejects(verify({}, change(commitPath, { ...verified, commit: {} })), /verified/);
    await assert.rejects(verify({}, change(commitPath, { ...verified, parents: [{}, {}] })), /single-parent/);
    git("update-ref", ref, commit);
    try {
      assert.equal((await verify({}, withTag(commit, "commit"))).tagObject, commit);
      await assert.rejects(verify({ tagObject }, withTag(commit, "commit")), /release object/);
    } finally {
      git("update-ref", ref, tagObject);
    }
  });
  await context.test("rejects ref mismatches and signed tags with the wrong name", async () => {
    await assert.rejects(verify({ tagObject: "a".repeat(40) }), /release object/);
    git("tag", "-a", "-m", "Other tag", "state/v0.1.1", commit);
    const other = git("rev-parse", "refs/tags/state/v0.1.1");
    git("update-ref", ref, other);
    try {
      await assert.rejects(verify(), /Local tag ref differs/);
      await assert.rejects(verify({}, withTag(other)), /canonical tag and release commit/);
    } finally {
      git("update-ref", ref, tagObject);
    }
  });
  await context.test("requires the exact checkout, signed target and manifest version", async () => {
    const otherCommit = git("commit-tree", git("rev-parse", "HEAD^{tree}"), "-p", commit, "-m", "Different commit");
    await assert.rejects(verify({ commit: otherCommit }), /checkout HEAD/);
    git("tag", "-f", "-a", "-m", "Wrong target", tag, otherCommit);
    try {
      await assert.rejects(verify({}, withTag(git("rev-parse", ref))), /identify the release commit/);
    } finally {
      git("update-ref", ref, tagObject);
    }
    const wrongVersionTag = "state/v1.0.0";
    const wrongVersionRef = `refs/tags/${wrongVersionTag}`;
    git("tag", "-a", "-m", "Wrong version", wrongVersionTag, commit);
    await assert.rejects(verify({ version: "1.0.0" }, change(`${repoPath}/git/ref/tags/${wrongVersionTag}`, {
      ref: wrongVersionRef, object: { type: "tag", sha: git("rev-parse", wrongVersionRef) }
    })), /package manifest/);
  });
  await context.test("does not let Git replacement refs substitute release objects", async () => {
    const other = git("rev-parse", "refs/tags/state/v0.1.1");
    git("replace", tagObject, other);
    try {
      assert.equal((await verify()).tagObject, tagObject);
    } finally {
      git("replace", "-d", tagObject);
    }
  });
  await context.test("allows later main commits only when the exact release remains in protected history", async () => {
    await assert.rejects(verify({}, change(branchPath, { ...branch, protected: false })), /protected main head/);
    const tip = "b".repeat(40);
    const moved = change(branchPath, { ...branch, commit: { sha: tip } });
    const compare = repoPath + "/compare/" + commit + "..." + tip;
    moved.set(compare, { status: "diverged", merge_base_commit: { sha: tip } });
    await assert.rejects(verify({}, moved), /protected main history/);
    moved.set(compare, { status: "ahead", merge_base_commit: { sha: commit } });
    assert.equal((await verify({}, moved)).commit, commit);
    await assert.rejects(verify({}, change(repoPath, { ...repo, default_branch: "development" })), /default branch/);
  });
  await context.test("rejects CI from the wrong commit, workflow, event or repository", async () => {
    for (const patch of [{ head_sha: "c".repeat(40) }, { path: ".github/workflows/other.yml" }, { event: "pull_request" },
      { head_repository: { ...repo, full_name: "fork/fixture" } }, { conclusion: "failure" }]) {
      await assert.rejects(verify({}, change(runPath, { ...ci, ...patch })), /successful push run/);
    }
  });
  await context.test("rejects a stale, failed or skipped exact verify job", async () => {
    for (const patch of [{ run_attempt: 1 }, { conclusion: "failure" },
      { steps: job.steps.map((step, index) => index === 0 ? { ...step, conclusion: "skipped" } : step) },
      { steps: job.steps.map((step, index) => index === 1 ? { ...step, conclusion: "skipped" } : step) }]) {
      await assert.rejects(verify({}, change(jobPath, { total_count: 1, jobs: [{ ...job, ...patch }] })), /successful verify job/);
    }
    await assert.rejects(verify({}, change(jobPath, { total_count: 2, jobs: [job] })), /evidence is incomplete/);
  });
});
