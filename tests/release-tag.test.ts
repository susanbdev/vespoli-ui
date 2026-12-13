import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { verifyTag } from "../scripts/release/verify-tag.mjs";

test("release tag requires pinned signature, exact protected main and successful CI", async (context) => {
  const output = join(import.meta.dirname, "..", "dist");
  mkdirSync(output, { recursive: true });
  const cwd = mkdtempSync(join(output, "tag-test-"));
  const keyHome = join(cwd, "keys");
  mkdirSync(keyHome, { mode: 0o700 });
  context.after(() => {
    spawnSync("gpgconf", ["--homedir", keyHome, "--kill", "gpg-agent"]);
    rmSync(cwd, { recursive: true, force: true });
  });

  const program = join(cwd, "fixture-gpg");
  writeFileSync(program, `#!/bin/sh
exec gpg --no-options --batch --homedir "$TAG_FIXTURE_KEYS" "$@"
`, { mode: 0o700 });
  const env = { ...process.env, TMPDIR: cwd, TAG_FIXTURE_KEYS: keyHome };
  function execute(command: string, args: string[], input?: string): string {
    const result = spawnSync(command, args, { cwd, env, input, encoding: "utf8" });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    return result.stdout;
  }
  const gpg = (...args: string[]) => execute(program, args);
  const git = (...args: string[]) => execute("git", ["--no-replace-objects", ...args]).trim();
  const readFingerprints = () => gpg("--with-colons", "--list-secret-keys")
    .split("\n").filter((line) => line.startsWith("fpr:")).map((line) => line.split(":")[9]!);
  gpg("--pinentry-mode", "loopback", "--passphrase", "", "--quick-generate-key", "Fixture <owner@example.invalid>", "ed25519", "cert", "0");
  const [owner] = readFingerprints();
  assert.match(owner!, /^[A-F0-9]{40}$/);
  gpg("--pinentry-mode", "loopback", "--passphrase", "", "--quick-add-key", owner!, "ed25519", "sign", "0");
  const [, signer] = readFingerprints();
  assert.match(signer!, /^[A-F0-9]{40}$/);
  const publicKey = join(cwd, "owner.asc");
  writeFileSync(publicKey, gpg("--armor", "--export", owner!));

  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.name", "Release fixture");
  git("config", "user.email", "owner@example.invalid");
  git("config", "user.signingkey", `${signer}!`);
  git("config", "gpg.format", "openpgp");
  git("config", "gpg.openpgp.program", program);
  git("config", "commit.gpgsign", "false");
  git("config", "tag.gpgsign", "false");
  mkdirSync(join(cwd, "packages", "state"), { recursive: true });
  writeFileSync(join(cwd, "packages", "state", "package.json"), '{"name":"@susanbdev/state","version":"0.1.0"}\n');
  git("add", "packages");
  git("commit", "-m", "Fixture release");
  const commit = git("rev-parse", "HEAD");
  const tag = "state/v0.1.0";
  const ref = `refs/tags/${tag}`;
  git("tag", "-s", "-m", "Fixture tag", tag, commit);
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
  const options = { repository, prefix: "state", commit, version: "0.1.0", ciRunId: "11", publicKey, fingerprint: owner };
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
  await context.test("accepts a verified signing subkey of the pinned primary certificate", async () => {
    assert.deepEqual(await verify(), { repository, tag, tagObject, commit, signer, owner, ciRunId: 11, ciRunAttempt: 2, ciJobId: 12 });
  });
  await context.test("rejects unsigned and lightweight tags", async () => {
    git("tag", "-f", "-a", "-m", "Unsigned fixture", tag, commit);
    try {
      await assert.rejects(verify({}, withTag(git("rev-parse", ref))), /git verify-tag/);
      git("update-ref", ref, commit);
      await assert.rejects(verify({}, withTag(commit, "commit")), /annotated tag object/);
    } finally {
      git("update-ref", ref, tagObject);
    }
  });
  await context.test("rejects tampering and signer fingerprint mismatches", async () => {
    const body = git("cat-file", "tag", tagObject).replace("Fixture tag", "Altered fixture");
    const altered = execute("git", ["hash-object", "-w", "-t", "tag", "--stdin"], body + "\n").trim();
    git("update-ref", ref, altered);
    try {
      await assert.rejects(verify({}, withTag(altered)), /git verify-tag/);
    } finally {
      git("update-ref", ref, tagObject);
    }
    await assert.rejects(verify({ fingerprint: signer }), /primary fingerprint/);
    await assert.rejects(verify({ fingerprint: owner!.slice(-16) }), /full fingerprint/);
  });
  await context.test("rejects ref mismatches and signed tags with the wrong name", async () => {
    await assert.rejects(verify({ tagObject: "a".repeat(40) }), /exact annotated tag object/);
    git("tag", "-s", "-m", "Other tag", "state/v0.1.1", commit);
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
    git("tag", "-f", "-s", "-m", "Wrong target", tag, otherCommit);
    try {
      await assert.rejects(verify({}, withTag(git("rev-parse", ref))), /canonical tag and release commit/);
    } finally {
      git("update-ref", ref, tagObject);
    }
    const wrongVersionTag = "state/v1.0.0";
    const wrongVersionRef = `refs/tags/${wrongVersionTag}`;
    git("tag", "-s", "-m", "Wrong version", wrongVersionTag, commit);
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
  await context.test("rejects an unprotected or moved main and a different default branch", async () => {
    await assert.rejects(verify({}, change(branchPath, { ...branch, protected: false })), /protected main head/);
    await assert.rejects(verify({}, change(branchPath, { ...branch, commit: { sha: "b".repeat(40) } })), /protected main head/);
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
