import React from "react";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Caption,
  CanvasStage,
  Card,
  Checkbox,
  Chip,
  ChipBar,
  CodeBlock,
  Col,
  Combobox,
  Container,
  Dialog,
  Disclosure,
  Empty,
  ErrorPanel,
  ErrorSummary,
  Field,
  FieldError,
  FieldHint,
  Fieldset,
  Figure,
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
  MultiSelect,
  Option,
  Pagination,
  Paragraph,
  PendingSurface,
  Popover,
  Progress,
  Quote,
  Row,
  Select,
  Skeleton,
  Stack,
  Summary,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Toolbar,
  Tooltip,
  VirtualSpacer,
  computeVirtualRange
} from "@susanbdev/ui";

export function AccountSettingsFormExample(props: {
  readonly email?: string;
  readonly invalidEmail?: boolean;
  readonly onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const emailVal = props.email ?? "ada@vespoli.dev";
  const hasError = props.invalidEmail === true;

  return (
    <Form id="account-settings" onSubmit={props.onSubmit}>
      {hasError ? (
        <ErrorSummary aria-labelledby="account-err-heading">
          <Heading level={3} size="sm" id="account-err-heading">
            Please resolve 1 validation issue
          </Heading>
          <List>
            <ListItem>
              <Link href="#account-email">
                Enter a valid organization email address.
              </Link>
            </ListItem>
          </List>
        </ErrorSummary>
      ) : null}

      <Fieldset>
        <Legend>Account details</Legend>

        <Stack gap={4}>
          <Field>
            <Label htmlFor="account-email">Email address</Label>
            <Input
              id="account-email"
              name="email"
              type="email"
              defaultValue={emailVal}
              autoComplete="email"
              required
              invalid={hasError}
              aria-describedby={hasError ? "account-email-err" : "account-email-hint"}
            />
            {hasError ? (
              <FieldError id="account-email-err">
                Enter a valid organization email address.
              </FieldError>
            ) : (
              <FieldHint id="account-email-hint">
                Used for cryptographic release attestations.
              </FieldHint>
            )}
          </Field>

          <Field>
            <Label htmlFor="account-role">Workspace role</Label>
            <Select id="account-role" name="role" defaultValue="maintainer">
              <option value="viewer">Read-only auditor</option>
              <option value="maintainer">Release maintainer</option>
              <option value="admin">Security administrator</option>
            </Select>
          </Field>

          <Toolbar>
            <Checkbox id="account-hardware-key" name="hardwareKey" defaultChecked />
            <Label htmlFor="account-hardware-key">Require WebAuthn key</Label>
          </Toolbar>

          <Toolbar>
            <Switch id="account-digest" name="weeklyDigest" defaultChecked />
            <Label htmlFor="account-digest">Send weekly conformance digest</Label>
          </Toolbar>

          <Toolbar>
            <Checkbox id="account-consent" name="shareTelemetry" />
            <Label htmlFor="account-consent">Share diagnostic telemetry</Label>
          </Toolbar>
          <Paragraph id="account-status" role="status" />

          <Toolbar>
            <Button type="submit" variant="primary">
              Save changes
            </Button>
            <Button type="reset" variant="quiet">
              Reset
            </Button>
          </Toolbar>
        </Stack>
      </Fieldset>
    </Form>
  );
}

export function SelectionAndFilteringExample() {
  const environments = ["production", "staging", "canary"] as const;
  return (
    <Stack gap={4}>
      <ChipBar aria-label="Deployment filters">
        <Chip operator="in" aria-label="Remove region us-east">
          region: us-east
        </Chip>
        <Chip operator="not" aria-label="Remove status archived">
          status: archived
        </Chip>
      </ChipBar>

      <Field>
        <Label htmlFor="env-combobox">Target environment</Label>
        <Combobox
          id="env-combobox"
          defaultValue="production"
          expanded
          controlsId="env-listbox"
          activeOptionId="env-opt-0"
        />
        <Listbox id="env-listbox" aria-label="Available environments">
          {environments.map((env, idx) => (
            <Option
              key={env}
              id={`env-opt-${idx}`}
              selected={idx === 0}
              highlighted={idx === 0}
            >
              {env}
            </Option>
          ))}
        </Listbox>
      </Field>

      <Field>
        <Label htmlFor="region-multiselect-input">Active regions</Label>
        <MultiSelect aria-label="Selected regions">
          <Chip operator="in" aria-label="Remove us-west">
            us-west
          </Chip>
          <Combobox
            id="region-multiselect-input"
            defaultValue=""
            expanded={false}
            placeholder="Add region..."
          />
        </MultiSelect>
      </Field>
    </Stack>
  );
}

export function DenseVirtualTableExample() {
  const totalRows = 5_000;
  const rowHeight = 36;
  const win = computeVirtualRange(0, 180, rowHeight, totalRows, 2);

  const visibleIndices: number[] = [];
  for (let i = win.startIndex; i < win.endIndex; i += 1) {
    visibleIndices.push(i);
  }

  return (
    <Stack gap={3}>
      <div
        className="docs-virtual-viewport"
        tabIndex={0}
        role="region"
        aria-label="Virtualized deployment telemetry viewport"
      >
        <Table aria-label="Virtualized deployment telemetry">
          <TableHead>
            <TableRow>
              <HeaderCell aria-sort="ascending">Sequence</HeaderCell>
              <HeaderCell>Service</HeaderCell>
              <HeaderCell>Status</HeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {win.topSpacerBits.map((bit) => (
              <VirtualSpacer key={`top-${bit}`} bit={bit} />
            ))}
            {visibleIndices.map((idx) => (
              <TableRow key={idx} selected={idx === win.startIndex}>
                <TableCell>#{idx + 1}</TableCell>
                <TableCell>edge-worker-{idx % 12}</TableCell>
                <TableCell>
                  <Badge tone="accent">healthy</Badge>
                </TableCell>
              </TableRow>
            ))}
            {win.bottomSpacerBits.map((bit) => (
              <VirtualSpacer key={`bot-${bit}`} bit={bit} />
            ))}
          </TableBody>
        </Table>
      </div>

      <Pagination aria-label="Telemetry pages">
        <Button variant="quiet" compact>
          Previous
        </Button>
        <Badge tone="neutral">
          Rows {win.startIndex + 1}..{win.endIndex} of {totalRows}
        </Badge>
        <Button variant="quiet" compact>
          Next
        </Button>
      </Pagination>
    </Stack>
  );
}

export function OverlayAndInspectorExample() {
  return (
    <Stack gap={3}>
      <Toolbar>
        <Button aria-describedby="deploy-tip">Inspect artifact</Button>
        <Tooltip id="deploy-tip" open placement="top">
          Opens top-layer modal inspector
        </Tooltip>
      </Toolbar>

      <Disclosure>
        <Summary>View compiler provenance</Summary>
        <Paragraph muted>
          Statically extracted to modular SCSS and zero-runtime ESM.
        </Paragraph>
      </Disclosure>

      <Popover id="example-popover" open={false}>
        <Paragraph>Lightweight top-layer popover details.</Paragraph>
      </Popover>

      <Dialog open={false} aria-label="Confirm promotion">
        <Heading level={3}>Promote canary build</Heading>
        <Paragraph>Verify contract digest before promoting to production.</Paragraph>
      </Dialog>

      <Inspector open={false} drawer="right" aria-label="Artifact inspector">
        <Heading level={3}>Artifact details</Heading>
      </Inspector>
    </Stack>
  );
}

export function EditorialTypographyExample() {
  return (
    <Container>
      <Row>
        <Col xs={12} md={8}>
          <Stack gap={4}>
            <Toolbar>
              <Avatar aria-label="Vespoli UI Editorial" tone="accent">
                VU
              </Avatar>
              <Badge tone="neutral">Architectural Essay</Badge>
            </Toolbar>
            <Heading level={3} size="xl">
              Beautiful interfaces. Boring implementation.
            </Heading>
            <Paragraph lead measure="reading">
              When every component maps honestly to a single native browser element, both human
              engineers and autonomous agents reason directly from platform fundamentals.
            </Paragraph>
            <Quote>
              Composition scales linearly; prop-driven configuration hierarchies compound
              exponentially.
            </Quote>
            <CodeBlock>{`<Button variant="primary">Compile to native CSS</Button>`}</CodeBlock>
          </Stack>
        </Col>
      </Row>
    </Container>
  );
}

export function AsyncLifecycleStatusExample() {
  return (
    <Stack gap={3}>
      <Alert severity="info">
        Contract digest verified offline against OpenAPI 3.1.0 schema.
      </Alert>
      <Field>
        <Label htmlFor="sync-progress">Artifact bundle compression</Label>
        <Progress id="sync-progress" value={84} max={100} />
      </Field>
      <PendingSurface>
        <Card>
          <Heading level={3}>Synchronized edge manifest</Heading>
          <Skeleton shape="line" />
        </Card>
      </PendingSurface>
      <ErrorPanel>
        <Heading level={3} size="sm">
          Upstream validation mismatch
        </Heading>
        <Paragraph muted>
          Response payload was quarantined before entering the client query cache.
        </Paragraph>
      </ErrorPanel>
      <Empty>
        <Paragraph muted>No quarantined drift events in the past 24 hours.</Paragraph>
      </Empty>
    </Stack>
  );
}

export function OperationsDashboardExample() {
  const deployments = [
    ["API", "Healthy"], ["Jobs", "Healthy"], ["Search", "Unavailable"],
    ["Auth", "Healthy"], ["Analytics", "Pending"], ["Cache", "Healthy"]
  ];
  return (
    <Container>
      <Row>
        <Col xs={12} md={4}>
          <Stack gap={2}>
            <Heading level={3}>Fleet status</Heading>
            <Paragraph>Four healthy services across six deployments.</Paragraph>
            <Alert severity="info">Search telemetry is unavailable.</Alert>
          </Stack>
        </Col>
        <Col xs={12} md={8}>
          <Stack gap={3}>
            <Field hidden data-dashboard-controls>
              <Label htmlFor="dashboard-filter">Filter deployments</Label>
              <Input id="dashboard-filter" type="search" />
            </Field>
            <Table aria-label="Deployments" id="dashboard-table">
              <TableHead>
                <TableRow><HeaderCell scope="col">Service</HeaderCell><HeaderCell scope="col">Status</HeaderCell></TableRow>
              </TableHead>
              <TableBody>
                {deployments.map(([service, status]) => (
                  <TableRow key={service}><HeaderCell scope="row">{service}</HeaderCell><TableCell>{status}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
            <Paragraph id="dashboard-status" role="status" />
            <Pagination aria-label="Deployment pages" hidden data-dashboard-controls>
              <Button id="dashboard-back" type="button">Previous</Button>
              <Button id="dashboard-next" type="button">Next</Button>
            </Pagination>
          </Stack>
        </Col>
      </Row>
    </Container>
  );
}

export function TelemetryCanvasExample() {
  return (
    <Figure>
      <CanvasStage id="telemetry-canvas" width={768} height={144} role="img" aria-labelledby="telemetry-caption">
        Synthetic utilization rises and falls in a repeating cycle.
      </CanvasStage>
      <Caption id="telemetry-caption">Synthetic utilization across 100,000 samples.</Caption>
    </Figure>
  );
}

export function ReactiveStoreDemo() {
  // Pinia-style setup store: spreadable grouped state() + O(1) auto-sorted list():
  // const useMembers = defineStore("members", () => {
  //   const ui = state({ loading: false, filter: "" });
  //   const members = list([{ id: "m1", name: "Ada", zip: "10001" }], {
  //     sort: (a, b) => a.name.localeCompare(b.name)
  //   });
  //   const memberCount = derived(() => members.value.length);
  //   function saveMember(saved) { members.upsert(saved); } // O(1) in-place or O(log n) sorted insert
  //   return { ...ui, members, memberCount, saveMember };
  // });
  return (
    <Card>
      <Stack gap={3}>
        <Toolbar>
          <Badge tone="success">@susanbdev/state</Badge>
          <Badge tone="accent">O(1) Sorted list()</Badge>
          <Badge tone="neutral">Strict Store Actions</Badge>
        </Toolbar>
        <Heading level={3} size="md">Pinia setup store &amp; O(1) keyed list</Heading>
        <Paragraph>
          Calling members.upsert(saved) on 200 OK updates one item in-place in O(1) or inserts in exact sorted order while notifying only that row subscriber.
        </Paragraph>
        <Table aria-label="Reactive store slices">
          <TableHead>
            <TableRow>
              <HeaderCell scope="col">Consumer</HeaderCell>
              <HeaderCell scope="col">Value</HeaderCell>
              <HeaderCell scope="col">Commits</HeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <TableRow selected>
              <HeaderCell scope="row">members.byId("m2")</HeaderCell>
              <TableCell>Lin (98101)</TableCell>
              <TableCell align="right">1</TableCell>
            </TableRow>
            <TableRow>
              <HeaderCell scope="row">members.byId("m1")</HeaderCell>
              <TableCell>Ada (10001) -- untouched</TableCell>
              <TableCell align="right">0</TableCell>
            </TableRow>
            <TableRow>
              <HeaderCell scope="row">members.ids (order)</HeaderCell>
              <TableCell>["m1", "m2"] (unchanged)</TableCell>
              <TableCell align="right">0</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Toolbar>
          <Button type="button" variant="primary" compact>Upsert member m2</Button>
          <Button type="button" variant="secondary" compact>Reset store</Button>
        </Toolbar>
      </Stack>
    </Card>
  );
}

export function OptimisticUndoDemo() {
  return (
    <Card>
      <Stack gap={3}>
        <Toolbar>
          <Badge tone="warn">Store Mutations + Undo</Badge>
          <Badge tone="neutral">Undo depth: 3</Badge>
        </Toolbar>
        <Heading level={3} size="md">Transactional snapshot stack</Heading>
        <Alert severity="info">
          Store mutation functions and list.upsert() update UI immediately while copy-on-write $state snapshots remain deeply frozen for instant rollback on server rejection.
        </Alert>
        <List divided>
          <ListItem selected>v3 -- Updated canary.weight from 10% to 50%</ListItem>
          <ListItem>v2 -- Enabled coalesced stream caching on edge</ListItem>
          <ListItem>v1 -- Hydrated scoped SSR store snapshot</ListItem>
        </List>
        <Toolbar>
          <Button type="button" variant="primary" compact>Apply optimistic write</Button>
          <Button type="button" variant="quiet" compact>Undo snapshot</Button>
        </Toolbar>
      </Stack>
    </Card>
  );
}

export function RoutePrefetchDemo() {
  return (
    <Card>
      <Stack gap={3}>
        <Toolbar>
          <Badge tone="success">@susanbdev/router</Badge>
          <Badge tone="accent">FS Trie + Single-Flight Cache</Badge>
        </Toolbar>
        <Heading level={3} size="md">File-system route prefetch queue</Heading>
        <Paragraph>
          Hovering or focusing a native &lt;a href&gt; warms route data and remote asset hints with zero duplicate in-flight fetches.
        </Paragraph>
        <Table aria-label="Prefetched FS routes">
          <TableHead>
            <TableRow>
              <HeaderCell scope="col">File Convention</HeaderCell>
              <HeaderCell scope="col">URL</HeaderCell>
              <HeaderCell scope="col">Cache</HeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <TableRow selected>
              <HeaderCell scope="row">app/deployments/[id]/page.tsx</HeaderCell>
              <TableCell>/deployments/rel-409</TableCell>
              <TableCell>HIT (1 req)</TableCell>
            </TableRow>
            <TableRow>
              <HeaderCell scope="row">app/(ops)/audit/page.tsx</HeaderCell>
              <TableCell>/audit</TableCell>
              <TableCell>WARM (intent)</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Toolbar>
          <Button type="button" variant="primary" compact>Prefetch /deployments/rel-409</Button>
          <Button type="button" variant="secondary" compact>Invalidate cache</Button>
        </Toolbar>
      </Stack>
    </Card>
  );
}

export function TransitionHooksDemo() {
  return (
    <Card>
      <Stack gap={3}>
        <Toolbar>
          <Badge tone="success">onRouteTransitionStart</Badge>
          <Badge tone="accent">onPreAnimationTransitionStart</Badge>
          <Badge tone="warn">onTransitionAnimationStart</Badge>
        </Toolbar>
        <Heading level={3} size="md">Deterministic view transition pipeline</Heading>
        <Paragraph>
          One createRouter() coordinates pre-animation asset decoding, synchronous View Transition DOM commits, and reduced-motion bypass without spinner flashes.
        </Paragraph>
        <List ordered divided>
          <ListItem selected>onRouteTransitionStart -- validate guard &amp; warm loader</ListItem>
          <ListItem>onPreAnimationTransitionStart -- decode hero images &amp; fonts</ListItem>
          <ListItem>onPreAnimationTransitionEnd -- settle before View Transition</ListItem>
          <ListItem>onTransitionAnimationStart -- compositor ready frame</ListItem>
          <ListItem>onTransitionAnimationEnd -- clear transient transition attrs</ListItem>
          <ListItem>onRouteTransitionEnd -- restore focus &amp; record metric</ListItem>
        </List>
        <Toolbar>
          <Button type="button" variant="primary" compact>Trigger route transition</Button>
          <Button type="button" variant="quiet" compact>Simulate reduced motion</Button>
        </Toolbar>
      </Stack>
    </Card>
  );
}

export function ScssInspectorDemo() {
  // Editable build-time template inspected by the 1.3s debounced playground:
  // styled.button`padding: 8px 14px; border-radius: var(--vui-radius-md);`
  return (
    <Card>
      <Stack gap={3}>
        <Toolbar>
          <Badge tone="success">@susanbdev/compiler</Badge>
          <Badge tone="accent">0 ms runtime CSS</Badge>
          <Badge tone="neutral">vui-compile (Rust)</Badge>
        </Toolbar>
        <Heading level={3} size="md">Build-time CSS-in-JS to SCSS decomposition</Heading>
        <Paragraph>
          Colocated styled templates erase completely at build time into modular !default SCSS partials and @layer rules.
        </Paragraph>
        <CodeBlock>
          <code>{`$vui-button-radius: var(--vui-radius-md) !default;\n@layer vui.components {\n  .vui-button { border-radius: $vui-button-radius; }\n  .vui-button--variant-primary { background: var(--vui-color-primary); }\n}`}</code>
        </CodeBlock>
        <Alert severity="info">
          Static audit passed: 0 runtime style bytes, 0 inline styles, 0 SVG nodes.
        </Alert>
        <Toolbar>
          <Button type="button" variant="primary" compact>Run static extraction check</Button>
        </Toolbar>
      </Stack>
    </Card>
  );
}

export function StreamCoalesceDemo() {
  return (
    <Card>
      <Stack gap={3}>
        <Toolbar>
          <Badge tone="success">1 HTTP Cache Hit</Badge>
          <Badge tone="accent">Coalesced Super-Bundle</Badge>
        </Toolbar>
        <Heading level={3} size="md">Streamed chunk coalescing waterfall</Heading>
        <Paragraph>
          Instead of chaining 10 separate CSS and JS chunk fetches on navigation, @susanbdev/compiler models coalescing streamed route chunks into one cacheable payload.
        </Paragraph>
        <Table aria-label="Coalesced bundle comparison">
          <TableHead>
            <TableRow>
              <HeaderCell scope="col">Pipeline</HeaderCell>
              <HeaderCell scope="col">Requests</HeaderCell>
              <HeaderCell scope="col">Hydration</HeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <TableRow selected>
              <HeaderCell scope="row">Vespoli Coalesced Stream</HeaderCell>
              <TableCell>1 super-bundle</TableCell>
              <TableCell>Instant cache hit</TableCell>
            </TableRow>
            <TableRow>
              <HeaderCell scope="row">Split ESM + Runtime CSS-in-JS</HeaderCell>
              <TableCell>11 sequential chunks</TableCell>
              <TableCell>Waterfall + inject</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Progress value={100} max={100} tone="success" aria-label="Coalesced super-bundle cache readiness" />
        <Toolbar>
          <Button type="button" variant="primary" compact>Simulate warm cache hit</Button>
        </Toolbar>
      </Stack>
    </Card>
  );
}

export interface ExampleDescriptor {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly render: () => React.ReactElement;
}

export const EXAMPLE_REGISTRY: readonly ExampleDescriptor[] = [
  {
    id: "account-settings-form",
    title: "Accessible Account Settings Form",
    category: "forms",
    render: () => <AccountSettingsFormExample />
  },
  {
    id: "selection-and-filtering",
    title: "Combobox, MultiSelect, and Faceted Chips",
    category: "selection",
    render: () => <SelectionAndFilteringExample />
  },
  {
    id: "dense-virtual-table",
    title: "5,000-Row Virtualized Table",
    category: "data",
    render: () => <DenseVirtualTableExample />
  },
  {
    id: "overlay-and-inspector",
    title: "Top-Layer Dialog, Inspector, Popover, and Disclosure",
    category: "overlays",
    render: () => <OverlayAndInspectorExample />
  },
  {
    id: "editorial-typography",
    title: "12-Column Editorial Reading Layout",
    category: "typography",
    render: () => <EditorialTypographyExample />
  },
  {
    id: "async-lifecycle-status",
    title: "Spatial Pending Continuum and Recovery Surfaces",
    category: "feedback",
    render: () => <AsyncLifecycleStatusExample />
  },
  {
    id: "operations-dashboard",
    title: "Operational Dashboard with Filtering and Pagination",
    category: "data",
    render: () => <OperationsDashboardExample />
  },
  {
    id: "telemetry-canvas",
    title: "OffscreenCanvas Telemetry",
    category: "data",
    render: () => <TelemetryCanvasExample />
  },
  {
    id: "state-reactive-store",
    title: "Pinia-Style Reactive Store with Fine-Grained Selectors",
    category: "state",
    render: () => <ReactiveStoreDemo />
  },
  {
    id: "state-optimistic-undo",
    title: "Optimistic Async Mutations and Undo Stack",
    category: "state",
    render: () => <OptimisticUndoDemo />
  },
  {
    id: "router-fs-prefetch",
    title: "FS Route Preloading and Asset Fetch Cache",
    category: "router",
    render: () => <RoutePrefetchDemo />
  },
  {
    id: "router-transition-hooks",
    title: "Animated Route Transitions with Lifecycle Hooks",
    category: "router",
    render: () => <TransitionHooksDemo />
  },
  {
    id: "compiler-scss-inspector",
    title: "Zero-Runtime CSS-in-JS to SCSS Decomposition Inspector",
    category: "compiler",
    render: () => <ScssInspectorDemo />
  },
  {
    id: "compiler-stream-coalescing",
    title: "Streamed Chunk Coalescing and Single-Cache-Hit Waterfall",
    category: "compiler",
    render: () => <StreamCoalesceDemo />
  }
] as const;

