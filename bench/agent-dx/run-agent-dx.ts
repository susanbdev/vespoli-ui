import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import * as esbuild from "esbuild";
import ts from "typescript";
import { auditSourceLaws, compileModule } from "../../packages/styled-compiler/src/index.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");

export interface AgentTaskDefinition {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly requiredTags: readonly string[];
  readonly maxEffectHooks: number;
  readonly maxJsGzipBytes: number;
  readonly usesStyledCompiler?: boolean;
  readonly referenceSolution: string;
}

export interface AgentEvaluationResult {
  readonly taskId: string;
  readonly passed: boolean;
  readonly score: number;
  readonly tsErrors: readonly string[];
  readonly lawViolations: readonly string[];
  readonly a11yViolations: readonly string[];
  readonly missingSemanticTags: readonly string[];
  readonly useStateCount: number;
  readonly useEffectCount: number;
  readonly domElementCount: number;
  readonly jsGzipBytes: number;
}

const PINNED_AGENT_TASKS: readonly AgentTaskDefinition[] = [
  {
    id: "task-01-accessible-form",
    title: "Accessible Validated Account Form",
    prompt:
      "Compose an accessible account settings form using @susanbdev/ui Form, Fieldset, Legend, ErrorSummary, Field, Label, Input, FieldError, Select, Checkbox, Switch, Toolbar, and Button with explicit htmlFor/id and aria-describedby bindings.",
    requiredTags: ["form", "fieldset", "legend", "label", "input", "select", "button"],
    maxEffectHooks: 0,
    maxJsGzipBytes: 3072,
    referenceSolution: `
      import React from "react";
      import {
        Button, Checkbox, ErrorSummary, Field, FieldError, Fieldset,
        Form, Heading, Input, Label, Legend, Link, List, ListItem,
        Select, Stack, Switch, Toolbar
      } from "@susanbdev/ui";

      export function renderTask() {
        return (
          <Form noValidate>
            <ErrorSummary aria-labelledby="err-h">
              <Heading level={3} size="sm" id="err-h">1 validation issue</Heading>
              <List><ListItem><Link href="#email">Provide a valid email.</Link></ListItem></List>
            </ErrorSummary>
            <Fieldset>
              <Legend>Organization Profile</Legend>
              <Stack gap={3}>
                <Field>
                  <Label htmlFor="email">Work email</Label>
                  <Input id="email" name="email" type="email" invalid aria-describedby="email-err" required />
                  <FieldError id="email-err">Provide a valid email.</FieldError>
                </Field>
                <Field>
                  <Label htmlFor="tier">Access role</Label>
                  <Select id="tier" name="tier" defaultValue="maintainer">
                    <option value="viewer">Viewer</option>
                    <option value="maintainer">Maintainer</option>
                  </Select>
                </Field>
                <Toolbar>
                  <Checkbox id="mfa" defaultChecked />
                  <Label htmlFor="mfa">Require hardware MFA</Label>
                </Toolbar>
                <Toolbar>
                  <Switch id="alerts" defaultChecked />
                  <Label htmlFor="alerts">Security notifications</Label>
                </Toolbar>
                <Toolbar>
                  <Button type="submit" variant="primary">Save settings</Button>
                </Toolbar>
              </Stack>
            </Fieldset>
          </Form>
        );
      }
    `
  },
  {
    id: "task-02-editorial-article",
    title: "12-Column Responsive Editorial Essay",
    prompt:
      "Build a long-form technical article layout using Container, Row, Col, Heading, Paragraph (reading measure), Quote, Figure, Image, Caption, and CodeBlock.",
    requiredTags: ["h1", "p", "blockquote", "figure", "img", "figcaption", "pre"],
    maxEffectHooks: 0,
    maxJsGzipBytes: 3072,
    referenceSolution: `
      import React from "react";
      import {
        Avatar, Badge, Caption, CodeBlock, Col, Container,
        Figure, Heading, Image, Paragraph, Quote, Row, Stack, Toolbar
      } from "@susanbdev/ui";

      export function renderTask() {
        return (
          <Container>
            <Row>
              <Col xs={12} md={8}>
                <Stack gap={4}>
                  <Toolbar>
                    <Avatar aria-label="Author" tone="accent">AB</Avatar>
                    <Badge tone="neutral">Architecture</Badge>
                  </Toolbar>
                  <Heading level={1} size="xl">Honest Native Primitives</Heading>
                  <Paragraph lead measure="reading">
                    Browser standards already solve semantics, focus, and top-layer stacking when exposed cleanly.
                  </Paragraph>
                  <Quote>Composition scales linearly without prop explosion.</Quote>
                  <Figure>
                    <Image
                      src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
                      alt="Raster diagram placeholder"
                    />
                    <Caption>Static extraction eliminates runtime style engines.</Caption>
                  </Figure>
                  <CodeBlock>{"export const Callout = styled.aside;"}</CodeBlock>
                </Stack>
              </Col>
            </Row>
          </Container>
        );
      }
    `
  },
  {
    id: "task-03-dense-virtual-table",
    title: "10,000-Row Virtualized Engineering Telemetry Table",
    prompt:
      "Render a dense virtualized 10,000-row table window using computeVirtualRange, VirtualSpacer bit rows, ChipBar filters, and Pagination.",
    requiredTags: ["table", "thead", "tbody", "tr", "th", "td", "nav"],
    maxEffectHooks: 0,
    maxJsGzipBytes: 2560,
    referenceSolution: `
      import React from "react";
      import {
        Badge, Button, Chip, ChipBar, HeaderCell, Pagination, Stack,
        Table, TableBody, TableCell, TableHead, TableRow, VirtualSpacer,
        computeVirtualRange
      } from "@susanbdev/ui";

      export function renderTask() {
        const range = computeVirtualRange(1440, 216, 36, 10000, 1);
        const rows: number[] = [];
        for (let i = range.startIndex; i < range.endIndex; i += 1) rows.push(i);

        return (
          <Stack gap={3}>
            <ChipBar aria-label="Active filters">
              <Chip operator="in" aria-label="Remove env production">env: production</Chip>
            </ChipBar>
            <Table aria-label="Telemetry shards">
              <TableHead>
                <TableRow>
                  <HeaderCell aria-sort="ascending">Shard</HeaderCell>
                  <HeaderCell>State</HeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {range.topSpacerBits.map((b) => <VirtualSpacer key={"t" + b} bit={b} />)}
                {rows.map((idx) => (
                  <TableRow key={idx}>
                    <TableCell>shard-{idx}</TableCell>
                    <TableCell><Badge tone="success">online</Badge></TableCell>
                  </TableRow>
                ))}
                {range.bottomSpacerBits.map((b) => <VirtualSpacer key={"b" + b} bit={b} />)}
              </TableBody>
            </Table>
            <Pagination hasPrev hasNext summary="Showing window of 10,000 shards" />
          </Stack>
        );
      }
    `
  },
  {
    id: "task-04-custom-theme-surface",
    title: "TypeScript-Authored Custom Brand Surface (@susanbdev/styled)",
    prompt:
      "Author a custom themed callout component and token configuration in TypeScript using @susanbdev/styled (styled, css, t, configure) with zero inline styles or authored .css files.",
    requiredTags: ["aside", "h2", "button"],
    maxEffectHooks: 0,
    maxJsGzipBytes: 3072,
    usesStyledCompiler: true,
    referenceSolution: `
      import React from "react";
      import { configure, css, styled, t } from "@susanbdev/styled";
      import { Button, Heading, Paragraph, Toolbar } from "@susanbdev/ui";

      export const brandConfig = configure({
        color: {
          primary: "#1e3a8a",
          onPrimary: "#ffffff"
        }
      });

      interface CalloutStyle {
        emphasized?: boolean;
      }

      export const BrandCallout = styled.aside<CalloutStyle>\`
        display: flex;
        flex-direction: column;
        gap: \${t.space[3]};
        padding: \${t.space[4]};
        border: 1px solid \${t.color.border};
        border-radius: \${t.radius.md};
        background: \${t.color.surface};

        \${(p: CalloutStyle) => p.emphasized && css\`
          border-color: \${t.color.primary};
        \`}
      \`;

      export function renderTask() {
        return (
          <BrandCallout emphasized>
            <Heading level={2}>Custom Maritime Brand Identity</Heading>
            <Paragraph>Compiled statically into modular SCSS and CSS custom properties.</Paragraph>
            <Toolbar>
              <Button variant="primary">Apply theme</Button>
            </Toolbar>
          </BrandCallout>
        );
      }
    `
  },
  {
    id: "task-05-async-spatial-motion",
    title: "Spatial Async Continuum & Top-Layer Inspector (Zero Spinner)",
    prompt:
      "Compose an async verification surface using Button (loading), PendingSurface, Alert, ErrorPanel, and Inspector with beginAsyncOrigin/settleAsyncOrigin and zero standalone Spinner components.",
    requiredTags: ["button", "section", "dialog"],
    maxEffectHooks: 0,
    maxJsGzipBytes: 3584,
    referenceSolution: `
      import React from "react";
      import {
        Alert, Button, ErrorPanel, Heading, Inspector, Paragraph,
        PendingSurface, Properties, PropertyItem, Stack, Toolbar,
        beginAsyncOrigin, settleAsyncOrigin
      } from "@susanbdev/ui";

      export function triggerVerification(setPending: (v: boolean) => void) {
        return beginAsyncOrigin(() => setPending(true)).then(() =>
          settleAsyncOrigin("resolve", () => setPending(false))
        );
      }

      export function renderTask() {
        return (
          <Stack gap={3}>
            <Toolbar>
              <Button variant="primary" loading={false}>Run attestation</Button>
            </Toolbar>
            <PendingSurface aria-busy={false}>
              <Alert severity="info">Attestation ready for inspection.</Alert>
            </PendingSurface>
            <ErrorPanel>
              <Heading level={3} size="sm">Fallback recovery surface</Heading>
              <Paragraph muted>Preserves spatial geometry on failure.</Paragraph>
            </ErrorPanel>
            <Inspector open={false} aria-label="Attestation details">
              <Properties>
                <PropertyItem mono term="Digest" value="sha256:9d9a244b" />
              </Properties>
            </Inspector>
          </Stack>
        );
      }
    `
  }
];

function checkTypeScriptStrict(sourceCode: string, taskName: string): string[] {
  const virtualPath = path.join(REPO_ROOT, "packages", "docs", "src", `__agent_${taskName}.tsx`);
  const defaultHost = ts.createCompilerHost({
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    baseUrl: REPO_ROOT,
    paths: {
      "@susanbdev/ui": ["./packages/ui/src/index.ts"],
      "@susanbdev/styled": ["./packages/styled/src/index.ts"],
      "@susanbdev/lifecycle": ["./packages/lifecycle/src/index.ts"],
      "@susanbdev/data": ["./packages/data/src/index.ts"],
      "@susanbdev/contracts": ["./packages/contracts/src/index.ts"]
    }
  });

  const origGetSourceFile = defaultHost.getSourceFile.bind(defaultHost);
  defaultHost.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    if (path.resolve(fileName) === path.resolve(virtualPath)) {
      return ts.createSourceFile(fileName, sourceCode, languageVersion, true, ts.ScriptKind.TSX);
    }
    return origGetSourceFile(fileName, languageVersion, onError, shouldCreate);
  };
  const origFileExists = defaultHost.fileExists.bind(defaultHost);
  defaultHost.fileExists = (fileName) => {
    if (path.resolve(fileName) === path.resolve(virtualPath)) return true;
    return origFileExists(fileName);
  };

  const program = ts.createProgram([virtualPath], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    baseUrl: REPO_ROOT,
    paths: {
      "@susanbdev/ui": ["./packages/ui/src/index.ts"],
      "@susanbdev/styled": ["./packages/styled/src/index.ts"],
      "@susanbdev/lifecycle": ["./packages/lifecycle/src/index.ts"],
      "@susanbdev/data": ["./packages/data/src/index.ts"],
      "@susanbdev/contracts": ["./packages/contracts/src/index.ts"]
    }
  }, defaultHost);

  const sf = program.getSourceFile(virtualPath);
  const diags = sf ? ts.getPreEmitDiagnostics(program, sf) : [];
  return diags.map((d) => ts.flattenDiagnosticMessageText(d.messageText, " "));
}

function auditHtmlAccessibilityAndSemantics(
  html: string,
  requiredTags: readonly string[]
): {
  a11yViolations: string[];
  missingSemanticTags: string[];
  domElementCount: number;
} {
  const a11yViolations: string[] = [];
  if (/\sstyle=/.test(html)) {
    a11yViolations.push("Inline style attribute emitted in rendered HTML");
  }

  const tagMatches = [...html.matchAll(/<([a-z0-9-]+)\b([^>]*)>/gi)];
  const presentTags = new Set(tagMatches.map((m) => m[1]!.toLowerCase()));
  const missingSemanticTags = requiredTags.filter((t) => !presentTags.has(t.toLowerCase()));

  // Collect all <label for="..."> targets
  const labelForIds = new Set<string>();
  for (const [, tag, attrs] of tagMatches) {
    if (tag!.toLowerCase() === "label") {
      const m = /\bfor="([^"]+)"/i.exec(attrs ?? "");
      if (m?.[1]) labelForIds.add(m[1]);
    }
  }

  // Every <input>, <select>, <textarea> must have an associated label[for=id] or aria-label / aria-labelledby
  for (const [, tag, attrs] of tagMatches) {
    const lower = tag!.toLowerCase();
    if (lower === "input" || lower === "select" || lower === "textarea") {
      const attrStr = attrs ?? "";
      if (/\btype="hidden"/i.test(attrStr)) continue;
      const idMatch = /\bid="([^"]+)"/i.exec(attrStr);
      const hasAriaLabel = /\baria-label(?:ledby)?="[^"]+"/i.test(attrStr);
      const hasBoundLabel = Boolean(idMatch?.[1] && labelForIds.has(idMatch[1]));
      if (!hasAriaLabel && !hasBoundLabel) {
        a11yViolations.push(`<${lower}> control lacks associated <Label htmlFor> or aria-label`);
      }
    }
    if (lower === "img") {
      if (!/\balt="[^"]*"/i.test(attrs ?? "")) {
        a11yViolations.push("<img> element lacks required alt attribute");
      }
    }
  }

  return {
    a11yViolations,
    missingSemanticTags,
    domElementCount: tagMatches.length
  };
}

function dedentSource(raw: string): string {
  const lines = raw.replace(/^\n+|\n+\s*$/g, "").split("\n");
  let minIndent = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = /^(\s*)/.exec(line);
    minIndent = Math.min(minIndent, match ? match[1]!.length : 0);
  }
  const shift = Number.isFinite(minIndent) ? minIndent : 0;
  return lines.map((l) => l.slice(shift)).join("\n") + "\n";
}

export async function evaluateAgentSubmission(
  task: AgentTaskDefinition,
  rawSourceCode: string
): Promise<AgentEvaluationResult> {
  const sourceCode = dedentSource(rawSourceCode);
  const tsErrors = checkTypeScriptStrict(sourceCode, task.id);

  const lawViolations: string[] = [];
  const compilerDiags = auditSourceLaws(sourceCode, {
    isUiPackage: false,
    filePath: `${task.id}.tsx`
  });
  for (const d of compilerDiags) {
    lawViolations.push(`${d.code}: ${d.message}`);
  }
  if (/\bstyle\s*=\s*\{|\bdangerouslySetInnerHTML\b/.test(sourceCode)) {
    lawViolations.push(
      "VUI_LAW4: Inline style={{ ... }} and dangerouslySetInnerHTML are prohibited"
    );
  }
  if (/\bSpinner\b/.test(sourceCode)) {
    lawViolations.push("VUI_LAW7: Standalone Spinner usage is prohibited");
  }
  if (/\basChild\b|\bcloneElement\b|\bslots\b/.test(sourceCode)) {
    lawViolations.push("VUI_COMP: Prohibited composition anti-pattern (asChild/cloneElement/slots)");
  }

  const useStateCount = (sourceCode.match(/\buseState\s*\(/g) ?? []).length;
  const useEffectCount = (sourceCode.match(/\buseEffect\s*\(/g) ?? []).length;
  if (useEffectCount > task.maxEffectHooks) {
    lawViolations.push(
      `Excessive useEffect count (${useEffectCount} > ${task.maxEffectHooks})`
    );
  }

  let a11yViolations: string[] = [];
  let missingSemanticTags: string[] = [];
  let domElementCount = 0;
  let jsGzipBytes = 0;

  if (tsErrors.length === 0 && lawViolations.length === 0) {
    const transformedCode = task.usesStyledCompiler
      ? compileModule(sourceCode, task.id).esmCode
      : sourceCode;

    // Measure browser consumer JS bundle size (React externalized)
    const sizeBuild = await esbuild.build({
      stdin: {
        contents: transformedCode,
        resolveDir: REPO_ROOT,
        loader: "tsx"
      },
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      platform: "browser",
      external: ["react", "react-dom", "react/jsx-runtime"],
      jsx: "automatic"
    });
    jsGzipBytes = zlib.gzipSync(
      Buffer.from(sizeBuild.outputFiles[0]?.text ?? "", "utf8"),
      { level: 9 }
    ).length;
    if (jsGzipBytes > task.maxJsGzipBytes) {
      lawViolations.push(
        `JS bundle (${jsGzipBytes}B gzip) exceeds task budget (${task.maxJsGzipBytes}B)`
      );
    }

    // Execute renderTask() via SSR to inspect honest semantic HTML & accessibility
    const runDir = path.join(REPO_ROOT, ".agent-dx-run");
    fs.mkdirSync(runDir, { recursive: true });
    const runNonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ssrOut = path.join(runDir, `${task.id}-${runNonce}.mjs`);
    try {
      await esbuild.build({
        stdin: {
          contents: `
            import { renderToStaticMarkup } from "react-dom/server";
            ${transformedCode}
            export function renderHtml(): string {
              return renderToStaticMarkup(renderTask());
            }
          `,
          resolveDir: REPO_ROOT,
          loader: "tsx"
        },
        outfile: ssrOut,
        bundle: true,
        format: "esm",
        platform: "node",
        external: ["react", "react-dom", "react-dom/server", "react/jsx-runtime"],
        jsx: "automatic"
      });
      const mod = (await import(`file://${ssrOut}`)) as { renderHtml: () => string };
      const html = mod.renderHtml();
      const htmlAudit = auditHtmlAccessibilityAndSemantics(html, task.requiredTags);
      a11yViolations = htmlAudit.a11yViolations;
      missingSemanticTags = htmlAudit.missingSemanticTags;
      domElementCount = htmlAudit.domElementCount;
    } finally {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  }

  let score = 100;
  score -= tsErrors.length * 35;
  score -= lawViolations.length * 30;
  score -= a11yViolations.length * 25;
  score -= missingSemanticTags.length * 15;
  score = Math.max(0, score);

  const passed =
    tsErrors.length === 0 &&
    lawViolations.length === 0 &&
    a11yViolations.length === 0 &&
    missingSemanticTags.length === 0;

  return {
    taskId: task.id,
    passed,
    score,
    tsErrors,
    lawViolations,
    a11yViolations,
    missingSemanticTags,
    useStateCount,
    useEffectCount,
    domElementCount,
    jsGzipBytes
  };
}

async function main(): Promise<void> {
  const results: AgentEvaluationResult[] = [];
  for (const task of PINNED_AGENT_TASKS) {
    const res = await evaluateAgentSubmission(task, task.referenceSolution);
    if (!res.passed) {
      throw new Error(
        `Reference solution failed for ${task.id}: ${JSON.stringify(res, null, 2)}`
      );
    }
    results.push(res);
  }

  // Verify negative controls: deterministic detection of common LLM anti-patterns
  const formTask = PINNED_AGENT_TASKS[0]!;

  const hallucinatedPropCheck = await evaluateAgentSubmission(
    formTask,
    `import React from "react";
     import { Button } from "@susanbdev/ui";
     export function renderTask() {
       return <Button colorScheme="blue">Invalid Prop</Button>;
     }`
  );
  assert.equal(
    hallucinatedPropCheck.passed,
    false,
    "Scorer must reject hallucinated prop `colorScheme` via strict TypeScript check"
  );
  assert.equal(hallucinatedPropCheck.tsErrors.length > 0, true);

  const inlineStyleCheck = await evaluateAgentSubmission(
    formTask,
    `import React from "react";
     export function renderTask() {
       return <div style={{ padding: 12 }}>Forbidden inline style</div>;
     }`
  );
  assert.equal(
    inlineStyleCheck.passed,
    false,
    "Scorer must reject inline style violation"
  );
  assert.equal(inlineStyleCheck.lawViolations.length > 0, true);

  const unlabeledInputCheck = await evaluateAgentSubmission(
    {
      ...formTask,
      requiredTags: ["input"]
    },
    `import React from "react";
     import { Input } from "@susanbdev/ui";
     export function renderTask() {
       return <Input type="email" />;
     }`
  );
  assert.equal(
    unlabeledInputCheck.passed,
    false,
    "Scorer must reject unlabeled <Input /> accessibility violation"
  );
  assert.equal(unlabeledInputCheck.a11yViolations.length > 0, true);

  const report = {
    schemaVersion: 1,
    timestamp: new Date().toISOString(),
    executionMode: "offline-deterministic (zero external LLM API calls)",
    taskCount: results.length,
    referencePassRate: `${results.filter((r) => r.passed).length}/${results.length}`,
    negativeControlsRejected: "3/3 (hallucinated-prop, inline-style, unlabeled-input)",
    tasks: results
  };

  fs.mkdirSync(DOCS_DIST, { recursive: true });
  fs.writeFileSync(
    path.join(DOCS_DIST, "agent-dx-report.json"),
    JSON.stringify(report, null, 2) + "\n",
    "utf8"
  );

  console.log(
    `[bench:agent-dx] PASS | tasks=${report.referencePassRate} (avg score 100/100) | negative_controls=3/3 rejected`
  );
  for (const r of results) {
    console.log(
      `  - ${r.taskId.padEnd(30)}: score=${r.score}/100 | domNodes=${String(r.domElementCount).padStart(2)} | jsGzip=${r.jsGzipBytes}B | effects=${r.useEffectCount}`
    );
  }
}

main().catch((err: unknown) => {
  console.error("[bench:agent-dx] FAIL:", err);
  process.exit(1);
});
