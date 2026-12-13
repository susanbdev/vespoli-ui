import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { bumpVersion, checkRelease, packageIds, planRelease, prepareRelease, resolveDistTag } from "../scripts/release/prepare.mjs";

const manifestPath = "packages/state/package.json";
const changelogPath = "packages/state/CHANGELOG.md";
const originalLog = "# Changelog\n\n## [0.1.0]\n\n- Initial state package.\n";
const manifest = { name: "@susanbdev/state", version: "0.1.0", description: "Stores." };

function fixture(t: TestContext, log = true) {
  const output = join(import.meta.dirname, "../packages/state/dist");
  mkdirSync(output, { recursive: true });
  const repo = mkdtempSync(join(output, "release-test-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  function git(...args: string[]) {
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  }
  function commit(subject = "Release fixture") {
    git("add", ".");
    git("-c", "user.name=Release Test", "-c", "user.email=release@example.invalid",
      "commit", "--quiet", "--no-gpg-sign", "-m", subject);
    return git("rev-parse", "HEAD");
  }
  function write(file: string, value: string) {
    writeFileSync(join(repo, file), value);
  }

  mkdirSync(join(repo, "packages/state"), { recursive: true });
  git("init", "--quiet");
  write(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  if (log) write(changelogPath, originalLog);
  const base = commit();
  return { repo, base, git, commit, write };
}

test("automatic planning scopes changes and version classification to the selected package", t => {
  const context = fixture(t);
  const plan = (base: string) => planRelease({ repo: context.repo, base, packageId: "state" });
  mkdirSync(join(context.repo, "packages/ui"));
  context.write("packages/ui/README.md", "Component");
  const other = context.commit("feat!: change UI");
  assert.throws(() => plan(other), /No package changes/);
  context.write("packages/state/README.md", "Records");
  assert.deepEqual(plan(context.commit("fix(state): refresh records")), { bump: "patch", notes: "fix(state): refresh records" });
  context.write("packages/state/README.md", "Selectors");
  const minor = plan(context.commit("feat(state): add selectors"));
  assert.equal(minor.bump, "minor");
  assert.ok(!minor.notes.includes("UI"));
  context.write("packages/state/README.md", "New signature");
  const major = context.commit("feat(state)!: change signature");
  assert.equal(plan(major).bump, "major");
  let head = major;
  for (let index = 0; index < 50; index++) {
    context.write("packages/state/README.md", "Update " + index);
    head = context.commit("fix: improve records " + index);
  }
  assert.equal(plan(head).bump, "major");
});

test("increments one stable SemVer level exactly", () => {
  assert.equal(bumpVersion("0.1.0", "patch"), "0.1.1");
  assert.equal(bumpVersion("2.9.15", "minor"), "2.10.0");
  assert.equal(bumpVersion("2.9.15", "major"), "3.0.0");
  for (const value of ["v1.2.3", "01.2.3", "1.2.3\n", "1.2.3-beta", "1.2.3+build", "1.2", "9007199254740992.0.1"]) {
    assert.throws(() => bumpVersion(value, "patch"));
  }
  assert.throws(() => bumpVersion("1.2.3", "invented"), /Choose patch, minor, or major/);
  assert.throws(() => bumpVersion("1.2.9007199254740991", "patch"), /safe integer range/);
});

test("isolates successive RCs and stabilization, with a deterministic npm channel", (t) => {
  const context = fixture(t);
  let base = context.base;
  for (const [bump, version, channel] of [
    ["rc", "0.1.1-rc.1", "next"], ["rc", "0.1.1-rc.2", "next"], ["stable", "0.1.1", "latest"]
  ]) {
    const plan = prepareRelease({ ...context, base, bump, notes: "Package for external consumption." });
    const head = context.commit();
    assert.equal(plan.version, version);
    assert.equal(resolveDistTag(plan.version), channel);
    assert.deepEqual(checkRelease({ ...context, base, head }), plan);
    base = head;
  }
  for (const value of ["1.0.0-rc.0", "1.0.0-rc.01", "1.0.0-rc.1\n", "1.0.0-beta.1", "1.0.0-rc.9007199254740992"]) {
    assert.throws(() => resolveDistTag(value));
  }
  assert.throws(() => bumpVersion("0.1.1", "stable"));
  assert.throws(() => bumpVersion("0.1.1-rc.1", "patch"));
  assert.throws(() => bumpVersion("0.1.1-rc.9007199254740991", "rc"));
});

test("prepares two release files and validates the release PR and merged revision", (t) => {
  const context = fixture(t);
  const notes = "Improve the state runtime.\r\n- Document use of record collections.\r\n";
  const release = prepareRelease({ ...context, bump: "minor", notes });
  assert.deepEqual(release, {
    release: true, version: "0.2.0", tag: "state/v0.2.0",
    branch: "chore/release/state-v0.2.0", bump: "minor"
  });
  assert.equal(context.git("diff", "--name-only"), changelogPath + "\n" + manifestPath);
  assert.deepEqual(JSON.parse(readFileSync(join(context.repo, manifestPath), "utf8")), {
    ...manifest, version: "0.2.0"
  });
  assert.equal(readFileSync(join(context.repo, changelogPath), "utf8"),
    "# Changelog\n\n## [0.2.0]\n\n- Improve the state runtime.\n- Document use of record collections.\n\n" +
    originalLog.slice("# Changelog\n\n".length));
  assert.throws(() => prepareRelease({ ...context, bump: "patch", notes }), /clean checkout/);
  const head = context.commit();
  assert.deepEqual(checkRelease({ ...context, head, branch: release.branch }), release);
  assert.deepEqual(checkRelease({ ...context, head }), release);
  assert.deepEqual(checkRelease({ ...context, head, branch: "feature/state" }), release);
  assert.throws(() => checkRelease({ ...context, head, branch: "chore/release/state-v1.0.0" }), /Expected release branch/);
  assert.throws(() => checkRelease({ ...context, head: "HEAD" }), /full Git commit ID/);
});

test("checks an initial changelog adoption and ordinary package changes", (t) => {
  const context = fixture(t, false);
  context.write(changelogPath, originalLog);
  const adopted = context.commit();
  assert.deepEqual(checkRelease({ ...context, head: adopted, branch: "chore/state-pipeline" }),
    { release: false, adoptedChangelog: true });

  context.write(manifestPath, JSON.stringify({ ...manifest, description: "Updated description" }, null, 2) + "\n");
  const ordinary = context.commit();
  assert.deepEqual(checkRelease({ ...context, base: adopted, head: ordinary, branch: "feature/docs" }),
    { release: false });
  assert.throws(() => checkRelease({ ...context, base: adopted, head: ordinary, branch: "chore/release/state-v0.1.1" }),
    /release branch must advance/);

  context.write(changelogPath, originalLog.replace("Initial", "Changed"));
  const changed = context.commit();
  assert.throws(() => checkRelease({ ...context, base: adopted, head: changed }), /require a version bump/);
});

test("rejects skipped versions, altered manifest fields, and release side edits", (t) => {
  const context = fixture(t);
  const version = "0.1.1";
  const end = originalLog.slice("# Changelog\n\n".length);
  context.write(manifestPath, JSON.stringify({ ...manifest, version: "0.1.3" }, null, 2) + "\n");
  context.write(changelogPath, "# Changelog\n\n## [0.1.3]\n\n- Change.\n\n" + end);
  const skipped = context.commit();
  assert.throws(() => checkRelease({ ...context, head: skipped }), /exact patch, minor, or major/);

  context.write(manifestPath, JSON.stringify({ ...manifest, version, description: "Unexpected" }, null, 2) + "\n");
  context.write(changelogPath, "# Changelog\n\n## [0.1.1]\n\n- Change.\n\n" + end);
  const manifestEdit = context.commit();
  assert.throws(() => checkRelease({ ...context, head: manifestEdit }), /Only the package version/);

  context.write(manifestPath, JSON.stringify({ ...manifest, version }, null, 2) + "\n");
  context.write("unrelated.md", "Extra change.\n");
  const unrelated = context.commit();
  assert.throws(() => checkRelease({ ...context, head: unrelated }), /may change only/);
});

test("requires the current protected base and exact changelog history", (t) => {
  const context = fixture(t);
  prepareRelease({ ...context, bump: "patch", notes: "Release notes." });
  const release = context.commit();
  context.write(changelogPath, readFileSync(join(context.repo, changelogPath), "utf8").replace("Initial", "Edited"));
  const changedHistory = context.commit();
  assert.throws(() => checkRelease({ ...context, head: changedHistory }), /Preserve the existing changelog history/);

  context.git("checkout", "--quiet", "--detach", context.base);
  context.write("README.md", "Main advanced.\n");
  const advanced = context.commit();
  assert.throws(() => checkRelease({ ...context, base: advanced, head: release }), /current protected base/);
});

test("rejects missing and malformed notes before touching release metadata", (t) => {
  const context = fixture(t);
  for (const notes of ["\n ", "line\0control", "non-ASCII \u00e9"]) {
    assert.throws(() => prepareRelease({ ...context, bump: "patch", notes }), /release note|Release notes/);
  }
  assert.equal(context.git("status", "--porcelain=v1"), "");
});

test("each workspace release changes only its version, changelog and matching lock entry", (t) => {
  for (const packageId of packageIds.filter(id => id !== "state")) {
    const { repo, write, commit } = fixture(t);
    const folder = "packages/" + packageId;
    mkdirSync(join(repo, folder));
    const data = { name: "@susanbdev/" + packageId, version: manifest.version };
    write(folder + "/package.json", JSON.stringify(data, null, 2) + "\n");
    write(folder + "/CHANGELOG.md", originalLog);
    const lock = { packages: { [folder]: data, other: { version: "2.0.0" } } };
    write("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
    const base = commit();
    const release = prepareRelease({ repo, base, packageId, bump: "patch", notes: "Test the installed package." });
    const head = commit();
    assert.equal(release.tag, packageId + "/v0.1.1");
    assert.deepEqual(checkRelease({ repo, base, head, packageId, branch: release.branch }), release);
    assert.deepEqual(checkRelease({ repo, base, head, packageId }), release);
    assert.throws(() => checkRelease({ repo, base, head, packageId, branch: "chore/release/state-v0.1.1" }));
    data.version = release.version;
    lock.packages.other.version = "2.0.1";
    write("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
    const invalid = commit();
    assert.throws(() => checkRelease({ repo, base, head: invalid, packageId }), /workspace version/);
  }
});
