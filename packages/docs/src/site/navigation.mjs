// Contextual navigation trees, 7-category UI taxonomy, and TOC helpers (pure 7-bit ASCII).

export const UI_CATEGORIES = [
  { id: "actions", label: "Actions" },
  { id: "forms", label: "Forms" },
  { id: "data-display", label: "Data Display" },
  { id: "overlays", label: "Overlays" },
  { id: "navigation", label: "Navigation" },
  { id: "feedback", label: "Feedback" },
  { id: "layout", label: "Layout" }
];

const COMPONENT_CATEGORY_MAP = new Map([
  // Actions (10)
  ["Button", "actions"],
  ["ButtonGroup", "actions"],
  ["Chip", "actions"],
  ["ChipBar", "actions"],
  ["DigestChip", "actions"],
  ["IconButton", "actions"],
  ["Menu", "actions"],
  ["MenuItem", "actions"],
  ["Segment", "actions"],
  ["Segments", "actions"],

  // Forms (27)
  ["Autocomplete", "forms"],
  ["Checkbox", "forms"],
  ["Combobox", "forms"],
  ["ErrorSummary", "forms"],
  ["FacetBar", "forms"],
  ["FacetGroup", "forms"],
  ["FacetItem", "forms"],
  ["FacetList", "forms"],
  ["Field", "forms"],
  ["FieldError", "forms"],
  ["FieldHint", "forms"],
  ["Fieldset", "forms"],
  ["FileInput", "forms"],
  ["Form", "forms"],
  ["Input", "forms"],
  ["Label", "forms"],
  ["Legend", "forms"],
  ["Listbox", "forms"],
  ["MultiSelect", "forms"],
  ["Option", "forms"],
  ["Radio", "forms"],
  ["Range", "forms"],
  ["RangeField", "forms"],
  ["Select", "forms"],
  ["Switch", "forms"],
  ["Textarea", "forms"],
  ["Typeahead", "forms"],

  // Data Display (32)
  ["Avatar", "data-display"],
  ["CanvasStage", "data-display"],
  ["Caption", "data-display"],
  ["Code", "data-display"],
  ["CodeBlock", "data-display"],
  ["DagLane", "data-display"],
  ["DagRail", "data-display"],
  ["Disclosure", "data-display"],
  ["Empty", "data-display"],
  ["Figure", "data-display"],
  ["HeaderCell", "data-display"],
  ["HeatmapCanvas", "data-display"],
  ["Image", "data-display"],
  ["JsonTree", "data-display"],
  ["List", "data-display"],
  ["ListItem", "data-display"],
  ["Paragraph", "data-display"],
  ["Properties", "data-display"],
  ["PropertyItem", "data-display"],
  ["Quote", "data-display"],
  ["RangeBar", "data-display"],
  ["Summary", "data-display"],
  ["Table", "data-display"],
  ["TableBody", "data-display"],
  ["TableCell", "data-display"],
  ["TableHead", "data-display"],
  ["TableRow", "data-display"],
  ["Text", "data-display"],
  ["TreeRow", "data-display"],
  ["TreeTable", "data-display"],
  ["VirtualSpacer", "data-display"],
  ["VirtualTable", "data-display"],

  // Overlays (4)
  ["Dialog", "overlays"],
  ["Inspector", "overlays"],
  ["Popover", "overlays"],
  ["Tooltip", "overlays"],

  // Navigation (7)
  ["Breadcrumbs", "navigation"],
  ["Crumb", "navigation"],
  ["Link", "navigation"],
  ["Pagination", "navigation"],
  ["Tab", "navigation"],
  ["TabPanel", "navigation"],
  ["Tabs", "navigation"],

  // Feedback (12)
  ["Alert", "feedback"],
  ["AlertBanner", "feedback"],
  ["Badge", "feedback"],
  ["ErrorPanel", "feedback"],
  ["Icon", "feedback"],
  ["MetricItem", "feedback"],
  ["Metrics", "feedback"],
  ["Notice", "feedback"],
  ["PendingSurface", "feedback"],
  ["Progress", "feedback"],
  ["ProofBadge", "feedback"],
  ["Skeleton", "feedback"],

  // Layout (12)
  ["Card", "layout"],
  ["Col", "layout"],
  ["Container", "layout"],
  ["Divider", "layout"],
  ["Grid", "layout"],
  ["Heading", "layout"],
  ["Row", "layout"],
  ["Shell", "layout"],
  ["Spacer", "layout"],
  ["SplitView", "layout"],
  ["Stack", "layout"],
  ["Toolbar", "layout"]
]);

const COMPONENT_SUMMARIES = new Map([
  ["Alert", "Inline semantic status region for info, success, warn, and danger states."],
  ["AlertBanner", "Full-width operational banner for high-priority status updates."],
  ["Autocomplete", "Stateless container pairing a text query field with filtered option suggestions."],
  ["Avatar", "Compact identity badge rendering initials or monogram with semantic tone."],
  ["Badge", "Concise pill indicator for status, counts, or taxonomy tags."],
  ["Breadcrumbs", "Landmark navigation trail showing hierarchical route ancestry."],
  ["Button", "Native button primitive with primary, secondary, quiet, danger, and loading variants."],
  ["ButtonGroup", "Horizontal action cluster with optional flush attached border geometry."],
  ["CanvasStage", "OffscreenCanvas host for worker-driven high-frequency telemetry plots."],
  ["Caption", "Semantic figcaption describing charts, media, or code figures."],
  ["Card", "Bordered section surface grouping related controls or telemetry."],
  ["Checkbox", "Native checkbox input with pure CSS focus ring and invalid state."],
  ["Chip", "Interactive filter token button supporting inclusion and exclusion operators."],
  ["ChipBar", "Wrapping horizontal container for active filter and facet chips."],
  ["Code", "Inline monospace span for identifiers, routes, and shell flags."],
  ["CodeBlock", "Preformatted monospace code container with optional line wrapping."],
  ["Col", "12-column responsive CSS Grid track spanning xs through xxl breakpoints."],
  ["Combobox", "ARIA 1.2 combobox input wired to an external Listbox and active option."],
  ["Container", "Centered page width container with fluid and breakpoint max-width modes."],
  ["Crumb", "Individual breadcrumb link or current-page span with sanitized href handling."],
  ["DagLane", "Graph lane cell encoding parent-child branch topology with CSS geometry."],
  ["DagRail", "Monospace commit and execution DAG container pairing rails with metadata."],
  ["Dialog", "Native top-layer modal dialog synchronized with showModal() and close()."],
  ["DigestChip", "Monospace cryptographic digest button for SHA-256 and commit hashes."],
  ["Disclosure", "Native details expander revealing progressive content with zero JS."],
  ["Divider", "Horizontal or vertical hairline separator between layout regions."],
  ["Empty", "Zero-data placeholder surface guiding the next operator action."],
  ["ErrorPanel", "Structured recovery section highlighting actionable failure details."],
  ["ErrorSummary", "Form-top validation summary linking directly to invalid field IDs."],
  ["FacetBar", "Sidebar filter landmark organizing multi-dimensional facet groups."],
  ["FacetGroup", "Fieldset grouping checkboxes or facet rows under one dimension."],
  ["FacetItem", "Selectable facet row supporting included and excluded filter states."],
  ["FacetList", "Delegated unordered list for high-cardinality facet filtering."],
  ["Field", "Vertical form field stack aligning label, control, hint, and error."],
  ["FieldError", "Accessible validation message bound via aria-describedby."],
  ["FieldHint", "Muted instructional copy clarifying field format or policy."],
  ["Fieldset", "Semantic form grouping container with subtle structural boundary."],
  ["FileInput", "Native file chooser input styled with consistent control geometry."],
  ["Figure", "Self-contained figure wrapper for media, canvas plots, and captions."],
  ["Form", "Semantic form surface supporting comfortable or compact control density."],
  ["Grid", "Auto-responsive CSS Grid surface for evenly proportioned card collections."],
  ["HeaderCell", "Table header cell with alignment, width, and scope semantics."],
  ["Heading", "Semantic h1-h6 heading primitive decoupling outline level from visual size."],
  ["HeatmapCanvas", "OffscreenCanvas renderer tailored for dense matrix heatmaps."],
  ["Icon", "Zero-SVG monochrome glyph rendered from the <2 KB WOFF2 subset font."],
  ["IconButton", "Compact square icon button enforcing an accessible aria-label."],
  ["Image", "Responsive native img element with aspect-ratio, fit, and radius modifiers."],
  ["Input", "Native text, email, search, or number input with compact and mono variants."],
  ["Inspector", "Top-layer slide-over drawer dialog for inspecting records and payloads."],
  ["JsonTree", "Cycle-safe semantic tree list for inspecting nested JSON structures."],
  ["Label", "Native form label bound to its target control via htmlFor."],
  ["Legend", "Accessible fieldset title rendered with crisp typographic hierarchy."],
  ["Link", "Sanitized anchor primitive blocking unsafe URI schemes at render time."],
  ["List", "Ordered or unordered list with optional dividers and marker controls."],
  ["ListItem", "Semantic list item supporting interactive hover and selected states."],
  ["Listbox", "ARIA listbox ul element with single or multiselectable floating modes."],
  ["Menu", "Role-menu action container for contextual command lists."],
  ["MenuItem", "Button command inside Menu supporting active and destructive styling."],
  ["MetricItem", "Single KPI article tile with tabular figures and trend tone."],
  ["Metrics", "Responsive grid section displaying grouped operational KPI tiles."],
  ["MultiSelect", "Composite field frame hosting selected tags alongside an input trigger."],
  ["Notice", "Compact callout region for policy notes and advisory guidance."],
  ["Option", "Semantic listbox option reflecting selected, highlighted, and disabled states."],
  ["Pagination", "Navigation bar pairing previous/next controls with tabular range summary."],
  ["Paragraph", "Body prose primitive with lead, muted, and optimal measure modifiers."],
  ["PendingSurface", "Spatial loading continuum maintaining layout geometry without spinners."],
  ["Popover", "Native Popover API floating surface with auto or manual light-dismiss."],
  ["Progress", "Native HTML progress indicator with semantic tone accents."],
  ["ProofBadge", "Verification pill displaying cryptographic proof and attestation status."],
  ["Properties", "Definition list presenting key-value metadata pairs cleanly."],
  ["PropertyItem", "Single term-value row inside Properties with optional monospace value."],
  ["Quote", "Editorial blockquote surface with accented left border rule."],
  ["Radio", "Native radio button control with accessible focus ring and invalid state."],
  ["Range", "Native range slider input with crisp track and thumb styling."],
  ["RangeBar", "Canvas sparkline range bar for compact distribution telemetry."],
  ["RangeField", "Labeled range field pairing slider input with aligned readout geometry."],
  ["Row", "12-column CSS Grid row coordinating gutters and vertical alignment."],
  ["Segment", "Single choice button inside a segmented toggle bar."],
  ["Segments", "Compact horizontal container for mutually exclusive view or mode switches."],
  ["Select", "Native select dropdown with zero JS overhead and compact/invalid variants."],
  ["Shell", "Full-viewport application grid framing sticky header and main content."],
  ["Skeleton", "Zero-spinner loading shimmer morph for text, rect, and circle blocks."],
  ["Spacer", "Flexible empty spacer element for distributing toolbar or stack gaps."],
  ["SplitView", "Two-pane responsive CSS Grid supporting 50-50, 60-40, and 70-30 ratios."],
  ["Stack", "1D flex stack coordinating vertical or horizontal rhythm inside grid tracks."],
  ["Summary", "Interactive native summary trigger paired with Disclosure."],
  ["Switch", "Accessible toggle switch built on native checkbox semantics."],
  ["Tab", "Roving-focus tab button reflecting active selection state."],
  ["TabPanel", "Semantic tabpanel section paired with Tabs and Tab."],
  ["Table", "Semantic data table with crisp borders, tabular figures, and loading state."],
  ["TableBody", "Semantic tbody grouping data rows with delegated interaction support."],
  ["TableCell", "Semantic td cell supporting start, center, and end numeric alignment."],
  ["TableHead", "Semantic thead section anchoring column header labels."],
  ["TableRow", "Semantic tr row supporting keyed selection and hover states."],
  ["Tabs", "Horizontal tablist container supporting keyboard roving focus."],
  ["Text", "Inline typography span controlling size, tone, weight, and monospace."],
  ["Textarea", "Native multiline text control with resize, mono, and invalid modifiers."],
  ["Toolbar", "1D action strip aligning controls horizontally with wrapping rhythm."],
  ["Tooltip", "Supplemental role-tooltip span linked via aria-describedby."],
  ["TreeRow", "Hierarchical table row encoding indentation depth and expanded state."],
  ["TreeTable", "Semantic table specialized for collapsible tree-grid hierarchies."],
  ["Typeahead", "Search input with inline completion affordance for fast command entry."],
  ["VirtualSpacer", "Power-of-two virtual scroll spacer requiring zero inline height styles."],
  ["VirtualTable", "High-throughput semantic table paired with VirtualSpacer windowing."]
]);

export function classifyComponent(name) {
  return COMPONENT_CATEGORY_MAP.get(name) ?? "layout";
}

export function describeComponent(name, element) {
  return COMPONENT_SUMMARIES.get(name) ?? `Stateless <${element}> primitive compiled with zero runtime CSS.`;
}

export function formatFootprint(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${Math.round(bytes)} B`;
}

export function slugifyHeading(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "section";
}

export const STATE_NAV = [
  { title: "Reactive State", items: [
    { href: "state/", label: "Overview & Architecture" },
    { href: "state/store-definition/", label: "Store Definition" },
    { href: "state/getters-actions/", label: "Reactive Getters & Actions" },
    { href: "state/selectors/", label: "Selector Granularity & Records" },
    { href: "state/ssr-hydration/", label: "DevTools & SSR Hydration" },
    { href: "state/migration/", label: "Pinia & Zustand Migration" }
  ] }
];

export const ROUTER_NAV = [
  { title: "FS Router", items: [
    { href: "router/", label: "Overview & Architecture" },
    { href: "router/fs-routing/", label: "FS Routing Conventions" },
    { href: "router/asset-cache/", label: "Asset Fetch Caching & Prefetch" },
    { href: "router/navigation-hooks/", label: "Navigation Hooks (Start/End)" },
    { href: "router/transitions/", label: "Transition & Animation Hooks" }
  ] }
];

export const COMPILER_NAV = [
  { title: "Zero-Runtime Compiler", items: [
    { href: "compiler/", label: "Overview & Architecture" },
    { href: "compiler/scss-decomposition/", label: "CSS-in-JS to SCSS Decomposition" },
    { href: "compiler/zero-runtime-css/", label: "Zero-Runtime CSS Pipeline" },
    { href: "compiler/ssr-ssg/", label: "SSG & SSR Output" },
    { href: "compiler/coalesced-bundling/", label: "Coalesced Stream-to-Cache Bundling" }
  ] }
];

function buildOverviewSidebar(componentCount) {
  return [
    { title: "Vespoli Stack", items: [
      { href: "./", label: "Ecosystem Overview" },
      { href: "foundations/", label: "Foundations & Tokens" },
      { href: "architecture/", label: "Seven Architectural Laws" }
    ] },
    { title: "Submodules", items: [
      { href: "ui/", label: `@susanbdev/ui (${componentCount} Primitives)` },
      { href: "state/", label: "@susanbdev/state (Reactive Stores)" },
      { href: "router/", label: "@susanbdev/router (FS & Hooks)" },
      { href: "compiler/", label: "@susanbdev/compiler (Zero-Runtime)" }
    ] },
    { title: "Hands-On", items: [
      { href: "cookbook/", label: "Full-Stack Cookbook" },
      { href: "benchmarks/", label: "Benchmarks & Race Arena" }
    ] }
  ];
}

export const COOKBOOK_GROUPS = [
  {
    id: "ui",
    title: "ui Recipes",
    summary: "Stateless @susanbdev/ui primitives with strict CSP and native semantics.",
    ids: [
      "account-settings-form",
      "overlay-and-inspector",
      "dense-virtual-table",
      "editorial-typography",
      "selection-and-filtering",
      "async-lifecycle-status",
      "telemetry-canvas"
    ]
  },
  {
    id: "state",
    title: "state Recipes",
    summary: "Pinia-style fine-grained stores, optimistic async mutations, and undo history.",
    ids: ["state-reactive-store", "state-optimistic-undo"]
  },
  {
    id: "router",
    title: "router Recipes",
    summary: "FS route preloading, asset fetch cache, and deterministic transition/animation hooks.",
    ids: ["router-fs-prefetch", "router-transition-hooks"]
  },
  {
    id: "compiler",
    title: "compiler Recipes",
    summary: "Build-time CSS-in-JS to SCSS decomposition and coalesced single-cache-hit streaming.",
    ids: ["compiler-scss-inspector", "compiler-stream-coalescing"]
  },
  {
    id: "fullstack",
    title: "Operational Showcase",
    summary: "Filterable, paginated operations table paired with live @susanbdev/state and router playground controls.",
    ids: ["operations-dashboard"]
  }
];

export function buildUiSidebar(componentNames) {
  const buckets = new Map(UI_CATEGORIES.map((cat) => [cat.id, []]));
  for (const name of componentNames) {
    const id = classifyComponent(name);
    buckets.get(id).push(name);
  }
  const groups = [
    {
      title: "UI Directory",
      items: [
        { href: "ui/", label: `All ${componentNames.length} Components` },
        { href: "foundations/", label: "Tokens & 12-Column Grid" }
      ]
    }
  ];
  for (const cat of UI_CATEGORIES) {
    const items = (buckets.get(cat.id) ?? []).sort().map((name) => ({
      href: `reference/${name}.html`,
      label: name
    }));
    groups.push({ title: `${cat.label} (${items.length})`, items });
  }
  return groups;
}

export function buildCookbookSidebar(examples) {
  const byId = new Map(examples.map((ex) => [ex.id, ex]));
  const groups = [
    { title: "Cookbook", items: [{ href: "cookbook/", label: "All Recipes" }] }
  ];
  for (const group of COOKBOOK_GROUPS) {
    const items = group.ids
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((ex) => ({ href: `cookbook/${ex.id}/`, label: ex.title }));
    if (items.length > 0) groups.push({ title: group.title, items });
  }
  return groups;
}

export function buildSidebarGroups(section, { componentNames = [], examples = [] } = {}) {
  if (section === "ui/" || section === "components/") return buildUiSidebar(componentNames);
  if (section === "state/") return STATE_NAV;
  if (section === "router/") return ROUTER_NAV;
  if (section === "compiler/") return COMPILER_NAV;
  if (section === "cookbook/") return buildCookbookSidebar(examples);
  return buildOverviewSidebar(componentNames.length || 104);
}
