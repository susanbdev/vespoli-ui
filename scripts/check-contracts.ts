import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  generateStandaloneValidators,
  generateTypeScriptBindings,
  verifyWithOpenApiTypescript
} from "../packages/contracts/src/codegen.ts";
import {
  REFERENCE_API_CONTRACT,
  diffOpenApiContracts
} from "../packages/contracts/src/conformance.ts";
import {
  computeContractDigest,
  emitOpenApiDocument,
  serializeOpenApiDocument
} from "../packages/contracts/src/openapi.ts";
import { EdgeDeploymentsListSchema } from "../packages/docs/src/edge-contract.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");
const CONTRACTS_DIST = path.join(REPO_ROOT, "packages", "contracts", "dist");

async function main(): Promise<void> {
  const doc30 = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.0.3" });
  const doc31 = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.1.0" });
  const expected30 = serializeOpenApiDocument(doc30);
  const expected31 = serializeOpenApiDocument(doc31);
  const expectedBindings = generateTypeScriptBindings(doc31);
  const expectedValidators = generateStandaloneValidators(
    [REFERENCE_API_CONTRACT, EdgeDeploymentsListSchema],
    { minify: true, exportName: "REFERENCE_VALIDATORS" }
  );

  const dist30Path = path.join(CONTRACTS_DIST, "openapi-3.0.json");
  const dist31Path = path.join(CONTRACTS_DIST, "openapi-3.1.json");
  const bindingsPath = path.join(CONTRACTS_DIST, "reference-bindings.d.ts");
  const validatorsPath = path.join(CONTRACTS_DIST, "reference-validators.js");
  const validatorsDtsPath = path.join(CONTRACTS_DIST, "reference-validators.d.ts");
  const manifestPath = path.join(CONTRACTS_DIST, "manifest.json");

  for (const requiredFile of [
    dist30Path,
    dist31Path,
    bindingsPath,
    validatorsPath,
    validatorsDtsPath,
    manifestPath
  ]) {
    if (!fs.existsSync(requiredFile)) {
      throw new Error(
        `Missing generated contract artifact: ${path.relative(REPO_ROOT, requiredFile)} (run npm run build)`
      );
    }
  }

  if (fs.readFileSync(dist30Path, "utf8") !== expected30) {
    throw new Error("Contract drift detected in packages/contracts/dist/openapi-3.0.json");
  }
  if (fs.readFileSync(dist31Path, "utf8") !== expected31) {
    throw new Error("Contract drift detected in packages/contracts/dist/openapi-3.1.json");
  }
  if (fs.readFileSync(bindingsPath, "utf8") !== expectedBindings) {
    throw new Error("Bindings drift detected in packages/contracts/dist/reference-bindings.d.ts");
  }
  const actualValidatorsCode = fs.readFileSync(validatorsPath, "utf8");
  if (actualValidatorsCode !== expectedValidators.code) {
    throw new Error("Standalone validator drift detected in packages/contracts/dist/reference-validators.js");
  }
  if (/\beval\s*\(/.test(actualValidatorsCode) || /\bFunction\b/.test(actualValidatorsCode)) {
    throw new Error("Dynamic code evaluation detected in packages/contracts/dist/reference-validators.js");
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    referenceContract: {
      openApi30Digest: string;
      openApi31Digest: string;
      standaloneValidatorsDigest: string;
    };
  };
  if (manifest.referenceContract.openApi30Digest !== computeContractDigest(doc30)) {
    throw new Error("Stale OpenAPI 3.0 digest in packages/contracts/dist/manifest.json");
  }
  if (manifest.referenceContract.openApi31Digest !== computeContractDigest(doc31)) {
    throw new Error("Stale OpenAPI 3.1 digest in packages/contracts/dist/manifest.json");
  }
  if (manifest.referenceContract.standaloneValidatorsDigest !== expectedValidators.digest) {
    throw new Error("Stale standaloneValidatorsDigest in packages/contracts/dist/manifest.json");
  }

  // Ensure zero silent `any` in generated TypeScript bindings
  if (/\bany\b/.test(expectedBindings)) {
    throw new Error("Generated TypeScript bindings must not contain `any`");
  }

  // Typecheck generated bindings with TypeScript compiler in strict mode
  const program = ts.createProgram([bindingsPath], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext
  });
  const diagnostics = ts.getPreEmitDiagnostics(program, program.getSourceFile(bindingsPath));
  if (diagnostics.length > 0) {
    const formatted = diagnostics
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))
      .join("; ");
    throw new Error(`TypeScript diagnostics in generated contract bindings: ${formatted}`);
  }

  // Verify OpenAPI 3.0.3 and 3.1.0 documents with reference openapi-typescript AST parser
  const [verify30, verify31] = await Promise.all([
    verifyWithOpenApiTypescript(doc30),
    verifyWithOpenApiTypescript(doc31)
  ]);

  // Self-verify compatibility analyzer
  const selfDiff = diffOpenApiContracts(doc31, doc31);
  if (!selfDiff.compatible || !selfDiff.identical) {
    throw new Error("Contract compatibility self-check failed on identical documents");
  }

  console.log(
    `[check-contracts] PASS | oas30=${computeContractDigest(doc30).slice(0, 19)} (ast=${verify30.astNodeCount}) | oas31=${computeContractDigest(doc31).slice(0, 19)} (ast=${verify31.astNodeCount}) | drift=0`
  );
}

main().catch((err: unknown) => {
  console.error("[check-contracts] FAIL:", err);
  process.exit(1);
});
