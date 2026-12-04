import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createVNode, loadModule, mountElement, renderMarkup } from "./markup.ts";

const typography = await loadModule("typography");

describe("typography -- Text, Paragraph, Link, Quote", () => {
  it("renders Text as span with size, tone, weight, and mono modifiers", () => {
    const { el } = mountElement(
      createVNode(typography.Text, {
        size: "sm",
        tone: "muted",
        weight: "semibold",
        mono: true,
        children: "sha256:9f86d08"
      })
    );
    assert.equal(el.tagName, "SPAN");
    assert.equal(
      el.className,
      "vui-text vui-text--size-sm vui-text--tone-muted vui-text--weight-semibold vui-text--mono"
    );
  });

  it("renders Paragraph as p with lead, muted, and reading measure modifiers", () => {
    assert.equal(
      renderMarkup(
        createVNode(typography.Paragraph, {
          lead: true,
          measure: "reading",
          children: "Editorial prose."
        })
      ),
      '<p class="vui-paragraph vui-paragraph--lead vui-paragraph--measure-reading">Editorial prose.</p>'
    );
  });

  it("sanitizes Link hrefs and preserves variant classes", () => {
    const { el: safe } = mountElement(
      createVNode(typography.Link, {
        href: "https://vespoli.dev/docs",
        variant: "quiet",
        children: "Docs"
      })
    );
    assert.equal(safe.tagName, "A");
    assert.equal(safe.getAttribute("href"), "https://vespoli.dev/docs");
    assert.equal(safe.className, "vui-link vui-link--variant-quiet");

    const { el: hostile } = mountElement(
      createVNode(typography.Link, {
        href: "javascript:alert(1)",
        children: "Bad"
      })
    );
    assert.equal(hostile.getAttribute("href"), null);
  });

  it("renders Quote as blockquote", () => {
    const { el } = mountElement(
      createVNode(typography.Quote, { children: "Composition over configuration." })
    );
    assert.equal(el.tagName, "BLOCKQUOTE");
    assert.equal(el.className, "vui-quote");
  });
});

describe("typography -- Image, Figure, Caption, Avatar", () => {
  it("renders Image, Figure, and Caption with lazy decoding and semantic tags", () => {
    const { el: img } = mountElement(
      createVNode(typography.Image, {
        src: "/assets/diagram.png",
        alt: "Architecture diagram",
        rounded: "lg",
        aspect: "video",
        fit: "cover"
      })
    );
    assert.equal(img.tagName, "IMG");
    assert.equal(img.getAttribute("loading"), "lazy");
    assert.equal(img.getAttribute("alt"), "Architecture diagram");
    assert.equal(
      img.className,
      "vui-image vui-image--rounded-lg vui-image--aspect-video vui-image--fit-cover"
    );

    const { el: fig } = mountElement(
      createVNode(typography.Figure, {
        children: [
          createVNode(typography.Image, { src: "/x.png", alt: "Plot" }),
          createVNode(typography.Caption, { children: "Figure 1: Frame timings" })
        ]
      })
    );
    assert.equal(fig.tagName, "FIGURE");
    assert.equal(fig.elementChildren[1]?.tagName, "FIGCAPTION");
  });

  it("renders Avatar as accessible img-role span with tone and size modifiers", () => {
    const { el } = mountElement(
      createVNode(typography.Avatar, {
        size: "lg",
        tone: "primary",
        "aria-label": "Susan B",
        children: "SB"
      })
    );
    assert.equal(el.tagName, "SPAN");
    assert.equal(el.getAttribute("role"), "img");
    assert.equal(el.className, "vui-avatar vui-avatar--size-lg vui-avatar--tone-primary");
  });
});
