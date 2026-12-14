// Full-Stack Ecosystem Cookbook index and split-pane debounced live editor page renderers.
import { createElement as h } from "react";
import {
  Badge, Button, Checkbox, Heading, Input, Paragraph, Stack, Switch, Toolbar
} from "../../../ui/dist/esm/index.js";
import { renderLocalLink as link } from "./page.mjs";
import { COOKBOOK_GROUPS, slugifyHeading } from "./navigation.mjs";
import { highlightCode } from "./highlight.mjs";

const ROUTER_HOOK_NAMES = [
  "onRouteTransitionStart",
  "onPreAnimationTransitionStart",
  "onPreAnimationTransitionEnd",
  "onTransitionAnimationStart",
  "onTransitionAnimationEnd",
  "onRouteTransitionEnd"
];

function buildInitialLineNumbers(source) {
  const count = String(source ?? "").split("\n").length;
  const lines = [];
  for (let i = 1; i <= count; i += 1) lines.push(String(i));
  return lines.join("\n") + "\n";
}

export function buildCookbookIndex(examples) {
  const byId = new Map(examples.map((ex) => [ex.id, ex]));
  const toc = COOKBOOK_GROUPS.map((group) => ({
    id: slugifyHeading(group.title),
    label: group.title,
    level: 2
  }));

  const children = COOKBOOK_GROUPS.flatMap((group) => {
    const items = group.ids.map((id) => byId.get(id)).filter(Boolean);
    return [
      h(Heading, { key: `h-${group.id}`, level: 2, id: slugifyHeading(group.title) }, group.title),
      h(Paragraph, { key: `p-${group.id}`, muted: true }, group.summary),
      h("div", { key: `g-${group.id}`, className: "docs-pillar-grid" },
        ...items.map((ex) =>
          h("article", { key: ex.id, className: "docs-pillar-card" },
            h("span", { className: "docs-pillar-pkg" }, `${group.id} / ${ex.category}`),
            h("h3", { className: "docs-pillar-title" }, ex.title),
            h("p", { className: "docs-pillar-desc" }, "Interactive split-pane TSX/SCSS editor with 1.3s debounce, bidirectional prop controls, and live state/router telemetry."),
            link(`${ex.id}/`, "Open live recipe", { "aria-label": `Open live recipe: ${ex.title}` }))))
    ];
  });

  return {
    title: "Full-Stack Ecosystem Cookbook",
    eyebrow: "Interactive Recipes -- ui + state + router + compiler",
    lead: "Every recipe opens in a live split-pane TSX/SCSS editor with 1.3s debounced recompilation, bidirectional state and prop controls, and real-time @susanbdev/state and @susanbdev/router event readouts.",
    toc,
    children
  };
}

export function buildCookbookRecipePage(example) {
  const group = COOKBOOK_GROUPS.find((g) => g.ids.includes(example.id)) ?? COOKBOOK_GROUPS[0];
  // Omit the 200px right TOC rail on split-pane recipe pages so the code editor
  // and live preview get full workspace width without horizontal compression.
  const toc = [];
  const initialLineNumbers = buildInitialLineNumbers(example.source);

  const children = [
    h("div", { className: "docs-ref-meta" },
      h(Badge, { tone: "accent" }, group.title),
      h("span", { className: "docs-size-pill" }, "1.3s debounced preview"),
      h("span", { className: "docs-size-pill" }, "Strict CSP -- zero eval")
    ),

    // Side-by-side Split Pane: Left Editable TSX/SCSS Editor | Right Live Rendered Output
    h(Heading, { level: 2, id: "split-pane-editor" }, "Split-pane live editor"),
    h("div", { className: "docs-split-editor" },
      h("section", { className: "docs-pane docs-pane--editor", "aria-label": "Editable TSX and SCSS code editor" },
        h("div", { className: "docs-pane-head" },
          h("span", { className: "docs-pane-title" }, `${example.id}.tsx`),
          h("div", { className: "docs-action-group" },
            h("output", {
              id: "editor-sync-status",
              className: "docs-sync-pill",
              "data-state": "live",
              "aria-live": "polite"
            }, "Live"),
            h("button", {
              type: "button",
              id: "editor-reset-btn",
              className: "docs-action-btn"
            }, "Reset")
          )
        ),
        h("div", { className: "docs-editor-shell" },
          h("div", { className: "docs-editor-surface" },
            h("div", {
              id: "cookbook-editor-gutter",
              className: "docs-editor-gutter",
              "aria-hidden": "true"
            }, initialLineNumbers),
            h("div", { className: "docs-editor-code-wrap" },
              h("pre", {
                id: "cookbook-editor-highlight",
                className: "docs-editor-highlight",
                "aria-hidden": "true"
              }, h("code", { id: "cookbook-editor-code" }, ...highlightCode(example.source, "tsx"), "\n")),
              h("label", { htmlFor: "cookbook-editor", className: "docs-sr-only" }, "Editable TSX and SCSS recipe source"),
              h("textarea", {
                id: "cookbook-editor",
                className: "docs-code-editor",
                wrap: "off",
                spellCheck: false,
                autoCapitalize: "off",
                autoComplete: "off",
                autoCorrect: "off",
                "aria-describedby": "cookbook-editor-hint",
                defaultValue: example.source,
                "data-initial-source": example.source
              })
            )
          ),
          h("div", {
            id: "cookbook-autocomplete",
            className: "docs-editor-ac",
            hidden: true
          },
            h("div", { className: "docs-editor-ac-head" },
              h("span", { className: "docs-editor-ac-title" }, "Autocomplete"),
              h("span", { className: "docs-editor-ac-hint" }, "Tab / Enter accept | Up/Down move | Esc close")
            ),
            h("ul", {
              id: "cookbook-autocomplete-list",
              className: "docs-editor-ac-list",
              role: "listbox",
              "aria-label": "Code autocomplete suggestions"
            })
          ),
          h("div", { className: "docs-editor-bar" },
            h("span", { id: "cookbook-editor-cursor", className: "docs-editor-bar-meta" }, "Ln 1, Col 1 | Spaces: 4 | TSX"),
            h("span", { id: "cookbook-editor-hint", className: "docs-editor-bar-hint", "aria-live": "polite" }, "Tab: 4 spaces / accept | Ctrl+Space: complete | Esc, Tab: exit")
          )
        )
      ),
      h("div", { className: "docs-pane" },
        h("div", { className: "docs-pane-head" },
          h("span", { className: "docs-pane-title" }, "Live Rendered Output"),
          h("button", {
            type: "button",
            id: "preview-surface-toggle",
            className: "docs-action-btn",
            "aria-pressed": "false"
          }, "Light surface")
        ),
        h("div", {
          id: "cookbook-preview",
          className: "docs-preview",
          tabIndex: 0,
          role: "region",
          "aria-label": "Live rendered output",
          "data-recipe-id": example.id,
          "data-theme": "dark"
        }, example.render())
      )
    ),

    // Bidirectional Live State & Prop Controls
    h(Heading, { level: 2, id: "live-controls" }, "Bidirectional state & prop controls"),
    h("section", {
      id: "cookbook-controls",
      className: "docs-knobs-bar docs-ref-stage-card",
      "aria-label": "Bidirectional state and prop controls"
    },
    h("div", { className: "docs-knobs-grid" },
      // Boolean Switches
      h("div", { className: "docs-knob-item" },
        h("span", { className: "docs-knob-title", "aria-hidden": "true" }, "compact (boolean)"),
        h("label", { htmlFor: "pg-compact", className: "docs-knob-switch" },
          h(Switch, { id: "pg-compact", "data-pg-control": "compact" }),
          h("span", null, "Compact density"))),
      h("div", { className: "docs-knob-item" },
        h("span", { className: "docs-knob-title", "aria-hidden": "true" }, "loading (boolean)"),
        h("label", { htmlFor: "pg-loading", className: "docs-knob-switch" },
          h(Switch, { id: "pg-loading", "data-pg-control": "loading" }),
          h("span", null, "Pending continuum"))),
      // oneOf Segmented Radios
      h("div", { className: "docs-knob-item" },
        h("fieldset", { className: "docs-knob-fieldset" },
          h("legend", { className: "docs-knob-title" }, "variant (oneOf)"),
          h("div", { className: "docs-knob-options" },
            ...["primary", "secondary", "quiet", "danger"].map((val) =>
              h("label", { key: val, htmlFor: `pg-variant-${val}`, className: "docs-knob-radio" },
                h("input", {
                  id: `pg-variant-${val}`,
                  type: "radio",
                  name: "pg-variant",
                  value: val,
                  defaultChecked: val === "primary",
                  "data-pg-control": "variant"
                }),
                h("span", null, val)))))),
      // many Checkbox group
      h("div", { className: "docs-knob-item" },
        h("fieldset", { className: "docs-knob-fieldset" },
          h("legend", { className: "docs-knob-title" }, "routerHooks (many)"),
          h("div", { className: "docs-knob-options" },
            ...ROUTER_HOOK_NAMES.map((hookName) =>
              h("label", { key: hookName, htmlFor: `pg-hook-${hookName}`, className: "docs-knob-radio" },
                h(Checkbox, {
                  id: `pg-hook-${hookName}`,
                  value: hookName,
                  defaultChecked: true,
                  "data-pg-control": "routerHooks"
                }),
                h("span", null, hookName.replace(/^on/, ""))))))),
      // string Input
      h("div", { className: "docs-knob-item" },
        h("label", { htmlFor: "pg-route-path", className: "docs-knob-title" }, "routePath (string)"),
        h(Input, {
          id: "pg-route-path",
          type: "text",
          compact: true,
          defaultValue: `/cookbook/${example.id}`,
          "data-pg-control": "routePath"
        })),
      // number Input
      h("div", { className: "docs-knob-item" },
        h("label", { htmlFor: "pg-scale", className: "docs-knob-title" }, "batchScale (number)"),
        h(Input, {
          id: "pg-scale",
          type: "number",
          compact: true,
          min: 1,
          max: 5000,
          defaultValue: "100",
          "data-pg-control": "batchScale"
        }))
    ),
    h(Toolbar, { gap: 2 },
      h(Button, { type: "button", variant: "primary", compact: true, id: "pg-mutate-state" }, "Mutate @susanbdev/state"),
      h(Button, { type: "button", variant: "secondary", compact: true, id: "pg-fire-router" }, "Run @susanbdev/router hooks"),
      h(Button, { type: "button", variant: "quiet", compact: true, id: "pg-clear-logs" }, "Clear logs")
    )),

    // Live State & Router Event Readout Panel
    h(Heading, { level: 2, id: "ecosystem-telemetry" }, "Live @susanbdev/state & @susanbdev/router readout"),
    h("p", { id: "pg-telemetry-status", className: "docs-sr-only", role: "status", "aria-live": "polite" }),
    h("div", { className: "docs-event-grid" },
      h("section", { className: "docs-event-box", "aria-label": "State store mutations" },
        h("span", { className: "docs-pane-title" }, "@susanbdev/state store mutations"),
        h("ul", { id: "state-event-log", className: "docs-event-list" },
          h("li", null, "init: defineStore(\"cookbook\") hydrated (0ms runtime CSS)"))),
      h("section", { className: "docs-event-box", "aria-label": "Router lifecycle hook events" },
        h("span", { className: "docs-pane-title" }, "@susanbdev/router & compiler lifecycle hooks"),
        h("ul", { id: "router-event-log", className: "docs-event-list" },
          h("li", null, `ready: route=/cookbook/${example.id} cache=1-hit`)))
    ),

    h(Paragraph, null,
      link("../examples.tsx", "Complete fixture source"),
      " / ",
      link("../", "All Cookbook recipes"))
  ];

  return {
    title: example.title,
    eyebrow: `Cookbook -- ${group.title}`,
    lead: "Edit the TSX/SCSS source on the left (1.3s debounce) or adjust the bidirectional controls below to inspect live UI output, @susanbdev/state mutations, and @susanbdev/router hook sequencing.",
    toc,
    children
  };
}
