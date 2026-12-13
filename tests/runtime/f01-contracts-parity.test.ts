import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net, { type AddressInfo } from "node:net";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { chromium } from "playwright";
import {
  MissingPrecompiledValidatorError,
  UnsupportedSchemaConstructError,
  assertSupportedJsonSchema,
  createSchemaValidator,
  defineRoute,
  s,
  schemaNodeToJsonSchema,
  toEndpointContract
} from "@susanbdev/contracts";
import {
  compileStandaloneValidatorRegistry,
  generateStandaloneValidators
} from "@susanbdev/contracts/codegen";
import { ContractValidationError, createDataClient } from "@susanbdev/data";
import {
  PARITY_VALIDATOR_INPUTS,
  evaluateParitySuite,
  type ParityCaseOutcome
} from "./f01-parity-fixtures.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const requireFromHere = createRequire(import.meta.url);

function resolveWorkerdBinary(): string {
  const candidates = [
    "@cloudflare/workerd-linux-64/package.json",
    "@cloudflare/workerd-linux-arm64/package.json"
  ];
  for (const spec of candidates) {
    try {
      const pkgPath = requireFromHere.resolve(spec);
      const binPath = path.join(path.dirname(pkgPath), "bin", "workerd");
      if (fs.existsSync(binPath)) return binPath;
    } catch {
      // Check next candidate
    }
  }
  throw new Error("Offline @cloudflare/workerd binary not found");
}

function resolveChromiumPath(): string {
  const candidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  const bundled = chromium.executablePath();
  if (fs.existsSync(bundled)) return bundled;
  throw new Error("Offline Chromium binary not found");
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttpReady(url: string, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      await res.arrayBuffer();
      if (res.status > 0) return;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for workerd at ${url}: ${String(lastErr)}`);
}

describe("F-01 -- Standalone CSP-safe contract validation parity & fail-closed integrity", () => {
  it("produces identical acceptance, rejection, and error keywords across Node, strict-CSP Chromium, and Cloudflare workerd", async () => {
    // 1. Authoritative build-time standalone codegen (0 eval, 0 Function)
    const artifact = generateStandaloneValidators(PARITY_VALIDATOR_INPUTS, {
      minify: true,
      exportName: "PARITY_VALIDATORS"
    });
    assert.equal(/\beval\s*\(/.test(artifact.code), false);
    assert.equal(/\bFunction\b/.test(artifact.code), false);

    // 2. Execute in Node.js
    const nodeRegistry = await compileStandaloneValidatorRegistry(
      PARITY_VALIDATOR_INPUTS
    );
    const nodeOutcomes = evaluateParitySuite(nodeRegistry);
    assert.equal(nodeOutcomes.length, 20);
    for (const outcome of nodeOutcomes) {
      assert.equal(
        outcome.ok,
        outcome.expectedOk,
        `Unexpected Node outcome for ${outcome.id}: ok=${outcome.ok} keywords=${outcome.keywords.join(",")}`
      );
    }

    const runDir = path.join(REPO_ROOT, ".f01-parity-run");
    fs.rmSync(runDir, { recursive: true, force: true });
    fs.mkdirSync(runDir, { recursive: true });

    try {
      const precompiledPath = path.join(runDir, "parity-validators.mjs");
      fs.writeFileSync(precompiledPath, artifact.code, "utf8");

      // 3. Execute in real Cloudflare workerd (eval / new Function disallowed at V8 isolate level)
      const workerBundlePath = path.join(runDir, "parity-worker.mjs");
      await esbuild.build({
        stdin: {
          contents: `
            import PARITY_VALIDATORS from "./.f01-parity-run/parity-validators.mjs";
            import { evaluateParitySuite } from "./tests/runtime/f01-parity-fixtures.ts";

            export default {
              async fetch() {
                let evalBlocked = false;
                try {
                  new Function("return 1")();
                } catch {
                  evalBlocked = true;
                }
                const outcomes = evaluateParitySuite(PARITY_VALIDATORS);
                return new Response(JSON.stringify({ evalBlocked, outcomes }), {
                  status: 200,
                  headers: { "Content-Type": "application/json" }
                });
              }
            };
          `,
          resolveDir: REPO_ROOT,
          loader: "ts"
        },
        outfile: workerBundlePath,
        bundle: true,
        minify: true,
        format: "esm",
        platform: "neutral",
        target: ["es2022"]
      });

      const workerdPort = await getFreePort();
      const capnpPath = path.join(runDir, "config.capnp");
      fs.writeFileSync(
        capnpPath,
        [
          'using Workerd = import "/workerd/workerd.capnp";',
          "const config :Workerd.Config = (",
          '  services = [ (name = "main", worker = .w) ],',
          `  sockets = [ (name = "http", address = "127.0.0.1:${workerdPort}", http = (), service = "main") ]`,
          ");",
          "const w :Workerd.Worker = (",
          '  modules = [ (name = "worker", esModule = embed "parity-worker.mjs") ],',
          '  compatibilityDate = "2025-01-01"',
          ");",
          ""
        ].join("\n"),
        "utf8"
      );

      const workerdProc = spawn(
        resolveWorkerdBinary(),
        ["serve", capnpPath],
        { cwd: runDir, stdio: ["ignore", "pipe", "pipe"] }
      );

      let workerdReport: {
        evalBlocked: boolean;
        outcomes: readonly ParityCaseOutcome[];
      };
      try {
        const base = `http://127.0.0.1:${workerdPort}`;
        await waitForHttpReady(`${base}/`);
        const res = await fetch(`${base}/`);
        assert.equal(res.status, 200);
        workerdReport = (await res.json()) as {
          evalBlocked: boolean;
          outcomes: readonly ParityCaseOutcome[];
        };
      } finally {
        workerdProc.kill("SIGTERM");
        await new Promise<void>((resolve) => workerdProc.once("exit", () => resolve()));
      }

      assert.equal(
        workerdReport.evalBlocked,
        true,
        "workerd must prohibit dynamic new Function evaluation"
      );
      assert.deepEqual(workerdReport.outcomes, nodeOutcomes);

      // 4. Execute in real Headless Chromium under strict script-src 'self' CSP (zero unsafe-eval)
      const browserBundle = await esbuild.build({
        stdin: {
          contents: `
            import PARITY_VALIDATORS from "./.f01-parity-run/parity-validators.mjs";
            import { evaluateParitySuite } from "./tests/runtime/f01-parity-fixtures.ts";

            let evalBlocked = false;
            try {
              // Verify browser enforces strict CSP without unsafe-eval
              (0, eval)("1 + 1");
            } catch {
              evalBlocked = true;
            }
            const outcomes = evaluateParitySuite(PARITY_VALIDATORS);
            (globalThis as Record<string, unknown>).__F01_REPORT__ = {
              evalBlocked,
              outcomes
            };
          `,
          resolveDir: REPO_ROOT,
          loader: "ts"
        },
        bundle: true,
        minify: true,
        write: false,
        format: "esm",
        platform: "browser",
        target: ["es2022"]
      });
      const browserJs = browserBundle.outputFiles[0]!.text;
      // Only our explicit `(0, eval)("1 + 1")` probe may appear; validator code itself has 0 Function
      assert.equal(/\bFunction\b/.test(browserJs), false);

      const strictCsp =
        "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'";
      const htmlPage = [
        "<!DOCTYPE html>",
        '<html lang="en"><head><meta charset="utf-8" /><title>F-01 Strict CSP Parity</title></head>',
        '<body><script type="module" src="/parity-client.js"></script></body></html>'
      ].join("\n");

      const server = http.createServer((req, res) => {
        if (req.url === "/parity-client.js") {
          res.writeHead(200, {
            "Content-Type": "text/javascript; charset=utf-8",
            "Content-Security-Policy": strictCsp
          });
          res.end(browserJs);
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": strictCsp
        });
        res.end(htmlPage);
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", () => resolve())
      );
      const port = (server.address() as AddressInfo).port;

      const browser = await chromium.launch({
        executablePath: resolveChromiumPath(),
        headless: true
      });
      try {
        const page = await browser.newPage();
        const pageErrors: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
        const browserReport = await page.evaluate(
          () =>
            (
              globalThis as unknown as {
                __F01_REPORT__?: {
                  evalBlocked: boolean;
                  outcomes: readonly ParityCaseOutcome[];
                };
              }
            ).__F01_REPORT__
        );

        assert.deepEqual(pageErrors, []);
        assert.ok(browserReport, "Browser parity report must be populated");
        assert.equal(
          browserReport.evalBlocked,
          true,
          "Strict CSP must block runtime eval in Chromium"
        );
        assert.deepEqual(browserReport.outcomes, nodeOutcomes);
      } finally {
        await browser.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  });

  it("fails closed with actionable diagnostics on unsupported schema constructs and unprecompiled schemas", () => {
    // 1. Unknown JSON Schema keyword -> never silently ignored
    assert.throws(
      () =>
        assertSupportedJsonSchema({
          type: "object",
          properties: { a: { type: "string" } },
          patternProperties: { "^x-": { type: "string" } }
        }),
      (err: unknown) =>
        err instanceof UnsupportedSchemaConstructError &&
        err.construct === "patternProperties" &&
        err.pointer === "#/patternProperties"
    );

    // 2. Typo in constraint keyword -> never silently omitted
    assert.throws(
      () =>
        assertSupportedJsonSchema({
          type: "string",
          minLenght: 5
        }),
      (err: unknown) =>
        err instanceof UnsupportedSchemaConstructError &&
        err.construct === "minLenght"
    );

    // 3. External/unresolved $ref -> fails closed
    assert.throws(
      () =>
        assertSupportedJsonSchema({
          $ref: "https://remote.example/schema.json#/User"
        }),
      (err: unknown) =>
        err instanceof UnsupportedSchemaConstructError &&
        err.construct === "$ref"
    );

    // 4. Unsupported format -> fails closed in both raw JSON Schema and SchemaNode
    assert.throws(
      () =>
        assertSupportedJsonSchema({
          type: "string",
          format: "credit-card"
        }),
      (err: unknown) =>
        err instanceof UnsupportedSchemaConstructError &&
        err.construct === "format"
    );

    assert.throws(
      () =>
        schemaNodeToJsonSchema({
          kind: "string",
          format: "ipv9" as unknown as "uuid"
        }),
      UnsupportedSchemaConstructError
    );

    // 5. Untyped wildcard {} and untyped open object -> fail closed
    assert.throws(
      () => assertSupportedJsonSchema({}),
      UnsupportedSchemaConstructError
    );
    assert.throws(
      () =>
        assertSupportedJsonSchema({
          type: "object",
          additionalProperties: true
        }),
      UnsupportedSchemaConstructError
    );

    // 6. Invalid regular expression pattern -> fails closed
    assert.throws(
      () =>
        schemaNodeToJsonSchema(
          s.string({ pattern: "[unterminated-class" })
        ),
      UnsupportedSchemaConstructError
    );

    // 7. Strict runtime profile fails closed when a schema is not precompiled
    const strictValidator = createSchemaValidator({
      registry: {},
      allowDefaultRegistry: false
    });
    const AdHocSchema = s.object({ token: s.string({ minLength: 4 }) });
    assert.throws(
      () =>
        strictValidator.validate(AdHocSchema, { token: "abcd" }, {
          targetPath: "POST /v1/tokens"
        }),
      (err: unknown) =>
        err instanceof MissingPrecompiledValidatorError &&
        err.targetPath === "POST /v1/tokens" &&
        err.message.includes("generateStandaloneValidators")
    );
  });

  it("prevents unchecked DataClient type assertions when validator is missing or 2xx status is undeclared", async () => {
    const ItemSchema = s.object({ id: s.string(), count: s.integer({ minimum: 0 }) });
    const endpoint = toEndpointContract(
      defineRoute({
        operationId: "getItem",
        method: "GET",
        path: "/v1/item",
        summary: "Fetch item",
        responses: {
          200: { description: "OK", schema: ItemSchema }
        }
      })
    );

    // 1. Missing validator on contract endpoint fails closed by default
    const unvalidatedClient = createDataClient({
      baseUrl: "https://api.example.com",
      fetchImpl: async () =>
        new Response(JSON.stringify({ id: "1", count: "wrong-type" }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
    });

    await assert.rejects(
      () => unvalidatedClient.request(endpoint, {}),
      (err: unknown) =>
        err instanceof ContractValidationError &&
        err.message.includes("no configured validator")
    );

    // 2. Undeclared 201 status on endpoint declaring only 200 fails closed
    const registry = await compileStandaloneValidatorRegistry([endpoint]);
    const validatedClient = createDataClient({
      baseUrl: "https://api.example.com",
      validator: createSchemaValidator({ registry, allowDefaultRegistry: false }),
      fetchImpl: async () =>
        new Response(JSON.stringify({ bypassed: true }), {
          status: 201,
          headers: { "Content-Type": "application/json" }
        })
    });

    await assert.rejects(
      () => validatedClient.request(endpoint, {}),
      (err: unknown) =>
        err instanceof ContractValidationError &&
        err.message.includes("Undeclared success status 201")
    );
  });
});
