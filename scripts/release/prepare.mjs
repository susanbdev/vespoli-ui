import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const title = "# Changelog\n\n";
const versionPattern = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const bumps = ["major", "minor", "patch"];

function parseVersion(version) {
  const match = typeof version === "string" && version.match(versionPattern);
  if (!match || match[0] !== version) throw new Error(`Expected a stable SemVer version, got ${JSON.stringify(version)}`);
  const numbers = match.slice(1).map(Number);
  if (!numbers.every(Number.isSafeInteger)) throw new Error("SemVer component exceeds the safe integer range");
  return numbers;
}

export function bumpVersion(version, bump) {
  const index = bumps.indexOf(bump);
  if (index === -1) throw new Error("Choose patch, minor, or major for the release bump");
  const numbers = parseVersion(version);
  if (numbers[index] === Number.MAX_SAFE_INTEGER) throw new Error("SemVer bump exceeds the safe integer range");
  return numbers.map((value, part) => part === index ? value + 1 : part < index ? value : 0).join(".");
}

function checkPackage(packageId) {
  if (typeof packageId !== "string" || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(packageId) ||
      /[\r\n]/.test(packageId)) throw new Error("Expected a package directory name");
  return `packages/${packageId}`;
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

  const parts = parseVersion(original);
  const bump = bumps.find((choice, index) => parts[index] < Number.MAX_SAFE_INTEGER &&
    bumpVersion(original, choice) === version);
  if (!bump) throw new Error(`Expected an exact patch, minor, or major bump from ${original}`);
  const result = identifyRelease(packageId, version, bump);
  if (branch !== undefined && branch !== result.branch) throw new Error(`Expected release branch ${result.branch}`);
  checkBaseIsAncestor(repo, base, head);

  const changed = new Set(git(repo, ["diff", "--no-renames", "--name-only", "-z", base, head, "--"]).split("\0").filter(Boolean));
  if (changed.size !== 2 || !changed.has(previous.manifestPath) || !changed.has(previous.logPath)) {
    throw new Error("Release commits may change only the package manifest and changelog");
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

function replaceReleaseFiles(repo, previous, nextManifest, nextLog) {
  const manifest = join(repo, previous.manifestPath);
  const log = join(repo, previous.logPath);
  const staging = join(dirname(manifest), ".release-prep");
  mkdirSync(staging, { mode: 0o700 });
  try {
    for (const [file, raw] of [[manifest, previous.rawManifest], [log, previous.changelog]]) {
      if (!lstatSync(file).isFile() || readFileSync(file, "utf8") !== raw) {
        throw new Error("Release files must match the selected base exactly");
      }
    }

    const before = join(staging, "manifest.before");
    const after = join(staging, "manifest.after");
    const notes = join(staging, "changelog.after");
    writeFileSync(before, previous.rawManifest);
    writeFileSync(after, nextManifest);
    writeFileSync(notes, nextLog);
    renameSync(after, manifest);
    try {
      renameSync(notes, log);
    } catch (error) {
      renameSync(before, manifest);
      throw error;
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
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
  replaceReleaseFiles(repo, previous, nextManifest, nextLog);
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
  const options = { repo: process.cwd(), base: values.base, packageId: values.package };
  if (action === "prepare" && values.bump && values["notes-file"] && !values.head && !values.branch) {
    return prepareRelease({ ...options, bump: values.bump, notes: readFileSync(values["notes-file"], "utf8") });
  }
  if (action === "check" && values.head && !values.bump && !values["notes-file"]) {
    return checkRelease({ ...options, head: values.head, branch: values.branch });
  }
  throw new Error("Use prepare --base SHA --bump LEVEL --notes-file FILE or check --base SHA --head SHA [--branch REF]");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(run()));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
