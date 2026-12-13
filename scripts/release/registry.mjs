import { resolveDistTag, resolveDistribution, releaseWorkflow } from "./prepare.mjs";
import { execFile } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const registry = "https://registry.npmjs.org";
const defaultName = "@susanbdev/state";
const defaultPackage = "state";
const predicateType = "https://slsa.dev/provenance/v1";
const retryDelays = [1_000, 2_000, 4_000, 8_000, 16_000];
// DER OIDs for Fulcio's OIDC issuer and GitHub source/build configuration.
const certificateOids = new Map([
  ["2b0601040183bf300108", "issuer"],
  ["2b0601040183bf30010c", "repository"],
  ["2b0601040183bf30010d", "commit"],
  ["2b0601040183bf30010e", "ref"],
  ["2b0601040183bf300113", "workflowCommit"],
]);

function requireMatch(condition, message) {
  if (!condition) throw new Error(message);
}

async function get(url, fetchRegistry, headers) {
  let response;
  try {
    response = await fetchRegistry(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000), headers,
    });
  } catch (error) {
    throw new Error(`Could not reach npm registry at ${new URL(url).pathname}`, { cause: error });
  }
  if (!response.ok && response.status !== 404) {
    throw new Error(`npm registry returned HTTP ${response.status} at ${new URL(url).pathname}`);
  }
  return response;
}

function* readDer(bytes) {
  for (let offset = 0; offset < bytes.length;) {
    const tag = bytes[offset++];
    let length = bytes[offset++];
    requireMatch(length !== undefined, "Malformed certificate extension encoding");
    if (length & 0x80) {
      const count = length & 0x7f;
      requireMatch(count > 0 && count <= 4 && offset + count <= bytes.length, "Malformed certificate extension length");
      length = bytes.readUIntBE(offset, count);
      offset += count;
    }
    requireMatch(offset + length <= bytes.length, "Truncated certificate extension");
    yield { tag, value: bytes.subarray(offset, offset + length) };
    offset += length;
  }
}

function readExtensions(certificate) {
  const [outer] = readDer(certificate.raw);
  const [fields] = readDer(outer.value);
  const wrapper = [...readDer(fields.value)].find(({ tag }) => tag === 0xa3);
  requireMatch(wrapper, "Verified provenance certificate has no extensions");
  const [extensions] = readDer(wrapper.value);
  const values = new Map();
  for (const extension of readDer(extensions.value)) {
    const [oid, ...fields] = readDer(extension.value);
    const identifier = certificateOids.get(oid?.value.toString("hex"));
    if (!identifier) continue;
    const [value] = readDer(fields.at(-1).value);
    if (value?.tag === 0x0c) values.set(identifier, value.value.toString("utf8"));
  }
  return values;
}

export function verifyCertificate(material, { repository, workflow, sourceRef, commit }) {
  const encoded = material?.certificate?.rawBytes ?? material?.x509CertificateChain?.certificates?.[0]?.rawBytes;
  requireMatch(typeof encoded === "string" && encoded.length, "Verified provenance lacks a signer certificate");
  const certificate = new X509Certificate(Buffer.from(encoded, "base64"));
  requireMatch(certificate.subjectAltName === `URI:${repository}/${workflow}@${sourceRef}`, "Provenance signer is not the release workflow");
  const extensions = readExtensions(certificate);
  requireMatch(extensions.get("issuer") === "https://token.actions.githubusercontent.com", "Provenance signer has an unexpected OIDC issuer");
  requireMatch(extensions.get("repository") === repository &&
    extensions.get("ref") === sourceRef && extensions.get("commit") === commit && extensions.get("workflowCommit") === commit,
    "Provenance signer has an unexpected source repository, ref, or commit");
}

export function verifyAttestation(report, { version, hexDigest, repository, commit, packageName = defaultName, packageDirectory = defaultPackage }) {
  requireMatch(Array.isArray(report?.invalid) && report.invalid.length === 0 &&
    Array.isArray(report?.missing) && report.missing.length === 0, "npm did not verify all registry signatures and attestations");
  const packages = report.verified?.filter((entry) => entry.name === packageName &&
    entry.version === version && entry.registry === `${registry}/`);
  requireMatch(packages?.length === 1, "npm did not verify provenance for the exact npm package version");
  const entries = packages[0].attestationBundles?.filter((entry) => entry.predicateType === predicateType);
  requireMatch(entries?.length === 1, "npm did not verify exactly one SLSA v1 provenance attestation");
  verifyBundle(entries[0].bundle, { version, hexDigest, repository, commit, packageName, packageDirectory });
}

export function verifyBundle(bundle, { version, hexDigest, repository, commit, packageName, packageDirectory }) {
  const envelope = bundle?.dsseEnvelope;
  requireMatch(envelope?.payloadType === "application/vnd.in-toto+json" && typeof envelope.payload === "string", "Verified provenance has an unexpected envelope");
  const statement = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8"));
  const purl = `pkg:npm/${packageName.replace(/^@/, "%40")}@${version}`;
  requireMatch(statement._type === "https://in-toto.io/Statement/v1" && statement.predicateType === predicateType &&
    statement.subject?.length === 1 && statement.subject[0]?.name === purl &&
    statement.subject[0]?.digest?.sha512 === hexDigest, "Verified provenance does not cover the release archive");
  const definition = statement.predicate?.buildDefinition;
  const expectedRepository = `https://github.com/${repository}`;
  requireMatch(resolveDistribution(packageDirectory).name === packageName, "Wrong provenance package");
  const ref = "refs/tags/" + packageDirectory + "/v" + version;
  const workflowPath = releaseWorkflow;
  const workflow = definition?.externalParameters?.workflow;
  requireMatch(["https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1",
    "https://actions.github.io/buildtypes/workflow/v1"].includes(definition?.buildType) &&
    workflow?.repository === expectedRepository && workflow?.path === workflowPath && workflow?.ref === ref &&
    definition.internalParameters?.github?.event_name === "release" &&
    definition.resolvedDependencies?.length === 1 &&
    definition.resolvedDependencies[0]?.uri === `git+${expectedRepository}@${ref}` &&
    definition.resolvedDependencies[0]?.digest?.gitCommit === commit, "Verified provenance does not identify the expected release source");
  verifyCertificate(bundle.verificationMaterial, { repository: expectedRepository, workflow: workflowPath, sourceRef: ref, commit });
}

async function auditSignatures({ packageName, version, integrity, tarball }) {
  const directory = await mkdtemp(join(process.env.RUNNER_TEMP || process.cwd(), ".release-signatures-"));
  const config = join(directory, "npmrc");
  const globalConfig = join(directory, "npmrc-global");
  const environment = {};
  for (const key of ["PATH", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR"]) {
    if (process.env[key] !== undefined) environment[key] = process.env[key];
  }
  environment.XDG_CACHE_HOME = join(directory, "sigstore-cache");
  environment.TMPDIR = directory;
  const options = [
    `--registry=${registry}/`, `--userconfig=${config}`, `--globalconfig=${globalConfig}`, `--cache=${join(directory, "cache")}`,
    "--fetch-retries=0", "--fetch-timeout=12000", "--prefer-online", "--loglevel=error", "--update-notifier=false",
  ];
  const exec = (args) => run("npm", [...args, ...options], { cwd: directory, env: environment, timeout: 60_000 });
  try {
    await writeFile(config, "");
    await writeFile(globalConfig, "");
    await writeFile(join(directory, "package.json"), JSON.stringify({ private: true, dependencies: { [packageName]: version } }));
    const { stdout: npmVersion } = await exec(["--version"]);
    requireMatch(npmVersion.trim() === "11.19.1", "Provenance verification requires pinned npm 11.19.1");
    await exec(["install", "--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund"]);
    const lock = JSON.parse(await readFile(join(directory, "package-lock.json"), "utf8"));
    const installed = lock.packages?.[`node_modules/${packageName}`];
    requireMatch(installed?.version === version && installed.integrity === integrity && installed.resolved === tarball,
      "npm audit input did not resolve the exact release archive");
    let result;
    try {
      result = await exec(["audit", "signatures", "--json", "--include-attestations"]);
    } catch (error) {
      throw new Error(`npm audit signatures could not authenticate the release: ${error.stderr?.trim() || error.message}`, { cause: error });
    }
    return JSON.parse(result.stdout);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function authenticateRelease(release) {
  verifyAttestation(await auditSignatures(release), release);
}

export async function registration(packageName, fetchRegistry = fetch) {
  const response = await get(registry + "/" + packageName.replaceAll("/", "%2f"), fetchRegistry, { accept: "application/json" });
  const info = await response.json();
  if (response.status === 404) {
    requireMatch(info?.error === "Not found", "Unexpected package registration response");
    return "unregistered";
  }
  requireMatch(info?.name === packageName && info.versions, "Unexpected package listing");
  return "registered";
}

export async function verifyRegistry({ mode, archive, version, repository, commit, packageName = defaultName, packageDirectory = defaultPackage }, {
  fetchRegistry = fetch, authenticate = authenticateRelease, sleep = wait, delays = retryDelays,
} = {}) {
  requireMatch(mode === "preflight" || mode === "verify", "Select preflight or verify");
  const channel = resolveDistTag(version);
  requireMatch(typeof packageName === "string" && /^(?:@[a-z\d][a-z\d_.-]*\/)?[a-z\d][a-z\d_.-]*$/.test(packageName), "Expected an npm package name");
  requireMatch(typeof packageDirectory === "string" && /^[a-z\d][a-z\d-]*$/.test(packageDirectory), "Expected a release package directory name");
  requireMatch(typeof repository === "string" && /^[A-Za-z\d_-]+\/[A-Za-z\d_.-]+$/.test(repository), "Expected a GitHub owner/repository");
  requireMatch(typeof commit === "string" && /^[a-f\d]{40}$/.test(commit), "Expected a full Git commit SHA");
  const digest = createHash("sha512").update(archive).digest();
  const integrity = `sha512-${digest.toString("base64")}`;
  const escapedName = packageName.replaceAll("/", "%2f");
  const releaseUrl = `${registry}/${escapedName}/${version}`;
  const tarball = `${registry}/${packageName}/-/${packageName.split("/").at(-1)}-${version}.tgz`;
  const attestationsUrl = `${registry}/-/npm/v1/attestations/${escapedName}@${version}`;
  let versionSeen = false;
  let pending = "version metadata";
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (attempt > 0) await sleep(delays[attempt - 1]);
    const response = await get(releaseUrl, fetchRegistry, { accept: "application/json" });
    if (response.status === 404) {
      const mediaType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
      requireMatch(mediaType === "application/json", "Unexpected npm version lookup 404 media type");
      // npm's exact-version 404s are JSON strings. The unversioned package endpoint uses an error object.
      const body = await response.json();
      requireMatch(body === "Not Found" || body === `version not found: ${version}`, "Unexpected npm version lookup 404 response");
      if (mode === "preflight" && !versionSeen) return "absent";
      continue;
    }
    versionSeen = true;
    const metadata = await response.json();
    requireMatch(metadata?.name === packageName && metadata.version === version, "npm returned a different package or version");
    requireMatch(metadata.dist?.integrity === integrity && metadata.dist.tarball === tarball,
      "The npm version already refers to a different archive");
    pending = "archive";
    const download = await get(tarball, fetchRegistry);
    if (download.status === 404) continue;
    requireMatch(Buffer.from(await download.arrayBuffer()).equals(archive), "Downloaded npm archive differs from the release archive");
    pending = "provenance";
    if (!metadata.dist.attestations?.provenance) continue;
    const endpoint = new URL(metadata.dist.attestations.url);
    requireMatch(endpoint.origin === registry && !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash &&
      decodeURIComponent(endpoint.pathname) === decodeURIComponent(new URL(attestationsUrl).pathname) &&
      metadata.dist.attestations.provenance.predicateType === predicateType, "Unexpected npm provenance endpoint or predicate type");
    const attestation = await get(attestationsUrl, fetchRegistry);
    if (attestation.status === 404) continue;
    const { attestations } = await attestation.json();
    requireMatch(Array.isArray(attestations), "Malformed npm attestations response");
    if (!attestations.some((entry) => entry.predicateType === predicateType)) continue;
    if (channel === "next") {
      pending = "prerelease dist-tag";
      const listing = await get(registry + "/" + escapedName, fetchRegistry, { accept: "application/json" });
      if (listing.status === 404) continue;
      const info = await listing.json();
      requireMatch(info?.name === packageName && info["dist-tags"], "Missing npm distribution tags");
      requireMatch(info["dist-tags"].latest !== version, "A prerelease must never be latest");
      if (info["dist-tags"].next !== version) continue;
    }
    await authenticate({ packageName, packageDirectory, version, integrity, tarball, hexDigest: digest.toString("hex"), repository, commit });
    return "verified";
  }
  throw new Error(`npm ${pending} did not become available for ${packageName}@${version}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, path, version, commit, repository = process.env.GITHUB_REPOSITORY ?? "susanbdev/vespoli-ui"] = process.argv.slice(2);
  try {
    requireMatch(path, "Usage: node scripts/release/registry.mjs preflight|verify ARCHIVE VERSION COMMIT [OWNER/REPO]");
    requireMatch(resolveDistribution(process.env.RELEASE_PACKAGE).name === process.env.RELEASE_NAME, "Wrong registry package");
    const release = { version, repository, commit,
      packageName: process.env.RELEASE_NAME, packageDirectory: process.env.RELEASE_PACKAGE };
    const archive = await readFile(path);
    if (mode === "registration") {
      console.log(await registration(release.packageName));
    } else if (mode === "bundle") {
      const bundle = JSON.parse(await readFile(process.env.BUNDLE, "utf8"));
      verifyBundle(bundle, { ...release, hexDigest: createHash("sha512").update(archive).digest("hex") });
      console.log("Verified the CI bundle identity, released workflow, source, package and SHA-512.");
    } else {
      console.log(await verifyRegistry({ ...release, mode, archive }));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
