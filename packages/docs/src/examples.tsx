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
  Image,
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
} from "vespoli-ui";

export function AccountSettingsFormExample(props: {
  readonly email?: string;
  readonly invalidEmail?: boolean;
  readonly onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const emailVal = props.email ?? "ada@vespoli.dev";
  const hasError = props.invalidEmail === true;

  return (
    <Form onSubmit={props.onSubmit} noValidate>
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
  const win = computeVirtualRange(720, 180, rowHeight, totalRows, 2);

  const visibleIndices: number[] = [];
  for (let i = win.startIndex; i < win.endIndex; i += 1) {
    visibleIndices.push(i);
  }

  return (
    <Stack gap={3}>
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
            <Heading level={1} size="xl">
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
            <Figure>
              <Image
                src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
                alt="1x1 raster placeholder demonstrating strict zero-vector policy"
                width={640}
                height={120}
              />
              <Caption>
                Figure 1: Deterministic CSS and WOFF2 asset pipeline with 0 B runtime CSS-in-JS.
              </Caption>
            </Figure>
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
          <Heading level={4}>Synchronized edge manifest</Heading>
          <Skeleton shape="line" />
        </Card>
      </PendingSurface>
      <ErrorPanel>
        <Heading level={4} size="sm">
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
  }
] as const;
