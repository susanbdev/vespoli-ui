import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Heading, Link, Shell, Stack } from "../../../ui/dist/esm/index.js";

const primarySections = [
  ["", "Overview"],
  ["ui/", "UI"],
  ["state/", "State"],
  ["router/", "Router"],
  ["compiler/", "Compiler"],
  ["cookbook/", "Cookbook"],
  ["benchmarks/", "Benchmarks"]
];

const SAFE_PREFIX = /^(?:\.\.\/)*$/;
const SAFE_SCRIPT = /^(?:\.\.\/)*[A-Za-z0-9_-][A-Za-z0-9_./-]*\.m?js$/;
const SAFE_ID = /^[A-Za-z][A-Za-z0-9_:-]*$/;
const SAFE_LINK_ATTRS = new Set(["key", "className", "id", "download", "aria-current", "aria-label", "title", "rel"]);

// Generated routes must remain portable under any site prefix. The public
// Link component intentionally accepts only absolute URLs and anchors.
export function renderLocalLink(href, label, attributes = {}) {
  if (typeof href !== "string" || !/^[A-Za-z0-9_.-][A-Za-z0-9_./#-]*$/.test(href) || href.includes("//")) {
    throw new Error(`Invalid local route: ${href}`);
  }
  const safeAttrs = {};
  for (const [k, v] of Object.entries(attributes)) {
    if (!SAFE_LINK_ATTRS.has(k)) {
      throw new Error(`Disallowed link attribute: ${k}`);
    }
    safeAttrs[k] = v;
  }
  const className = safeAttrs.className ? `vui-link ${safeAttrs.className}` : "vui-link";
  return h("a", { ...safeAttrs, className, href }, label);
}

function matchPrimarySection(activeSection, targetPath) {
  if (targetPath === "ui/" && (activeSection === "ui/" || activeSection === "components/")) return true;
  return activeSection === targetPath;
}

export function renderPage({
  title,
  eyebrow,
  lead,
  prefix,
  section,
  activeRoute = "",
  sidebar = [],
  toc = [],
  layout = "docs",
  scripts = [],
  allowFrames = false,
  allowWorkers = false,
  versionLabel = "v1.0.0",
  componentCount = 104,
  children
}) {
  if (typeof prefix !== "string" || !SAFE_PREFIX.test(prefix)) {
    throw new Error(`Invalid page prefix: ${prefix}`);
  }
  const allScripts = [`${prefix}shell.mjs`, ...scripts];
  for (const src of allScripts) {
    if (typeof src !== "string" || !SAFE_SCRIPT.test(src) || src.includes("//")) {
      throw new Error(`Invalid script source: ${src}`);
    }
  }
  for (const entry of toc) {
    if (typeof entry.id !== "string" || !SAFE_ID.test(entry.id)) {
      throw new Error(`Invalid TOC anchor id: ${entry.id}`);
    }
  }

  const cspDirectives = [
    "default-src 'none'",
    "script-src 'self'",
    ...(allowWorkers ? ["worker-src 'self'"] : []),
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self'",
    "connect-src 'self'",
    ...(allowFrames ? ["frame-src 'self'"] : []),
    "base-uri 'none'",
    "form-action 'none'"
  ];
  const csp = cspDirectives.join("; ");

  const hasSidebar = layout !== "wide" && sidebar.length > 0;
  const hasToc = layout !== "wide" && toc.length > 0;

  const header = h("header", { className: "docs-header" },
    h("div", { className: "docs-header-inner" },
      h("div", { className: "docs-brand-group" },
        h(Link, { href: "#main", className: "docs-skip" }, "Skip to content"),
        hasSidebar && h("button", {
          type: "button",
          id: "docs-drawer-toggle",
          className: "docs-drawer-btn",
          "aria-controls": "docs-sidebar",
          "aria-expanded": "false",
          "aria-label": "Menu navigation"
        }, "Menu"),
        renderLocalLink(`${prefix}./`, [
          h("span", { key: "mark", className: "docs-brand-mark", "aria-hidden": "true" }),
          h("strong", { key: "word", className: "docs-brand-name" }, "Vespoli")
        ], { className: "docs-brand-link" }),
        h("span", { className: "docs-version-pill" }, versionLabel)
      ),
      h("nav", { "aria-label": "Documentation", className: "docs-module-nav" },
        ...primarySections.map(([path, label]) =>
          renderLocalLink(prefix + (path || "./"), label, {
            key: path || "overview",
            className: "docs-module-pill",
            "aria-current": matchPrimarySection(section, path) ? "page" : undefined
          })
        )
      ),
      h("div", { className: "docs-util-group" },
        h("button", {
          type: "button",
          id: "docs-search-trigger",
          className: "docs-util-btn",
          "aria-haspopup": "dialog",
          "aria-controls": "docs-search-dialog"
        }, "Search ", h("kbd", { className: "docs-kbd" }, "Cmd+K")),
        h("button", {
          type: "button",
          id: "docs-surface-toggle",
          className: "docs-util-btn",
          "aria-pressed": "false"
        }, "Light surface"),
        h(Link, {
          href: "https://github.com/susanbdev/vespoli-ui",
          className: "docs-util-link"
        }, "GitHub")
      )
    )
  );

  const sidebarEl = hasSidebar ? h("aside", {
    id: "docs-sidebar",
    className: "docs-sidebar",
    "aria-label": "Section navigation"
  },
  h("div", { className: "docs-sidebar-head" },
    h("span", { className: "docs-sidebar-eyebrow" }, "Navigation"),
    h("button", {
      type: "button",
      id: "docs-drawer-close",
      className: "docs-drawer-close",
      "aria-label": "Close navigation"
    }, "Close")
  ),
  h("nav", { "aria-label": "Submodule sections", className: "docs-sidebar-nav" },
    ...sidebar.map((group) =>
      h("section", { key: group.title, className: "docs-sidebar-group", "aria-label": group.title },
        h("p", { className: "docs-sidebar-title" }, group.title),
        h("ul", { className: "docs-sidebar-list" },
          ...group.items.map((item) => {
            const href = prefix + item.href;
            const isCurrent = activeRoute === item.href || (item.href === "./" && activeRoute === "");
            return h("li", { key: item.href },
              renderLocalLink(href, item.label, {
                className: "docs-sidebar-link",
                "aria-current": isCurrent ? "page" : undefined
              })
            );
          })
        )
      )
    )
  )) : null;

  const tocEl = hasToc ? h("aside", {
    className: "docs-toc",
    "aria-label": "On this page"
  },
  h("div", { className: "docs-toc-inner" },
    h("p", { className: "docs-toc-title" }, "On this page"),
    h("ul", { className: "docs-toc-list" },
      ...toc.map((entry) =>
        h("li", { key: entry.id, className: entry.level === 3 ? "docs-toc-item docs-toc-item--sub" : "docs-toc-item" },
          h("a", { className: "docs-toc-link", href: `#${entry.id}` }, entry.label)
        )
      )
    )
  )) : null;

  const mainChildren = Array.isArray(children) ? children : [children];
  const main = h("main", { id: "main", className: layout === "wide" ? "docs-main docs-main--wide" : "docs-main" },
    h(Stack, { gap: 5 },
      h("div", { className: "docs-page-hero" },
        eyebrow && h("p", { className: "docs-eyebrow" }, eyebrow),
        h(Heading, { level: 1, size: "xl" }, title),
        lead && h("p", { className: "docs-lead" }, lead)
      ),
      ...mainChildren
    )
  );

  const searchDialog = h("dialog", {
    id: "docs-search-dialog",
    className: "vui-dialog docs-search-dialog",
    "aria-labelledby": "docs-search-heading"
  },
  h("div", { className: "docs-search-head" },
    h("p", { id: "docs-search-heading", className: "docs-search-heading" }, "Search Vespoli Ecosystem"),
    h("button", { type: "button", id: "docs-search-close", className: "docs-util-btn" }, "Esc")
  ),
  h("label", { htmlFor: "docs-search-input", className: "docs-sr-only" }, "Search components, modules, cookbook, and benchmarks"),
  h("input", {
    id: "docs-search-input",
    className: "vui-input docs-search-input",
    type: "search",
    placeholder: `Search ${componentCount} UI primitives, state, router, compiler, cookbook...`,
    autoComplete: "off"
  }),
  h("p", { id: "docs-search-status", className: "docs-search-status", role: "status", "aria-live": "polite" }, "Type to search across all 4 Vespoli submodules."),
  h("ul", { id: "docs-search-results", className: "docs-search-results" }));

  const frameClass = layout === "wide"
    ? "docs-frame docs-frame--wide"
    : hasSidebar && hasToc
      ? "docs-frame docs-frame--three"
      : hasSidebar
        ? "docs-frame docs-frame--two"
        : "docs-frame docs-frame--single";

  const shell = h(Shell, {
    className: "docs-shell",
    "data-vui-theme": "verdant",
    "data-theme": "dark",
    "data-prefix": prefix,
    "data-drawer-open": "false"
  },
  header,
  h("div", { className: frameClass }, sidebarEl, main, tocEl),
  searchDialog);

  return "<!doctype html>\n" + renderToStaticMarkup(h("html", { lang: "en" },
    h("head", null,
      h("meta", { charSet: "utf-8" }),
      h("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }),
      h("meta", { name: "robots", content: "noindex, nofollow" }),
      h("meta", { httpEquiv: "Content-Security-Policy", content: csp }),
      h("title", null, `${title} | Vespoli`),
      h("link", { rel: "icon", type: "image/png", href: `${prefix}preview-sample.png` }),
      h("link", { rel: "stylesheet", href: `${prefix}styles.css` }),
      ...allScripts.map((src) => h("script", { key: src, type: "module", src }))),
    h("body", null, shell)));
}
