import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const PROOF = "Release-Tag-Rules-v1:";
const ID = /^[1-9][0-9]*$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

function isId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function normalizeTimestamp(value) {
  if (typeof value !== "string" || !UTC.test(value)) throw new Error("Invalid ruleset timestamp");
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) throw new Error("Invalid ruleset timestamp");
  const timestamp = date.toISOString();
  if (timestamp.slice(0, 19) !== value.slice(0, 19)) throw new Error("Invalid ruleset timestamp");
  return timestamp;
}

function identifyRuleset(ruleset) {
  if (!isId(ruleset.id)) throw new Error("Invalid ruleset ID");
  return `${ruleset.id}@${normalizeTimestamp(ruleset.updated_at)}`;
}

function hasRule(ruleset, type) {
  return Array.isArray(ruleset.rules) && ruleset.rules.some((rule) => rule?.type === type);
}

function coversRepository(conditions, repository) {
  for (const [key, selector] of Object.entries(conditions)) {
    if (key === "ref_name") continue;
    if (key === "repository_id" && Array.isArray(selector?.repository_ids) &&
        selector.repository_ids.every(isId) && selector.repository_ids.includes(repository.id)) continue;
    if (key === "repository_name" && Array.isArray(selector?.include) &&
        (selector.include.includes(repository.name) || selector.include.includes("~ALL")) &&
        Array.isArray(selector.exclude) && selector.exclude.every((name) =>
          typeof name === "string" && /^[A-Za-z0-9_.-]+$/.test(name) &&
          name.toLowerCase() !== repository.name.toLowerCase()
        )) continue;
    // The repository endpoint can omit a parent's repository selector. Accept
    // absent selectors there, and fail closed on visible unsupported selectors.
    return false;
  }
  return true;
}

function matchRuleset(ruleset, repository, pattern, kind) {
  if (ruleset?.target !== "tag" || ruleset.enforcement !== "active" ||
      ruleset.source_type !== "Organization" || ruleset.source !== repository.owner) return false;
  const refs = ruleset.conditions?.ref_name;
  if (!Array.isArray(refs?.include) || !Array.isArray(refs?.exclude) || refs.exclude.length ||
      !coversRepository(ruleset.conditions, repository)) return false;
  if (kind === "creation") {
    return refs.include.length === 1 && refs.include[0] === pattern &&
      ruleset.rules?.length === 1 && hasRule(ruleset, "creation");
  }
  return (refs.include.includes(pattern) || refs.include.includes("~ALL")) &&
    hasRule(ruleset, "update") && hasRule(ruleset, "deletion");
}

function hasAllowedBypass(ruleset, kind) {
  const actors = ruleset.bypass_actors;
  if (!Array.isArray(actors)) return false;
  if (kind === "immutability") return actors.length === 0;
  return actors.length === 1 &&
    actors[0]?.actor_type === "OrganizationAdmin" && actors[0]?.bypass_mode === "always";
}

function selectRuleset(rulesets, repository, pattern, kind, proof) {
  const matching = rulesets.filter((rule) => matchRuleset(rule, repository, pattern, kind));
  if (proof) {
    const rule = matching.find((value) => identifyRuleset(value) === proof);
    if (!rule) throw new Error(`Active ${kind} ruleset differs from the signed snapshot`);
    if (Object.hasOwn(rule, "bypass_actors") && !hasAllowedBypass(rule, kind)) {
      throw new Error(`Unsafe bypass actors on the ${kind} ruleset`);
    }
    return proof;
  }

  const rule = matching.find((value) => hasAllowedBypass(value, kind));
  if (rule) return identifyRuleset(rule);
  if (matching.some((value) => !Object.hasOwn(value, "bypass_actors"))) {
    throw new Error(`GitHub requires ruleset write access to inspect ${kind} bypass actors when taking a snapshot`);
  }
  throw new Error(`Missing active ${kind} ruleset with the required tag coverage and bypass policy`);
}

function readProof(tag, repositoryId, namespace) {
  const separator = tag.indexOf("\n\n");
  if (separator < 0) throw new Error("Expected an annotated release tag");
  const headers = tag.slice(0, separator).split("\n");
  const names = headers.filter((line) => line.startsWith("tag "));
  const tagPrefix = `tag ${namespace}/v`;
  if (!headers.includes("type commit") || names.length !== 1 || !names[0].startsWith(tagPrefix) ||
      !VERSION.test(names[0].slice(tagPrefix.length))) {
    throw new Error("Annotated tag does not identify a commit in the release namespace");
  }
  const message = tag.slice(separator + 2);
  const signature = message.search(/^-----BEGIN PGP SIGNATURE-----$/m);
  if (signature < 0) throw new Error("Expected a signed annotated release tag");
  const proofs = message.slice(0, signature).split("\n").filter((line) => line.startsWith(PROOF));
  const prefix = `${PROOF} ${repositoryId}/${namespace} creation=`;
  if (proofs.length !== 1 || !proofs[0].startsWith(prefix)) {
    throw new Error("Signed release tag must contain one rules snapshot for this repository and namespace");
  }
  const fields = proofs[0].slice(prefix.length).split(" immutability=");
  if (fields.length !== 2) throw new Error("Malformed signed rules snapshot");
  for (const field of fields) {
    const [id, updated, extra] = field.split("@");
    if (extra !== undefined || !ID.test(id) || !isId(Number(id)) || normalizeTimestamp(updated) !== updated) {
      throw new Error("Malformed signed rules snapshot");
    }
  }
  return fields;
}

export function checkRules(expected, repository, rulesets, tag) {
  const [owner, name] = expected.repository.split("/");
  if (repository?.full_name !== expected.repository || repository.id !== expected.repositoryId ||
      repository.owner?.id !== expected.ownerId || repository.owner.type !== "Organization" ||
      repository.owner.login !== owner) {
    throw new Error("GitHub repository or organization identity does not match the release configuration");
  }
  const { repositoryId, namespace } = expected;
  const target = { id: repositoryId, owner, name };
  const pattern = `refs/tags/${namespace}/v*`;
  const proof = tag === undefined ? [] : readProof(tag, repositoryId, namespace);
  const creation = selectRuleset(rulesets, target, pattern, "creation", proof[0]);
  const immutability = selectRuleset(rulesets, target, pattern, "immutability", proof[1]);
  if (creation.split("@")[0] === immutability.split("@")[0]) {
    throw new Error("Creation and immutability must use separate rulesets");
  }
  return `${PROOF} ${repositoryId}/${namespace} creation=${creation} immutability=${immutability}`;
}

function requestGitHub(endpoint, paginate = false) {
  let response;
  try {
    response = execFileSync("gh", [
      "api", "--hostname", "github.com", "-H", "X-GitHub-Api-Version: 2022-11-28",
      ...(paginate ? ["--paginate", "--jq", "@json"] : []), endpoint
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
  } catch (error) {
    const status = /HTTP (\d{3})/.exec(String(error.stderr ?? ""))?.[1];
    throw new Error(`GitHub ruleset API request failed${status ? ` (HTTP ${status})` : ""}: ${endpoint}`);
  }
  return paginate ? response.trimEnd().split("\n").map((page) => JSON.parse(page)) : JSON.parse(response);
}

function main(args) {
  const [mode, repository, repoId, ownerId, namespace, sha] = args;
  const slug = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
  const tagNamespace = /^[a-z0-9][a-z0-9_-]*$/;
  if (!((mode === "snapshot" && args.length === 5) ||
        (mode === "verify" && args.length === 6 && /^[a-f0-9]{40}$/.test(sha))) ||
      !slug.test(repository) || !ID.test(repoId) || !isId(Number(repoId)) ||
      !ID.test(ownerId) || !isId(Number(ownerId)) || !tagNamespace.test(namespace)) {
    throw new Error("Usage: check-rules.mjs snapshot|verify OWNER/REPO REPO_ID OWNER_ID NAMESPACE [VERIFIED_TAG_OBJECT_SHA]");
  }
  if (process.env.GITHUB_REPOSITORY && process.env.GITHUB_REPOSITORY !== repository) {
    throw new Error("GitHub Actions repository does not match the release configuration");
  }
  const root = `repos/${repository}`;
  const metadata = requestGitHub(root);
  const listed = requestGitHub(`${root}/rulesets?includes_parents=true&per_page=100`, true);
  if (!Array.isArray(listed) || !listed.every(Array.isArray)) throw new Error("Invalid ruleset list");
  const rulesets = listed.flat().filter((rule) => rule?.target === "tag" && rule.enforcement === "active").map((rule) => {
    if (!isId(rule.id)) throw new Error("Invalid ruleset ID in GitHub list");
    const detail = requestGitHub(`${root}/rulesets/${rule.id}?includes_parents=true`);
    if (detail?.id !== rule.id) throw new Error("Ruleset details do not match the GitHub list");
    return detail;
  });
  // The caller verifies the owner's signature on this exact object before invoking verify.
  const tag = sha && execFileSync("git", ["--no-replace-objects", "cat-file", "tag", sha], { encoding: "utf8" });
  const proof = checkRules({ repository, repositoryId: Number(repoId), ownerId: Number(ownerId), namespace }, metadata, rulesets, tag);
  console.log(proof);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
