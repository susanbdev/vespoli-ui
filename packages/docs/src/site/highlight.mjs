// Zero-runtime, strict-CSP build-time syntax highlighter producing React token spans.
import { createElement as h } from "react";
import { tokenizeCode } from "./tokenize.mjs";

export function highlightCode(source, lang) {
  const tokens = tokenizeCode(source, lang);
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const [cls, text] = tokens[i];
    if (!cls) out.push(text);
    else out.push(h("span", { key: i, className: cls }, text));
  }
  return out;
}
