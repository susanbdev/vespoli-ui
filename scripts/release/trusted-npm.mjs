import { resolveDistTag } from "./prepare.mjs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const archive = process.argv[2];
if (!archive || process.env.RUNNER_ENVIRONMENT !== "github-hosted" ||
    !process.env.ACTIONS_ID_TOKEN_REQUEST_URL || !process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
  throw new Error("An archive and GitHub-hosted Actions OIDC are required");
}

const inherited = [
  "PATH", "RUNNER_TEMP", "RUNNER_ENVIRONMENT", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY",
  "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
  "CI", "GITHUB_ACTIONS", "GITHUB_EVENT_NAME", "GITHUB_REF", "GITHUB_SHA", "GITHUB_SERVER_URL",
  "GITHUB_WORKFLOW_REF", "GITHUB_WORKFLOW_SHA", "GITHUB_REPOSITORY", "GITHUB_REPOSITORY_ID",
  "GITHUB_REPOSITORY_OWNER", "GITHUB_REPOSITORY_OWNER_ID", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT",
  "ACTIONS_ID_TOKEN_REQUEST_URL", "ACTIONS_ID_TOKEN_REQUEST_TOKEN"
];
const env = Object.fromEntries(inherited.filter((key) => process.env[key] !== undefined)
  .map((key) => [key, process.env[key]]));
const result = spawnSync("npm", [
  "publish", archive, "--ignore-scripts", "--access", "public", "--provenance",
  "--registry=https://registry.npmjs.org/",
  // Retain npm's default stable tag and its protection against publishing an older stable version.
  ...(resolveDistTag(process.env.RELEASE_VERSION) === "next" ? ["--tag=next"] : []),
  `--userconfig=${resolve("user.npmrc")}`,
  `--globalconfig=${resolve("global.npmrc")}`, `--cache=${resolve("cache")}`
], { env, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
