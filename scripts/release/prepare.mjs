import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

// This file is also run directly from the protected base by CI. Keep it standalone.
export const packageIds = Object.freeze(["state", "ui", "contracts", "data", "lifecycle", "styled", "styled-compiler"]);
export const releaseWorkflow = ".github/workflows/publish.yml";

export function resolveDistribution(id) {
  if (!packageIds.includes(id)) throw new Error("Unknown release package");
  return {
    name: "@susanbdev/" + id, directory: "packages/" + id
  };
}

const title = "# Changelog\n\n";
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?$/;
const bumps = ["major", "minor", "patch"];

function parseVersion(version) {
  const match = typeof version === "string" && version.match(versionPattern);
  if (!match || match[0] !== version) throw new Error("Expected a release version X.Y.Z or X.Y.Z-rc.N");
  const numbers = match.slice(1, 4).map(Number);
  const rc = Number(match[4] ?? 0);
  if (![...numbers, rc].every(Number.isSafeInteger)) throw new Error("SemVer component exceeds the safe integer range");
  return { numbers, rc };
}

export function resolveDistTag(version) {
  return parseVersion(version).rc ? "next" : "latest";
}

// Only these two products have an approved initial distribution boundary.
export function resolveRelease(tag, prerelease) {
  const match = typeof tag === "string" && /^(ui|state)\/v(.+)$/.exec(tag);
  if (!match || match[0] !== tag) throw new Error("Expected a UI or State release tag");
  const [, packageId, version] = match;
  const channel = resolveDistTag(version);
  if ((channel === "next") !== prerelease) throw new Error("GitHub prerelease flag differs from the package version");
  return { packageId, version, channel, ...resolveDistribution(packageId) };
}

function increment(value) {
  if (value === Number.MAX_SAFE_INTEGER) throw new Error("SemVer bump exceeds the safe integer range");
  return value + 1;
}

export function bumpVersion(version, bump) {
  const { numbers, rc } = parseVersion(version);
  if (rc) {
    if (bump === "stable") return numbers.join(".");
    if (bump === "rc") return numbers.join(".") + "-rc." + increment(rc);
    throw new Error("Advance the release candidate or explicitly select stable");
  }
  if (bump === "rc") return bumpVersion(version, "patch") + "-rc.1";
  const index = bumps.indexOf(bump);
  if (index === -1) throw new Error("Choose patch, minor, or major for stable releases, or rc");
  return numbers.map((value, part) => part === index ? increment(value) : part < index ? value : 0).join(".");
}

function checkPackage(packageId) {
  if (typeof packageId !== "string" || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(packageId) ||
      /[\r\n]/.test(packageId)) throw new Error("Expected a package directory name");
  return resolveDistribution(packageId).directory;
}

function identifyRelease(packageId, version, bump) {
  return {
    release: true,
    version,
    tag: `${packageId}/v${version}`,
    branch: `chore/release/${packageId}-v${version}`,
    bump
  };
}

function git(repo, args) {
  return execFileSync("git", ["--no-replace-objects", "-C", repo, ...args], { encoding: "utf8" });
}

function requireCommit(repo, revision) {
  if (typeof revision !== "string" || revision.length !== 40 || !/^[a-f0-9]+$/.test(revision) ||
      git(repo, ["rev-parse", "--verify", `${revision}^{commit}`]).trim() !== revision) {
    throw new Error("Pass the full Git commit ID for the release comparison");
  }
}

function readBlob(repo, revision, name, optional = false) {
  const entry = git(repo, ["ls-tree", "-z", revision, "--", name]);
  if (!entry && optional) return;
  const header = /^100644 blob ([a-f0-9]{40})\t/.exec(entry);
  if (!header || entry.slice(header[0].length) !== name + "\0") {
    throw new Error(`Expected regular release metadata at ${name}`);
  }
  return git(repo, ["cat-file", "blob", header[1]]);
}

function readManifest(raw) {
  const manifest = JSON.parse(raw);
  if (!manifest || typeof manifest.name !== "string" || !manifest.name) throw new Error("Package name is missing");
  parseVersion(manifest.version);
  return manifest;
}

function serializeManifest(manifest, version) {
  return JSON.stringify({ ...manifest, version }, null, 2) + "\n";
}

function entry(version, notes) {
  return `## [${version}]\n\n${notes.map((note) => "- " + note).join("\n")}\n`;
}

function checkNote(note) {
  if (!note || note.trim() !== note || /[^ -~]/.test(note)) {
    throw new Error("Release notes must be nonempty lines of printable ASCII");
  }
}

function parseNotes(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const notes = lines.map((line) => line.startsWith("- ") ? line.slice(2) : line);
  if (!notes.length) throw new Error("Supply at least one release note");
  notes.forEach(checkNote);
  return notes;
}

function checkEntry(text, version) {
  const heading = `## [${version}]\n\n`;
  if (!text.startsWith(heading) || !text.endsWith("\n")) throw new Error("Changelog entry must match the version");
  const bullets = text.slice(heading.length, -1).split("\n");
  for (const bullet of bullets) {
    if (!bullet.startsWith("- ")) throw new Error("Changelog entry must contain only release-note bullets");
    checkNote(bullet.slice(2));
  }
}

function checkCurrentLog(text, version) {
  const heading = `${title}## [${version}]\n\n`;
  if (!text.startsWith(heading)) throw new Error("Changelog must begin with the current version");
  const boundary = text.indexOf("\n\n## [", heading.length);
  checkEntry(boundary < 0 ? text.slice(title.length) : text.slice(title.length, boundary + 1), version);
}

function readRelease(repo, revision, packageId) {
  requireCommit(repo, revision);
  const folder = checkPackage(packageId);
  const manifestPath = `${folder}/package.json`;
  const logPath = `${folder}/CHANGELOG.md`;
  const rawManifest = readBlob(repo, revision, manifestPath);
  return {
    manifestPath, logPath, rawManifest,
    manifest: readManifest(rawManifest),
    changelog: readBlob(repo, revision, logPath, true)
  };
}

function updateWorkspaceLock(repo, base, previous, version) {
  if (previous.manifestPath === "packages/state/package.json") return null;
  const raw = readBlob(repo, base, "package-lock.json");
  const lock = JSON.parse(raw);
  const entry = lock.packages[dirname(previous.manifestPath)];
  if (entry?.name !== previous.manifest.name || entry.version !== previous.manifest.version) {
    throw new Error("Release workspace differs from the lockfile");
  }
  entry.version = version;
  return { path: "package-lock.json", raw, next: JSON.stringify(lock, null, 2) + "\n" };
}

function checkBaseIsAncestor(repo, base, head) {
  const result = spawnSync("git", ["--no-replace-objects", "-C", repo, "merge-base", "--is-ancestor", base, head]);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Regenerate the release from the current protected base");
}

export function checkRelease({ repo, base, head, branch, packageId = "state" }) {
  const previous = readRelease(repo, base, packageId);
  const candidate = readRelease(repo, head, packageId);
  const version = candidate.manifest.version;
  const original = previous.manifest.version;
  const releaseBranch = branch?.startsWith(`chore/release/${packageId}-v`);

  if (version === original) {
    if (releaseBranch) throw new Error("A release branch must advance the package version");
    if (candidate.changelog === previous.changelog) return { release: false };
    if (previous.changelog === undefined && candidate.changelog !== undefined) {
      if (!candidate.changelog.startsWith(title)) throw new Error("Changelog title is missing");
      checkEntry(candidate.changelog.slice(title.length), original);
      return { release: false, adoptedChangelog: true };
    }
    throw new Error("Changelog changes require a version bump");
  }

  const { numbers, rc } = parseVersion(original);
  const choices = rc ? ["stable"] : bumps.filter((_, index) => numbers[index] < Number.MAX_SAFE_INTEGER);
  if ((rc || numbers[2]) < Number.MAX_SAFE_INTEGER) choices.push("rc");
  const bump = choices.find((choice) => bumpVersion(original, choice) === version);
  if (!bump) throw new Error("Expected an exact patch, minor, or major bump, next RC or explicit stabilization");
  const result = identifyRelease(packageId, version, bump);
  if (branch?.startsWith("chore/release/") && branch !== result.branch) {
    throw new Error("Expected release branch " + result.branch);
  }
  checkBaseIsAncestor(repo, base, head);

  const changed = new Set(git(repo, ["diff", "--no-renames", "--name-only", "-z", base, head, "--"]).split("\0").filter(Boolean));
  const lock = updateWorkspaceLock(repo, base, previous, version);
  if (lock && (!changed.delete(lock.path) || readBlob(repo, head, lock.path) !== lock.next)) {
    throw new Error("Only the selected workspace version may change in the release lockfile");
  }
  if (changed.size !== 2 || !changed.has(previous.manifestPath) || !changed.has(previous.logPath)) {
    throw new Error("Release commits may change only the package manifest and changelog plus its workspace version");
  }
  if (candidate.rawManifest !== serializeManifest(previous.manifest, version)) {
    throw new Error("Only the package version may change in a release manifest");
  }
  if (previous.changelog === undefined || candidate.changelog === undefined) {
    throw new Error("A release requires an existing changelog");
  }
  checkCurrentLog(previous.changelog, original);
  const history = "\n" + previous.changelog.slice(title.length);
  if (!candidate.changelog.startsWith(title) || !candidate.changelog.endsWith(history)) {
    throw new Error("Preserve the existing changelog history exactly");
  }
  checkEntry(candidate.changelog.slice(title.length, -history.length), version);
  return result;
}

function replaceReleaseFiles(repo, previous, nextManifest, nextLog, lock) {
  const files = [
    { path: previous.manifestPath, raw: previous.rawManifest, next: nextManifest },
    { path: previous.logPath, raw: previous.changelog, next: nextLog }
  ];
  if (lock) files.push(lock);
  const staging = join(repo, dirname(previous.manifestPath), ".release-prep");
  mkdirSync(staging, { mode: 0o700 });
  const changed = [];
  try {
    for (const [index, file] of files.entries()) {
      const target = join(repo, file.path);
      if (!lstatSync(target).isFile() || readFileSync(target, "utf8") !== file.raw) {
        throw new Error("Release files must match the selected base exactly");
      }
      writeFileSync(join(staging, index + ".before"), file.raw);
      writeFileSync(join(staging, index + ".after"), file.next);
    }
    for (const [index, file] of files.entries()) {
      const target = join(repo, file.path);
      renameSync(join(staging, index + ".after"), target);
      changed.push({ index, target });
    }
  } catch (error) {
    for (const { index, target } of changed.reverse()) renameSync(join(staging, index + ".before"), target);
    throw error;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

// Use the selected package's last version edit as its history boundary.
// A release of another workspace cannot contribute a bump or a changelog entry.
export function planRelease({ repo, base, packageId, bump = "auto" }) {
  const { manifest, manifestPath } = readRelease(repo, base, packageId);
  const previous = git(repo, ["log", "-1", "--format=%H", "-G", '^  "version":', base, "--", manifestPath]).trim();
  if (!previous) throw new Error("Missing package version history");
  // Classify all subjects in the range. The Git subprocess buffer rejects oversized output.
  const changes = git(repo, ["log", "--no-merges", "--format=%s",
    previous + ".." + base, "--", dirname(manifestPath)]).split("\n").filter(Boolean);
  const rc = resolveDistTag(manifest.version) === "next";
  if (bump === "auto") {
    if (!changes.length) throw new Error("No package changes since the previous version");
    const breaking = changes.some(line => /^[a-z]+(?:\([^)]+\))?!:/.test(line));
    const feature = changes.some(line => /^feat(?:\([^)]+\))?:/.test(line));
    bump = rc ? "rc" : breaking ? "major" : feature ? "minor" : "patch";
  }
  const version = bumpVersion(manifest.version, bump);
  const notes = changes.map(subject => subject.replace(/[^\x20-\x7e]/g, " ").replace(/[<>]/g, "").trim().slice(0, 180))
    .filter(Boolean);
  if (!notes.length) notes.push((bump === "stable" ? "Promote " + manifest.version + " to " : "Prepare ") +
    manifest.name + " " + version + ".");
  return { bump, notes: [...new Set(notes)].join("\n") };
}

export function prepareRelease({ repo, base, bump, notes, packageId = "state" }) {
  const previous = readRelease(repo, base, packageId);
  if (git(repo, ["rev-parse", "HEAD"]).trim() !== base || git(repo, ["status", "--porcelain=v1", "--untracked-files=no"])) {
    throw new Error("Prepare the release in a clean checkout of the selected protected base");
  }
  if (previous.changelog === undefined) throw new Error("Adopt the initial changelog before preparing a release");

  const original = previous.manifest.version;
  const next = bumpVersion(original, bump);
  checkCurrentLog(previous.changelog, original);
  const nextManifest = serializeManifest(previous.manifest, next);
  const nextLog = title + entry(next, parseNotes(notes)) + "\n" + previous.changelog.slice(title.length);
  if (previous.manifest.name !== resolveDistribution(packageId).name) throw new Error("Unexpected distribution name");
  replaceReleaseFiles(repo, previous, nextManifest, nextLog, updateWorkspaceLock(repo, base, previous, next));
  return identifyRelease(packageId, next, bump);
}

function run() {
  const [action, ...args] = process.argv.slice(2);
  const { values } = parseArgs({
    args,
    options: {
      base: { type: "string" },
      head: { type: "string" },
      branch: { type: "string" },
      bump: { type: "string" },
      package: { type: "string", default: "state" },
      "notes-file": { type: "string" }
    }
  });
  if (action === "released") {
    const target = resolveRelease(process.env.RELEASE_TAG, process.env.RELEASE_PRERELEASE === "true");
    return ["package=" + target.packageId, "version=" + target.version, "name=" + target.name].join("\n");
  }
  if (action === "target") return resolveDistribution(values.package);
  const options = { repo: process.cwd(), base: values.base, packageId: values.package };
  if (action === "prepare" && values.bump && !values.head && !values.branch) {
    const plan = planRelease({ ...options, bump: values.bump });
    if (values["notes-file"]) plan.notes = readFileSync(values["notes-file"], "utf8");
    return prepareRelease({ ...options, ...plan });
  }
  if (action === "check" && values.head && !values.bump && !values["notes-file"]) {
    return checkRelease({ ...options, head: values.head, branch: values.branch });
  }
  throw new Error("Use prepare --base SHA --bump LEVEL [--notes-file FILE] or check --base SHA --head SHA [--branch REF]");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = run();
    console.log(typeof result === "string" ? result : JSON.stringify(result));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
