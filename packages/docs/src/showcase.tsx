import React, { useState } from "react";
import { useMotion, useOperation, usePaint, useRender } from "@vespoli/lifecycle";
import { THEME_PRESETS } from "@vespoli/styled";
import {
  Alert,
  Avatar,
  Badge,
  Breadcrumbs,
  Button,
  ButtonGroup,
  Card,
  Checkbox,
  Chip,
  ChipBar,
  Code,
  CodeBlock,
  Col,
  Combobox,
  Container,
  Crumb,
  Dialog,
  Disclosure,
  Divider,
  ErrorPanel,
  ErrorSummary,
  Field,
  FieldError,
  FieldHint,
  Fieldset,
  Form,
  HeaderCell,
  Heading,
  Input,
  Inspector,
  Label,
  Legend,
  Link,
  List,
  ListItem,
  Listbox,
  MetricItem,
  Metrics,
  MultiSelect,
  Option,
  Pagination,
  Paragraph,
  PendingSurface,
  Popover,
  Progress,
  Properties,
  PropertyItem,
  Quote,
  Radio,
  Range,
  Row,
  Select,
  Shell,
  Spacer,
  Stack,
  Summary,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Text,
  Textarea,
  Toolbar,
  VirtualSpacer,
  beginAsyncOrigin,
  computeVirtualRange,
  filterOptions,
  morphClose,
  morphOpen,
  resolveComboboxKey,
  restoreOriginFocus,
  settleAsyncOrigin,
  trackOrigin
} from "vespoli-ui";

export type ShowcaseThemeId = "verdant" | "editorial" | "expressive" | "dense";

export interface ShowcaseDeploymentItem {
  readonly id: string;
  readonly service: string;
  readonly environment: "staging" | "production";
  readonly status: "active" | "paused" | "archived";
  readonly notes: string | null;
}

export interface ShowcaseProps {
  readonly initialTheme?: ShowcaseThemeId;
  readonly initialDark?: boolean;
  readonly initialDeployments?: readonly ShowcaseDeploymentItem[];
}

const DEFAULT_DEPLOYMENTS: readonly ShowcaseDeploymentItem[] = [
  {
    id: "dep_01",
    service: "vespoli-docs-edge",
    environment: "production",
    status: "active",
    notes: "Streaming SSR worker verified on workerd"
  },
  {
    id: "dep_02",
    service: "vespoli-control-api",
    environment: "staging",
    status: "paused",
    notes: "Canary schema validation gate"
  },
  {
    id: "dep_03",
    service: "vespoli-font-cdn",
    environment: "production",
    status: "active",
    notes: "Immutable WOFF2 subset cache"
  }
];

const ENVIRONMENTS = ["production", "staging", "canary", "local-edge"] as const;

const SWATCHES = [
  { key: "primary", label: "Primary Action", token: "--vui-color-primary" },
  { key: "accent", label: "Highlight Accent", token: "--vui-color-accent" },
  { key: "surface", label: "Card Surface", token: "--vui-color-surface" },
  { key: "raised", label: "Raised Control", token: "--vui-color-raised" },
  { key: "warn", label: "Warning Signal", token: "--vui-color-warn" },
  { key: "danger", label: "Critical Signal", token: "--vui-color-danger" }
] as const;

export function ShowcaseApp({
  initialTheme = "verdant",
  initialDark = false,
  initialDeployments = DEFAULT_DEPLOYMENTS
}: ShowcaseProps) {
  const [activeTheme, setActiveTheme] = useState<ShowcaseThemeId>(initialTheme);
  const [darkMode, setDarkMode] = useState<boolean>(initialDark);

  // Opt-in @vespoli/lifecycle observation
  const [paintSummary, setPaintSummary] = useState<string>("awaiting-paint");
  const [commitCount, setCommitCount] = useState<number>(0);
  const [motionCount, setMotionCount] = useState<number>(0);
  const [opEvents, setOpEvents] = useState<readonly string[]>([]);
  const [asyncPending, setAsyncPending] = useState<boolean>(false);

  usePaint({
    onFirstPaint: (ev) => {
      setPaintSummary(`fp:${Math.round(ev.startTimeMs ?? 0)}ms`);
    },
    onFirstContentfulPaint: (ev) => {
      setPaintSummary(`fcp:${Math.round(ev.startTimeMs ?? 0)}ms`);
    },
    onUnavailable: () => {
      setPaintSummary("paint-observer-unavailable");
    }
  });

  useRender({
    onFirstCommit: () => {
      setCommitCount(1);
    }
  });

  const { transition } = useMotion({
    onTransitionEnd: () => {
      setMotionCount((n) => n + 1);
    }
  });

  const verificationOp = useOperation(
    async (_ctx, mode: "resolve" | "fail") => {
      await new Promise((r) => setTimeout(r, 35));
      if (mode === "fail") {
        throw new Error("Simulated upstream OpenAPI digest mismatch");
      }
      return "sha256:verified-offline";
    },
    {
      onLoadingStart: () => setOpEvents((prev) => [...prev, "loading-start"]),
      onSuccess: () => setOpEvents((prev) => [...prev, "success"]),
      onError: () => setOpEvents((prev) => [...prev, "error"]),
      onLoadingEnd: () => setOpEvents((prev) => [...prev, "loading-end"])
    }
  );

  // Form & Selection state
  const [email, setEmail] = useState<string>("ada@vespoli.dev");
  const [emailInvalid, setEmailInvalid] = useState<boolean>(false);
  const [formSaved, setFormSaved] = useState<boolean>(false);
  const [role, setRole] = useState<string>("maintainer");
  const [notes, setNotes] = useState<string>("Zero runtime CSS-in-JS verified.");
  const [requireKey, setRequireKey] = useState<boolean>(true);
  const [autoAudit, setAutoAudit] = useState<boolean>(true);
  const [channel, setChannel] = useState<"stable" | "canary">("stable");
  const [concurrency, setConcurrency] = useState<number>(8);

  const [comboQuery, setComboQuery] = useState<string>("production");
  const [comboOpen, setComboOpen] = useState<boolean>(false);
  const [comboActiveIdx, setComboActiveIdx] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<readonly string[]>([
    "us-east",
    "eu-central"
  ]);

  // Table, Pagination, Dialog, Popover, Inspector & Card Morph state
  const [tablePage, setTablePage] = useState<number>(0);
  const [inspectedRow, setInspectedRow] = useState<ShowcaseDeploymentItem | null>(
    null
  );
  const [dialogOpen, setDialogOpen] = useState<boolean>(false);
  const [popoverOpen, setPopoverOpen] = useState<boolean>(false);
  const [expandedCard, setExpandedCard] = useState<boolean>(false);
  const [asyncStatus, setAsyncStatus] = useState<"idle" | "ok" | "err">("idle");

  const applyThemeAttributes = (nextTheme: ShowcaseThemeId, nextDark: boolean) => {
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-vui-theme", nextTheme);
      const scheme = nextDark || nextTheme === "dense" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", scheme);
    }
  };

  const handleSelectTheme = (nextTheme: ShowcaseThemeId) => {
    void transition(
      () => {
        setActiveTheme(nextTheme);
        const nextDark = nextTheme === "dense" ? true : darkMode;
        setDarkMode(nextDark);
        applyThemeAttributes(nextTheme, nextDark);
      },
      { recipe: "fade-through" }
    );
  };

  const handleToggleDark = () => {
    const nextDark = !darkMode;
    void transition(
      () => {
        setDarkMode(nextDark);
        applyThemeAttributes(activeTheme, nextDark);
      },
      { recipe: "fade-through" }
    );
  };

  const filteredEnvs = filterOptions(ENVIRONMENTS, comboQuery, (item) => item);

  const handleComboKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    const step = resolveComboboxKey(
      ev.key,
      comboActiveIdx,
      filteredEnvs.length,
      comboOpen
    );
    if (step.action === "none") return;
    ev.preventDefault();
    if (step.action === "open" || step.action === "navigate") {
      setComboOpen(true);
      setComboActiveIdx(Math.max(0, step.nextIndex));
    } else if (step.action === "commit") {
      const picked = filteredEnvs[step.nextIndex];
      if (picked) {
        setComboQuery(picked);
      }
      setComboOpen(false);
    } else if (step.action === "close") {
      setComboOpen(false);
    }
  };

  const handleFormSubmit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!email.includes("@") || email.trim().length < 5) {
      setEmailInvalid(true);
      setFormSaved(false);
      return;
    }
    setEmailInvalid(false);
    setFormSaved(true);
  };

  const handleAsyncVerify = async (mode: "resolve" | "fail") => {
    const doc = typeof document !== "undefined" ? document : undefined;
    if (doc) trackOrigin(doc);
    await beginAsyncOrigin(() => setAsyncPending(true));
    try {
      await verificationOp.run(mode).promise;
      await settleAsyncOrigin("resolve", () => {
        setAsyncPending(false);
        setAsyncStatus("ok");
      });
    } catch {
      await settleAsyncOrigin("reject", () => {
        setAsyncPending(false);
        setAsyncStatus("err");
      });
    }
  };

  // Virtualized 10,000-row window
  const totalVirtualRows = 10_000;
  const pageWindowRows = 5;
  const virtualRange = computeVirtualRange(
    tablePage * pageWindowRows * 38,
    pageWindowRows * 38,
    38,
    totalVirtualRows,
    0
  );
  const virtualIndices: number[] = [];
  for (let i = virtualRange.startIndex; i < virtualRange.endIndex; i += 1) {
    virtualIndices.push(i);
  }

  const effectiveScheme = darkMode || activeTheme === "dense" ? "dark" : "light";

  return (
    <Shell
      className="vui-showcase-shell"
      data-vui-theme={activeTheme}
      data-theme={effectiveScheme}
    >
      <header>
        <Container>
          <Spacer />
          <Row align="center">
            <Col xs={12} md={5}>
              <Toolbar>
                <Avatar aria-label="Vespoli UI" tone="accent">
                  VU
                </Avatar>
                <Text weight="semibold" size="lg">
                  Vespoli UI V1
                </Text>
                <Badge tone="accent">v1.0.0</Badge>
              </Toolbar>
            </Col>
            <Col xs={12} md={7}>
              <Toolbar justify="between">
                <Breadcrumbs aria-label="Showcase sections">
                  <Crumb href="#styleguide" current>
                    Styleguide
                  </Crumb>
                  <Crumb href="#forms">Forms</Crumb>
                  <Crumb href="#data-plane">Data Plane</Crumb>
                  <Crumb href="#motion-overlays">Motion</Crumb>
                  <a className="vui-crumb" href="benchmarks/">Benchmarks</a>
                </Breadcrumbs>

                <Button
                  compact
                  variant="quiet"
                  aria-pressed={darkMode}
                  data-testid="toggle-dark-mode"
                  onClick={handleToggleDark}
                >
                  {effectiveScheme === "dark" ? "Dark scheme" : "Light scheme"}
                </Button>
              </Toolbar>
            </Col>
          </Row>
        </Container>
      </header>

      <main id="main-content">
        <Container>
          <Stack gap={6}>
            <Spacer />

            {/* Hero & Theme Switcher */}
            <Card padding="lg">
              <Stack gap={4}>
                <Toolbar justify="between">
                  <Badge tone="accent">Agent-Native React Component Library</Badge>
                  <Text
                    size="xs"
                    tone="muted"
                    mono
                    data-testid="lifecycle-hud"
                    data-paint={paintSummary}
                    data-commits={String(commitCount)}
                    data-motions={String(motionCount)}
                    data-op-events={opEvents.join(",")}
                  >
                    lifecycle: {paintSummary} | commits={commitCount} | motions={motionCount} | ops={opEvents.length}
                  </Text>
                </Toolbar>

                <Heading level={1} size="xl">
                  Beautiful interfaces. Boring implementation.
                </Heading>
                <Paragraph lead measure="reading">
                  Every component renders a single honest semantic HTML element, compiles
                  JavaScript-authored styles into modular SCSS and static CSS with 0 B
                  runtime overhead, and adapts across editorial, consumer, and dense
                  operational identities through semantic CSS custom properties.
                </Paragraph>

                <Toolbar>
                  <Text size="sm" weight="medium">
                    Active Identity:
                  </Text>
                  <ButtonGroup aria-label="Theme identity presets">
                    {THEME_PRESETS.map((preset) => (
                      <Button
                        key={preset.id}
                        compact
                        variant={activeTheme === preset.id ? "primary" : "secondary"}
                        aria-pressed={activeTheme === preset.id}
                        data-testid={`theme-${preset.id}`}
                        onClick={() => handleSelectTheme(preset.id)}
                      >
                        {preset.id}
                      </Button>
                    ))}
                  </ButtonGroup>
                </Toolbar>

                <Metrics aria-label="Architectural budgets">
                  <MetricItem trend="flat">
                    <Text size="xs" tone="muted">
                      Runtime CSS Engine
                    </Text>
                    <Text size="lg" weight="semibold" mono>
                      0 B
                    </Text>
                  </MetricItem>
                  <MetricItem trend="up">
                    <Text size="xs" tone="muted">
                      Stateless Primitives
                    </Text>
                    <Text size="lg" weight="semibold" mono>
                      104
                    </Text>
                  </MetricItem>
                  <MetricItem trend="up">
                    <Text size="xs" tone="muted">
                      Semantic Tokens
                    </Text>
                    <Text size="lg" weight="semibold" mono>
                      126
                    </Text>
                  </MetricItem>
                  <MetricItem trend="flat">
                    <Text size="xs" tone="muted">
                      Curated Identities
                    </Text>
                    <Text size="lg" weight="semibold" mono>
                      4 Themes
                    </Text>
                  </MetricItem>
                </Metrics>
              </Stack>
            </Card>

            {/* Section 1: Semantic Styleguide */}
            <Card id="styleguide" aria-labelledby="heading-styleguide">
              <Stack gap={4}>
                <Heading level={2} size="lg" id="heading-styleguide">
                  1. Semantic Token & Typography Styleguide
                </Heading>
                <Paragraph muted measure="reading">
                  Switch themes above to inspect live token cascade updates across Verdant,
                  Editorial (Fraunces + Instrument Sans), Expressive, and Dense dark
                  engineering presets with zero JavaScript re-styling.
                </Paragraph>

                <div className="vui-showcase-swatch-grid">
                  {SWATCHES.map((sw) => (
                    <Card key={sw.key} padding="sm">
                      <Stack gap={2}>
                        <div
                          className={`vui-showcase-swatch-chip vui-showcase-swatch-chip--${sw.key}`}
                          aria-hidden="true"
                        />
                        <Text size="sm" weight="medium">
                          {sw.label}
                        </Text>
                        <Code>{sw.token}</Code>
                      </Stack>
                    </Card>
                  ))}
                </div>

                <Divider />

                <Row>
                  <Col xs={12} md={7}>
                    <Stack gap={3}>
                      <Heading level={3}>Editorial Reading Hierarchy</Heading>
                      <Paragraph measure="reading">
                        Readable 68ch line measure, tabular numerals for operational metrics,
                        and high-contrast focus rings ensure WCAG 2.2 AA legibility across
                        both long-form technical essays and dense telemetry dashboards.
                      </Paragraph>
                      <Quote>
                        Make browser standards ergonomic rather than inventing proprietary
                        abstractions over HTML and CSS.
                      </Quote>
                    </Stack>
                  </Col>
                  <Col xs={12} md={5}>
                    <Card padding="sm">
                      <Stack gap={3}>
                        <Heading level={3}>Semantic Badges & Links</Heading>
                        <Toolbar>
                          <Badge tone="neutral">neutral</Badge>
                          <Badge tone="accent">accent</Badge>
                          <Badge tone="success">success</Badge>
                          <Badge tone="warn">warning</Badge>
                          <Badge tone="danger">critical</Badge>
                        </Toolbar>
                        <Paragraph>
                          Explore the generated{" "}
                          <Link href="#inspector-html">semantic HTML output</Link> below.
                        </Paragraph>
                      </Stack>
                    </Card>
                  </Col>
                </Row>
              </Stack>
            </Card>

            {/* Section 2: Composition-First Forms & Selection */}
            <Card id="forms" aria-labelledby="heading-forms">
              <Stack gap={4}>
                <Heading level={2} size="lg" id="heading-forms">
                  2. Accessible Forms, Combobox, & Multi-Select Composition
                </Heading>

                <Row>
                  <Col xs={12} md={6}>
                    <Form onSubmit={handleFormSubmit} noValidate data-testid="showcase-form">
                      {emailInvalid ? (
                        <ErrorSummary aria-labelledby="showcase-err-title">
                          <Heading level={3} size="sm" id="showcase-err-title">
                            Validation failed
                          </Heading>
                          <List>
                            <ListItem>
                              <Link href="#showcase-email">
                                Provide a valid maintainer email address.
                              </Link>
                            </ListItem>
                          </List>
                        </ErrorSummary>
                      ) : null}
                      {formSaved ? (
                        <Alert severity="success" data-testid="form-saved-alert">
                          Account preferences validated and saved.
                        </Alert>
                      ) : null}

                      <Fieldset>
                        <Legend>Release Maintainer Profile</Legend>
                        <Stack gap={3}>
                          <Field>
                            <Label htmlFor="showcase-email">Maintainer email</Label>
                            <Input
                              id="showcase-email"
                              name="email"
                              type="email"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              invalid={emailInvalid}
                              required
                              aria-describedby={
                                emailInvalid
                                  ? "showcase-email-error"
                                  : "showcase-email-hint"
                              }
                            />
                            {emailInvalid ? (
                              <FieldError id="showcase-email-error">
                                Provide a valid maintainer email address.
                              </FieldError>
                            ) : (
                              <FieldHint id="showcase-email-hint">
                                Bound via native htmlFor and aria-describedby.
                              </FieldHint>
                            )}
                          </Field>

                          <Field>
                            <Label htmlFor="showcase-role">Authorization tier</Label>
                            <Select
                              id="showcase-role"
                              name="role"
                              value={role}
                              onChange={(e) => setRole(e.target.value)}
                            >
                              <option value="auditor">Read-only auditor</option>
                              <option value="maintainer">Package maintainer</option>
                              <option value="architect">Principal architect</option>
                            </Select>
                          </Field>

                          <Field>
                            <Label htmlFor="showcase-notes">Release attestation note</Label>
                            <Textarea
                              id="showcase-notes"
                              name="notes"
                              rows={2}
                              value={notes}
                              onChange={(e) => setNotes(e.target.value)}
                            />
                          </Field>

                          <Fieldset>
                            <Legend>Rollout channel</Legend>
                            <Toolbar>
                              <Radio
                                id="channel-stable"
                                name="channel"
                                value="stable"
                                checked={channel === "stable"}
                                onChange={() => setChannel("stable")}
                              />
                              <Label htmlFor="channel-stable">Stable</Label>
                              <Radio
                                id="channel-canary"
                                name="channel"
                                value="canary"
                                checked={channel === "canary"}
                                onChange={() => setChannel("canary")}
                              />
                              <Label htmlFor="channel-canary">Canary</Label>
                            </Toolbar>
                          </Fieldset>

                          <Field>
                            <Label htmlFor="showcase-concurrency">
                              Worker concurrency ({concurrency})
                            </Label>
                            <Range
                              id="showcase-concurrency"
                              min={1}
                              max={16}
                              value={concurrency}
                              onChange={(e) => setConcurrency(Number(e.target.value))}
                            />
                          </Field>

                          <Toolbar>
                            <Checkbox
                              id="showcase-webauthn"
                              checked={requireKey}
                              onChange={(e) => setRequireKey(e.target.checked)}
                            />
                            <Label htmlFor="showcase-webauthn">
                              Enforce hardware key provenance
                            </Label>
                          </Toolbar>

                          <Toolbar>
                            <Switch
                              id="showcase-auto-audit"
                              checked={autoAudit}
                              onChange={(e) => setAutoAudit(e.target.checked)}
                            />
                            <Label htmlFor="showcase-auto-audit">
                              Continuous OpenAPI drift gate
                            </Label>
                          </Toolbar>

                          <Toolbar>
                            <Button type="submit" variant="primary" data-testid="form-submit-btn">
                              Save profile
                            </Button>
                          </Toolbar>
                        </Stack>
                      </Fieldset>
                    </Form>
                  </Col>

                  <Col xs={12} md={6}>
                    <Card padding="sm">
                      <Stack gap={4}>
                        <Heading level={3}>Keyboard Combobox & MultiSelect</Heading>

                        <Field>
                          <Label htmlFor="showcase-combobox">
                            Deployment environment (ArrowDown / Enter / Escape)
                          </Label>
                          <Combobox
                            id="showcase-combobox"
                            data-testid="env-combobox"
                            value={comboQuery}
                            expanded={comboOpen}
                            controlsId={comboOpen ? "showcase-env-listbox" : undefined}
                            activeOptionId={
                              comboOpen && filteredEnvs[comboActiveIdx]
                                ? `showcase-env-opt-${comboActiveIdx}`
                                : undefined
                            }
                            onFocus={() => setComboOpen(true)}
                            onChange={(e) => {
                              setComboQuery(e.target.value);
                              setComboOpen(true);
                              setComboActiveIdx(0);
                            }}
                            onKeyDown={handleComboKeyDown}
                          />
                          {comboOpen ? (
                            <Listbox
                              id="showcase-env-listbox"
                              data-testid="env-listbox"
                              aria-label="Deployment environments"
                            >
                              {filteredEnvs.map((env, idx) => (
                                <Option
                                  key={env}
                                  id={`showcase-env-opt-${idx}`}
                                  selected={comboQuery === env}
                                  highlighted={idx === comboActiveIdx}
                                  onClick={() => {
                                    setComboQuery(env);
                                    setComboOpen(false);
                                  }}
                                >
                                  {env}
                                </Option>
                              ))}
                            </Listbox>
                          ) : null}
                        </Field>

                        <Field>
                          <Label htmlFor="showcase-multiselect-input">
                            Selected edge regions
                          </Label>
                          <MultiSelect aria-label="Selected edge regions">
                            {selectedTags.map((tag) => (
                              <Chip
                                key={tag}
                                operator="in"
                                aria-label={`Remove region ${tag}`}
                                onClick={() =>
                                  setSelectedTags((prev) =>
                                    prev.filter((item) => item !== tag)
                                  )
                                }
                              >
                                {tag}
                              </Chip>
                            ))}
                            <Combobox
                              id="showcase-multiselect-input"
                              defaultValue=""
                              expanded={false}
                              placeholder="Filter regions..."
                            />
                          </MultiSelect>
                        </Field>

                        <Disclosure>
                          <Summary>Why external selection state?</Summary>
                          <Paragraph muted>
                            Stateless primitives never trap filter queries or option arrays
                            inside opaque closures, enabling URL search params, server
                            queries, or local state interchangeably.
                          </Paragraph>
                        </Disclosure>
                      </Stack>
                    </Card>
                  </Col>
                </Row>
              </Stack>
            </Card>

            {/* Section 3: Data Plane, Virtualized Table & Row -> Inspector Morph */}
            <Card id="data-plane" aria-labelledby="heading-data">
              <Stack gap={4}>
                <Heading level={2} size="lg" id="heading-data">
                  3. Validated API Data Plane, 10k-Row Virtualization, & Inspector Morph
                </Heading>

                <ChipBar aria-label="Active deployment filters">
                  <Badge tone="accent">OpenAPI 3.1 Validated</Badge>
                  <Text size="sm" tone="muted">
                    Click Inspect on any deployment row to morph open the native top-layer
                    Inspector drawer.
                  </Text>
                </ChipBar>

                <Table aria-label="Validated control-plane deployments">
                  <TableHead>
                    <TableRow>
                      <HeaderCell>ID</HeaderCell>
                      <HeaderCell>Service</HeaderCell>
                      <HeaderCell>Environment</HeaderCell>
                      <HeaderCell>Status</HeaderCell>
                      <HeaderCell>Action</HeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {initialDeployments.map((dep, idx) => (
                      <TableRow
                        key={dep.id}
                        selected={inspectedRow?.id === dep.id}
                        data-vui-key={dep.id}
                      >
                        <TableCell>
                          <Code>{dep.id}</Code>
                        </TableCell>
                        <TableCell>{dep.service}</TableCell>
                        <TableCell>{dep.environment}</TableCell>
                        <TableCell>
                          <Badge tone={dep.status === "active" ? "success" : "warn"}>
                            {dep.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Button
                            compact
                            data-testid={`row-inspect-${idx}`}
                            onClick={() => {
                              const doc =
                                typeof document !== "undefined" ? document : undefined;
                              if (doc) trackOrigin(doc);
                              const host = doc?.querySelector(
                                '[data-testid="row-inspector"]'
                              ) as HTMLElement | null;
                              if (host) {
                                void morphOpen(host, () => setInspectedRow(dep));
                              } else {
                                setInspectedRow(dep);
                              }
                            }}
                          >
                            Inspect
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <Heading level={3}>
                  10,000-Row Bit-Decomposed Virtual Table Window
                </Heading>

                <Table aria-label="10,000-row virtualized audit stream">
                  <TableHead>
                    <TableRow>
                      <HeaderCell aria-sort="ascending">Row</HeaderCell>
                      <HeaderCell>Partition</HeaderCell>
                      <HeaderCell>Latency Budget</HeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {virtualRange.topSpacerBits.map((bit) => (
                      <VirtualSpacer key={`vt-top-${bit}`} bit={bit} />
                    ))}
                    {virtualIndices.map((idx) => (
                      <TableRow key={idx}>
                        <TableCell>#{idx + 1}</TableCell>
                        <TableCell>shard-{(idx % 16) + 1}</TableCell>
                        <TableCell>{((idx * 7) % 11) + 2} ms</TableCell>
                      </TableRow>
                    ))}
                    {virtualRange.bottomSpacerBits.map((bit) => (
                      <VirtualSpacer key={`vt-bot-${bit}`} bit={bit} />
                    ))}
                  </TableBody>
                </Table>

                <Pagination aria-label="Virtual stream window navigation">
                  <Button
                    compact
                    disabled={tablePage === 0}
                    data-testid="page-prev-btn"
                    onClick={() =>
                      void transition(
                        () => setTablePage((p) => Math.max(0, p - 1)),
                        { recipe: "pagination-back" }
                      )
                    }
                  >
                    Previous window
                  </Button>
                  <Text size="sm" mono data-testid="page-indicator">
                    Rows {virtualRange.startIndex + 1}..{virtualRange.endIndex} of{" "}
                    {totalVirtualRows}
                  </Text>
                  <Button
                    compact
                    data-testid="page-next-btn"
                    onClick={() =>
                      void transition(
                        () => setTablePage((p) => p + 1),
                        { recipe: "pagination-forward" }
                      )
                    }
                  >
                    Next window
                  </Button>
                </Pagination>
              </Stack>
            </Card>

            {/* Section 4: Motion, Overlays & Async Origin Continuity */}
            <Card id="motion-overlays" aria-labelledby="heading-motion">
              <Stack gap={4}>
                <Heading level={2} size="lg" id="heading-motion">
                  4. Spatial Motion, Top-Layer Overlays, & Async Continuity
                </Heading>

                <Row>
                  <Col xs={12} md={6}>
                    <Card padding="sm">
                      <Stack gap={3}>
                        <Heading level={3}>Card Morph & Top-Layer Dialogs</Heading>
                        <Paragraph muted>
                          Native &lt;dialog&gt; and Popover APIs promote overlays into the
                          browser top-layer without z-index wars, while View Transitions
                          preserve spatial origin continuity.
                        </Paragraph>
                        <Toolbar>
                          <Button
                            variant="primary"
                            data-testid="open-dialog-btn"
                            onClick={() => {
                              const doc =
                                typeof document !== "undefined" ? document : undefined;
                              if (doc) trackOrigin(doc);
                              const host = doc?.querySelector(
                                '[data-testid="promo-dialog"]'
                              ) as HTMLElement | null;
                              if (host) {
                                void morphOpen(host, () => setDialogOpen(true));
                              } else {
                                setDialogOpen(true);
                              }
                            }}
                          >
                            Open release dialog
                          </Button>
                          <Button
                            data-testid="open-popover-btn"
                            onClick={() => setPopoverOpen((v) => !v)}
                          >
                            Toggle provenance popover
                          </Button>
                          <Button
                            variant="quiet"
                            data-testid="card-morph-toggle"
                            onClick={() =>
                              void transition(
                                () => setExpandedCard((v) => !v),
                                { recipe: "card-to-page" }
                              )
                            }
                          >
                            {expandedCard ? "Collapse detail card" : "Morph card to detail"}
                          </Button>
                        </Toolbar>

                        {expandedCard ? (
                          <Card data-testid="expanded-morph-card" padding="sm">
                            <Stack gap={2}>
                              <Badge tone="accent">Morphed Detail View</Badge>
                              <Heading level={4} size="sm">
                                Deterministic Bundle Verification
                              </Heading>
                              <Paragraph>
                                Button.js = 443 B gzip | vui-glyphs.woff2 = 1,370 B |
                                Runtime CSS engine = 0 B.
                              </Paragraph>
                            </Stack>
                          </Card>
                        ) : null}
                      </Stack>
                    </Card>
                  </Col>

                  <Col xs={12} md={6}>
                    <Card padding="sm">
                      <Stack gap={3}>
                        <Heading level={3}>
                          Async Button -&gt; Pending -&gt; Resolved Continuum
                        </Heading>
                        <Paragraph muted>
                          Standalone spinners are prohibited (Law 7). Async operations
                          anchor directly to the user-activated trigger and PendingSurface.
                        </Paragraph>
                        <Toolbar>
                          <Button
                            variant="primary"
                            loading={asyncPending}
                            data-testid="async-action-btn"
                            onClick={() => void handleAsyncVerify("resolve")}
                          >
                            Verify OpenAPI digest
                          </Button>
                          <Button
                            variant="danger"
                            loading={asyncPending}
                            data-testid="async-fail-btn"
                            onClick={() => void handleAsyncVerify("fail")}
                          >
                            Simulate mismatch
                          </Button>
                        </Toolbar>

                        <PendingSurface aria-busy={asyncPending}>
                          {asyncStatus === "ok" ? (
                            <Alert severity="success" data-testid="async-status-alert">
                              OpenAPI 3.1.0 contract digest verified with zero schema drift.
                            </Alert>
                          ) : asyncStatus === "err" ? (
                            <ErrorPanel data-testid="async-error-panel">
                              <Heading level={4} size="sm">
                                Contract verification halted
                              </Heading>
                              <Paragraph>
                                Simulated schema mismatch quarantined before cache commit.
                              </Paragraph>
                              <Toolbar>
                                <Button
                                  compact
                                  onClick={() => setAsyncStatus("idle")}
                                >
                                  Dismiss
                                </Button>
                              </Toolbar>
                            </ErrorPanel>
                          ) : (
                            <Field>
                              <Label htmlFor="showcase-readiness-progress">
                                Offline verification gate readiness
                              </Label>
                              <Progress
                                id="showcase-readiness-progress"
                                value={100}
                                max={100}
                              />
                            </Field>
                          )}
                        </PendingSurface>
                      </Stack>
                    </Card>
                  </Col>
                </Row>

                <Divider />

                <Stack gap={2} id="inspector-html">
                  <Heading level={3}>Inspectable Honest Semantic HTML</Heading>
                  <CodeBlock>{`<form class="vui-form" novalidate>
  <fieldset class="vui-fieldset">
    <legend class="vui-legend">Release Maintainer Profile</legend>
    <div class="vui-field">
      <label class="vui-label" for="showcase-email">Maintainer email</label>
      <input class="vui-input" id="showcase-email" type="email" required />
    </div>
    <button class="vui-button vui-button--primary" type="submit">Save profile</button>
  </fieldset>
</form>`}</CodeBlock>
                </Stack>
              </Stack>
            </Card>
          </Stack>
        </Container>
      </main>

      {/* Top-Layer Overlays */}
      <Dialog
        open={dialogOpen}
        aria-labelledby="promo-dialog-title"
        data-testid="promo-dialog"
        onClose={() => {
          setDialogOpen(false);
          if (typeof document !== "undefined") restoreOriginFocus(document);
        }}
      >
        <Stack gap={3}>
          <Heading level={3} id="promo-dialog-title">
            Promote Release Candidate
          </Heading>
          <Paragraph>
            All 7 architectural laws, WCAG 2.2 AA contrast audits, and offline
            conformance gates have passed.
          </Paragraph>
          <Toolbar justify="end">
            <Button
              data-testid="close-dialog-btn"
              onClick={() => {
                const doc = typeof document !== "undefined" ? document : undefined;
                const host = doc?.querySelector(
                  '[data-testid="promo-dialog"]'
                ) as HTMLElement | null;
                if (host) {
                  void morphClose(host, () => setDialogOpen(false));
                } else {
                  setDialogOpen(false);
                }
                if (doc) restoreOriginFocus(doc);
              }}
            >
              Close dialog
            </Button>
          </Toolbar>
        </Stack>
      </Dialog>

      <Inspector
        open={inspectedRow !== null}
        drawer="right"
        aria-labelledby="row-inspector-title"
        data-testid="row-inspector"
        onClose={() => {
          setInspectedRow(null);
          if (typeof document !== "undefined") restoreOriginFocus(document);
        }}
      >
        <Stack gap={4}>
          <Heading level={3} id="row-inspector-title">
            Deployment Inspector
          </Heading>
          {inspectedRow ? (
            <Properties>
              <PropertyItem mono term="ID" value={inspectedRow.id} />
              <PropertyItem term="Service" value={inspectedRow.service} />
              <PropertyItem term="Environment" value={inspectedRow.environment} />
              <PropertyItem term="Status" value={inspectedRow.status} />
              <PropertyItem term="Notes" value={inspectedRow.notes ?? "None"} />
            </Properties>
          ) : null}
          <Toolbar>
            <Button
              data-testid="close-inspector-btn"
              onClick={() => {
                const doc = typeof document !== "undefined" ? document : undefined;
                const host = doc?.querySelector(
                  '[data-testid="row-inspector"]'
                ) as HTMLElement | null;
                if (host) {
                  void morphClose(host, () => setInspectedRow(null));
                } else {
                  setInspectedRow(null);
                }
                if (doc) restoreOriginFocus(doc);
              }}
            >
              Close inspector
            </Button>
          </Toolbar>
        </Stack>
      </Inspector>

      <Popover id="showcase-popover" open={popoverOpen} data-testid="info-popover">
        <Stack gap={2}>
          <Text weight="semibold" size="sm">
            Zero-Runtime Compiler Provenance
          </Text>
          <Paragraph muted>
            Extracted statically by @vespoli/styled-compiler + vui-compile (#![forbid(unsafe_code)]).
          </Paragraph>
          <Button compact onClick={() => setPopoverOpen(false)}>
            Dismiss
          </Button>
        </Stack>
      </Popover>

      <footer>
        <Container>
          <Spacer />
          <Toolbar justify="between">
            <Text size="sm" tone="muted">
              Vespoli UI V1 -- Built for agents. Designed for humans. Compiled for the browser.
            </Text>
            <Code>style-src &apos;self&apos; | 0 B runtime CSS</Code>
          </Toolbar>
        </Container>
      </footer>
    </Shell>
  );
}
