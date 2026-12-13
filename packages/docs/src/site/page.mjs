import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Col, Container, Heading, Link, Row, Shell, Stack } from "../../../ui/dist/esm/index.js";

const sections = [
  ["", "Overview"], ["components/", "Components"], ["foundations/", "Foundations"],
  ["cookbook/", "Cookbook"], ["benchmarks/", "Benchmarks"], ["architecture/", "Architecture"]
];

export function renderPage({ title, prefix, section, scripts = [], children }) {
  const csp = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";
  const navigation = h("header", { className: "docs-header" },
    h(Link, { href: "#main", className: "docs-skip" }, "Skip to content"),
    h("strong", null, "Vespoli UI"),
    h("nav", { "aria-label": "Documentation" }, ...sections.map(([path, label]) =>
      h(Link, { key: path, href: prefix + (path || "./"), "aria-current": section === path ? "true" : undefined }, label))));
  const main = h("main", { id: "main", className: "docs-main" },
    h(Stack, { gap: 5 }, h(Heading, { level: 1, size: "xl" }, title), ...(Array.isArray(children) ? children : [children])));
  const shell = h(Shell, { className: "docs-shell", "data-vui-theme": "verdant", "data-theme": "dark" },
    h(Container, null, h(Row, null, h(Col, { xs: 12 }, navigation, main))));
  return "<!doctype html>\n" + renderToStaticMarkup(h("html", { lang: "en" },
    h("head", null,
      h("meta", { charSet: "utf-8" }),
      h("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }),
      h("meta", { name: "robots", content: "noindex, nofollow" }),
      h("meta", { httpEquiv: "Content-Security-Policy", content: csp }),
      h("title", null, `${title} | Vespoli UI`),
      ...[`${prefix}styles.css`].map((href) => h("link", { key: href, rel: "stylesheet", href })),
      ...scripts.map((src) => h("script", { key: src, type: "module", src }))),
    h("body", null, shell)));
}
