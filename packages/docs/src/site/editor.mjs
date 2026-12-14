// Zero-inline-style, strict-CSP interactive TSX/SCSS code editor controller.
// Features: live color syntax highlighting, synced line numbers, horizontal scrolling
// (no soft wrap), 4-space Tab indent / Shift+Tab outdent, context-aware autocomplete
// accepted with Tab/Enter, inline ghost preview, smart Enter auto-indent, bracket/quote
// auto-pairing, Cmd/Ctrl+/ line comments, and Undo/Redo history.
import { tokenizeCode } from "./tokenize.mjs";

const INDENT = "    ";
const MAX_HISTORY = 100;
const MAX_SUGGESTIONS = 6;
const MAX_DOC_SCAN_CHARS = 32768;

const UI_COMPONENTS = [
  "Alert", "Avatar", "Badge", "Button", "CanvasStage", "Caption", "Card", "Checkbox",
  "Chip", "ChipBar", "CodeBlock", "Col", "Combobox", "Container", "Dialog", "Disclosure",
  "Empty", "ErrorPanel", "ErrorSummary", "Field", "FieldError", "FieldHint", "Fieldset",
  "Figure", "Form", "HeaderCell", "Heading", "Input", "Inspector", "Label", "Legend",
  "Link", "List", "ListItem", "Listbox", "MultiSelect", "Option", "Pagination",
  "Paragraph", "PendingSurface", "Popover", "Progress", "Quote", "Row", "Select",
  "Skeleton", "Stack", "Summary", "Switch", "Table", "TableBody", "TableCell",
  "TableHead", "TableRow", "Toolbar", "Tooltip", "VirtualSpacer"
];

const JSX_PROPS = [
  { label: 'variant="primary"', insert: 'variant="primary"', kind: "prop" },
  { label: 'variant="secondary"', insert: 'variant="secondary"', kind: "prop" },
  { label: 'variant="quiet"', insert: 'variant="quiet"', kind: "prop" },
  { label: 'variant="danger"', insert: 'variant="danger"', kind: "prop" },
  { label: "compact", insert: "compact", kind: "prop" },
  { label: "loading", insert: "loading", kind: "prop" },
  { label: "disabled", insert: "disabled", kind: "prop" },
  { label: 'type="button"', insert: 'type="button"', kind: "prop" },
  { label: 'type="submit"', insert: 'type="submit"', kind: "prop" },
  { label: 'tone="accent"', insert: 'tone="accent"', kind: "prop" },
  { label: 'tone="success"', insert: 'tone="success"', kind: "prop" },
  { label: 'tone="warn"', insert: 'tone="warn"', kind: "prop" },
  { label: 'tone="danger"', insert: 'tone="danger"', kind: "prop" },
  { label: "gap={4}", insert: "gap={4}", kind: "prop" },
  { label: "level={3}", insert: "level={3}", kind: "prop" },
  { label: 'size="sm"', insert: 'size="sm"', kind: "prop" },
  { label: 'align="right"', insert: 'align="right"', kind: "prop" },
  { label: 'scope="row"', insert: 'scope="row"', kind: "prop" },
  { label: 'scope="col"', insert: 'scope="col"', kind: "prop" },
  { label: 'className=""', insert: 'className=""', kind: "prop", cursorOffset: -1 },
  { label: 'aria-label=""', insert: 'aria-label=""', kind: "prop", cursorOffset: -1 },
  { label: "defaultChecked", insert: "defaultChecked", kind: "prop" },
  { label: 'defaultValue=""', insert: 'defaultValue=""', kind: "prop", cursorOffset: -1 },
  { label: "onClick={() => {}}", insert: "onClick={() => {}}", kind: "prop", cursorOffset: -2 }
];

const PROP_ENUM_VALUES = {
  variant: ["primary", "secondary", "quiet", "danger"],
  tone: ["accent", "neutral", "success", "warn", "danger"],
  size: ["sm", "md", "lg", "xl"],
  type: ["button", "submit", "reset", "text", "email", "number", "search"],
  align: ["left", "center", "right"],
  scope: ["row", "col"]
};

const ECOSYSTEM_APIS = [
  { label: "defineStore", insert: "defineStore", kind: "api" },
  { label: "createStore", insert: "createStore", kind: "api" },
  { label: "state", insert: "state", kind: "api" },
  { label: "derived", insert: "derived", kind: "api" },
  { label: "list", insert: "list", kind: "api" },
  { label: "upsert", insert: "upsert", kind: "api" },
  { label: "remove", insert: "remove", kind: "api" },
  { label: "byId", insert: "byId", kind: "api" },
  { label: "$subscribe", insert: "$subscribe", kind: "api" },
  { label: "$reset", insert: "$reset", kind: "api" },
  { label: "$patch", insert: "$patch", kind: "api" },
  { label: "$state", insert: "$state", kind: "api" },
  { label: "createRouter", insert: "createRouter", kind: "api" },
  { label: "useRouter", insert: "useRouter", kind: "api" },
  { label: "useHistory", insert: "useHistory", kind: "api" },
  { label: "useQuery", insert: "useQuery", kind: "api" },
  { label: "onRouteTransitionStart", insert: "onRouteTransitionStart", kind: "api" },
  { label: "onPreAnimationTransitionStart", insert: "onPreAnimationTransitionStart", kind: "api" },
  { label: "onPreAnimationTransitionEnd", insert: "onPreAnimationTransitionEnd", kind: "api" },
  { label: "onTransitionAnimationStart", insert: "onTransitionAnimationStart", kind: "api" },
  { label: "onTransitionAnimationEnd", insert: "onTransitionAnimationEnd", kind: "api" },
  { label: "onRouteTransitionEnd", insert: "onRouteTransitionEnd", kind: "api" },
  { label: "prefetchRoute", insert: "prefetchRoute", kind: "api" },
  { label: "styled", insert: "styled", kind: "api" },
  { label: "computeVirtualRange", insert: "computeVirtualRange", kind: "api" }
];

const CODE_KEYWORDS = [
  "export", "function", "const", "return", "async", "await",
  "interface", "readonly", "import", "from", "default", "true", "false", "null"
];

const AUTO_PAIRS = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "`": "`"
};

const CLOSING_CHARS = new Set([")", "]", "}", '"', "'", "`"]);
const SAFE_AUTOPAIR_FOLLOW = new Set(["", " ", "\t", "\n", ")", "]", "}", ",", ";", ">"]);

function findLineStart(text, index) {
  const nl = text.lastIndexOf("\n", Math.max(0, index - 1));
  return nl === -1 ? 0 : nl + 1;
}

function findLineEnd(text, index) {
  const nl = text.indexOf("\n", index);
  return nl === -1 ? text.length : nl;
}

function readLeadingIndent(line) {
  let i = 0;
  while (i < line.length && (line[i] === " " || line[i] === "\t")) i += 1;
  return line.slice(0, i);
}

function computeCursorPosition(text, offset) {
  let line = 1;
  let lastNl = -1;
  const clamped = Math.min(offset, text.length);
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastNl = i;
    }
  }
  return { line, col: clamped - lastNl };
}

function extractDocumentWords(source, excludePrefix) {
  const slice = source.length > MAX_DOC_SCAN_CHARS ? source.slice(0, MAX_DOC_SCAN_CHARS) : source;
  const seen = new Set();
  const out = [];
  const wordRe = /\b[A-Za-z_$][A-Za-z0-9_$]{2,31}\b/g;
  let match;
  while ((match = wordRe.exec(slice)) !== null) {
    const word = match[0];
    if (word === excludePrefix || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= 120) break;
  }
  return out;
}

function isInsideOpenJsxTag(beforeCursor) {
  const lastLt = beforeCursor.lastIndexOf("<");
  if (lastLt === -1) return false;
  const lastGt = beforeCursor.lastIndexOf(">");
  if (lastGt > lastLt) return false;
  const segment = beforeCursor.slice(lastLt);
  return /^<[A-Za-z][A-Za-z0-9_-]*\s+[\s\S]*$/.test(segment);
}

function filterCandidates(candidates, prefix, allowExact) {
  const lower = prefix.toLowerCase();
  const starts = [];
  const contains = [];
  const seen = new Set();

  for (const item of candidates) {
    const key = `${item.kind}:${item.insert}`;
    if (seen.has(key)) continue;
    if (!allowExact && item.insert === prefix) continue;
    const labelLower = item.label.toLowerCase();
    const insertLower = item.insert.toLowerCase();
    if (!lower) {
      seen.add(key);
      starts.push(item);
    } else if (insertLower.startsWith(lower) || labelLower.startsWith(lower)) {
      seen.add(key);
      starts.push(item);
    } else if (lower.length >= 2 && (insertLower.includes(lower) || labelLower.includes(lower))) {
      seen.add(key);
      contains.push(item);
    }
  }

  return starts.concat(contains).slice(0, MAX_SUGGESTIONS);
}

function collectCompletionContext(text, cursor, manual) {
  const before = text.slice(0, cursor);

  // 1. Inside known JSX prop enum string: variant="pr|
  const enumMatch = /\b(variant|tone|size|type|align|scope)=(["'])([A-Za-z0-9_-]*)$/.exec(before);
  if (enumMatch) {
    const propName = enumMatch[1];
    const typed = enumMatch[3];
    const items = (PROP_ENUM_VALUES[propName] || []).map((val) => ({
      label: val,
      insert: val,
      kind: "val"
    }));
    const list = filterCandidates(items, typed, manual);
    return list.length > 0
      ? { start: cursor - typed.length, end: cursor, prefix: typed, items: list }
      : null;
  }

  // 2. JSX component tag name: <But| or </But|
  const tagMatch = /<\/?([A-Za-z][A-Za-z0-9_-]*)$/.exec(before);
  if (tagMatch) {
    const typed = tagMatch[1];
    const items = UI_COMPONENTS.map((name) => ({ label: name, insert: name, kind: "tag" }));
    const list = filterCandidates(items, typed, manual);
    return list.length > 0
      ? { start: cursor - typed.length, end: cursor, prefix: typed, items: list }
      : null;
  }

  // 3. JSX prop inside an open tag: <Button var| or <Button | (manual)
  if (isInsideOpenJsxTag(before)) {
    const propMatch = /(?:^|[\s])([A-Za-z-]*)$/.exec(before);
    if (propMatch) {
      const typed = propMatch[1];
      if (typed.length >= 1 || manual) {
        const list = filterCandidates(JSX_PROPS, typed, manual);
        return list.length > 0
          ? { start: cursor - typed.length, end: cursor, prefix: typed, items: list }
          : null;
      }
    }
  }

  // 4. General identifier: Vespoli APIs, components, keywords, and document identifiers
  const wordMatch = /([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(before);
  const typed = wordMatch ? wordMatch[1] : "";
  if (!manual && typed.length < 2) return null;

  const docWords = extractDocumentWords(text, typed).map((w) => ({
    label: w,
    insert: w,
    kind: "local"
  }));
  const allItems = [
    ...ECOSYSTEM_APIS,
    ...UI_COMPONENTS.map((name) => ({ label: name, insert: name, kind: "tag" })),
    ...CODE_KEYWORDS.map((kw) => ({ label: kw, insert: kw, kind: "kw" })),
    ...docWords
  ];
  const list = filterCandidates(allItems, typed, manual);
  return list.length > 0
    ? { start: cursor - typed.length, end: cursor, prefix: typed, items: list }
    : null;
}

function shouldIndentAfterEnter(lineBeforeCursor) {
  const trimmed = lineBeforeCursor.trimEnd();
  if (!trimmed) return false;
  const last = trimmed[trimmed.length - 1];
  if (last === "{" || last === "(" || last === "[") return true;
  if (last === ">" && !trimmed.endsWith("/>") && !/<\/[A-Za-z0-9_-]+>$/.test(trimmed)) {
    return /<[A-Za-z][A-Za-z0-9_-]*(?:\s[^<>]*)?>$/.test(trimmed);
  }
  return false;
}

export function attachCodeEditor({
  textarea,
  highlightCodeEl,
  highlightPreEl,
  gutterEl,
  autocompleteEl,
  autocompleteListEl,
  cursorEl,
  hintEl,
  onChange
}) {
  if (!textarea) {
    return {
      sync() {},
      closeAutocomplete() {},
      resetHistory() {}
    };
  }

  const defaultHint = hintEl?.textContent || "Tab: 4 spaces / accept | Ctrl+Space: complete | Esc, Tab: exit";
  let lastLineCount = -1;
  let escapeTabTrap = false;
  let acState = null; // { start, end, prefix, items, activeIndex }
  let history = [{
    value: textarea.value,
    start: textarea.selectionStart,
    end: textarea.selectionEnd,
    at: 0
  }];
  let historyIndex = 0;

  function recordHistory(forceCheckpoint) {
    const now = Date.now();
    const cur = history[historyIndex];
    if (cur && cur.value === textarea.value) {
      cur.start = textarea.selectionStart;
      cur.end = textarea.selectionEnd;
      return;
    }
    if (historyIndex < history.length - 1) {
      history = history.slice(0, historyIndex + 1);
    }
    const canCoalesce = !forceCheckpoint
      && cur
      && now - cur.at < 400
      && Math.abs(textarea.value.length - cur.value.length) === 1;
    const entry = {
      value: textarea.value,
      start: textarea.selectionStart,
      end: textarea.selectionEnd,
      at: now
    };
    if (canCoalesce) {
      history[historyIndex] = entry;
    } else {
      history.push(entry);
      if (history.length > MAX_HISTORY) history.shift();
      historyIndex = history.length - 1;
    }
  }

  function resetHistory() {
    history = [{
      value: textarea.value,
      start: textarea.selectionStart,
      end: textarea.selectionEnd,
      at: Date.now()
    }];
    historyIndex = 0;
  }

  function syncScroll() {
    if (highlightPreEl) {
      highlightPreEl.scrollTop = textarea.scrollTop;
      highlightPreEl.scrollLeft = textarea.scrollLeft;
    }
    if (gutterEl) {
      gutterEl.scrollTop = textarea.scrollTop;
    }
  }

  function updateStatusBar(customHint) {
    if (cursorEl) {
      const pos = computeCursorPosition(textarea.value, textarea.selectionStart);
      cursorEl.textContent = `Ln ${pos.line}, Col ${pos.col} | Spaces: 4 | TSX`;
    }
    if (hintEl) {
      hintEl.textContent = customHint ?? defaultHint;
    }
  }

  function computeGhostPreview() {
    if (!acState || acState.items.length === 0) return null;
    if (textarea.selectionStart !== textarea.selectionEnd) return null;
    const cursor = textarea.selectionStart;
    const nextChar = textarea.value[cursor] || "";
    if (nextChar !== "" && nextChar !== "\n") return null;
    const item = acState.items[acState.activeIndex];
    if (!item || !item.insert.startsWith(acState.prefix)) return null;
    const suffix = item.insert.slice(acState.prefix.length);
    if (!suffix) return null;
    return { offset: cursor, suffix };
  }

  function renderHighlight() {
    const value = textarea.value;

    if (gutterEl) {
      let lineCount = 1;
      for (let i = 0; i < value.length; i += 1) {
        if (value.charCodeAt(i) === 10) lineCount += 1;
      }
      if (lineCount !== lastLineCount) {
        lastLineCount = lineCount;
        const lines = [];
        for (let n = 1; n <= lineCount; n += 1) lines.push(String(n));
        gutterEl.textContent = lines.join("\n") + "\n";
      }
    }

    if (!highlightCodeEl) return;

    const ghost = computeGhostPreview();
    const frag = document.createDocumentFragment();
    const tokens = tokenizeCode(value, "tsx");
    let offset = 0;
    let ghostPlaced = false;

    const appendTokenPart = (cls, text) => {
      if (!text) return;
      if (!cls) {
        frag.append(document.createTextNode(text));
      } else {
        const span = document.createElement("span");
        span.className = cls;
        span.textContent = text;
        frag.append(span);
      }
    };

    const appendGhost = () => {
      if (!ghost || ghostPlaced) return;
      const span = document.createElement("span");
      span.className = "docs-editor-ghost";
      span.textContent = ghost.suffix;
      frag.append(span);
      ghostPlaced = true;
    };

    for (const [cls, text] of tokens) {
      const nextOffset = offset + text.length;
      if (ghost && !ghostPlaced && ghost.offset >= offset && ghost.offset <= nextOffset) {
        const cut = ghost.offset - offset;
        appendTokenPart(cls, text.slice(0, cut));
        appendGhost();
        appendTokenPart(cls, text.slice(cut));
      } else {
        appendTokenPart(cls, text);
      }
      offset = nextOffset;
    }

    if (ghost && !ghostPlaced) appendGhost();

    // Sentinel trailing newline guarantees identical scroll height for trailing empty lines.
    frag.append(document.createTextNode("\n"));
    highlightCodeEl.replaceChildren(frag);
    syncScroll();
  }

  function closeAutocomplete(preserveHint = false) {
    const wasOpen = Boolean(acState);
    acState = null;
    if (autocompleteEl) autocompleteEl.hidden = true;
    if (autocompleteListEl) autocompleteListEl.replaceChildren();
    if (wasOpen) {
      renderHighlight();
      if (!preserveHint) updateStatusBar();
    }
  }

  function renderAutocompleteList() {
    if (!autocompleteEl || !autocompleteListEl || !acState || acState.items.length === 0) {
      closeAutocomplete();
      return;
    }

    const frag = document.createDocumentFragment();
    acState.items.forEach((item, idx) => {
      const li = document.createElement("li");
      li.className = "docs-editor-ac-item";
      li.setAttribute("role", "option");
      const active = idx === acState.activeIndex;
      li.setAttribute("aria-selected", String(active));
      if (active) li.dataset.active = "true";

      const labelSpan = document.createElement("span");
      labelSpan.className = "docs-editor-ac-label";
      labelSpan.textContent = item.label;

      const kindSpan = document.createElement("span");
      kindSpan.className = "docs-editor-ac-kind";
      kindSpan.textContent = item.kind;

      li.append(labelSpan, kindSpan);
      li.addEventListener("mousedown", (event) => {
        event.preventDefault();
        if (acState) {
          acState.activeIndex = idx;
          acceptAutocomplete();
        }
      });
      frag.append(li);
    });

    autocompleteListEl.replaceChildren(frag);
    autocompleteEl.hidden = false;
    const activeItem = acState.items[acState.activeIndex];
    updateStatusBar(
      `${acState.items.length} suggestions: ${activeItem.label} (Tab or Enter to accept, Esc to close)`
    );
    renderHighlight();
  }

  function refreshAutocomplete(manual) {
    if (textarea.selectionStart !== textarea.selectionEnd) {
      closeAutocomplete();
      return;
    }
    const ctx = collectCompletionContext(textarea.value, textarea.selectionStart, manual);
    if (!ctx) {
      closeAutocomplete();
      return;
    }
    acState = { ...ctx, activeIndex: 0 };
    renderAutocompleteList();
  }

  function applyEdit(nextValue, selStart, selEnd, notifyChange = true) {
    recordHistory(true);
    textarea.value = nextValue;
    textarea.setSelectionRange(selStart, selEnd);
    recordHistory(true);
    escapeTabTrap = false;
    renderHighlight();
    updateStatusBar();
    window.requestAnimationFrame(syncScroll);
    if (notifyChange && typeof onChange === "function") onChange();
  }

  function acceptAutocomplete() {
    if (!acState || acState.items.length === 0) return false;
    const item = acState.items[acState.activeIndex];
    const value = textarea.value;
    const nextValue = value.slice(0, acState.start) + item.insert + value.slice(acState.end);
    const baseCursor = acState.start + item.insert.length;
    const nextCursor = baseCursor + (item.cursorOffset || 0);
    acState = null;
    if (autocompleteEl) autocompleteEl.hidden = true;
    if (autocompleteListEl) autocompleteListEl.replaceChildren();
    applyEdit(nextValue, nextCursor, nextCursor, true);
    return true;
  }

  function indentSelection() {
    const value = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = value.slice(start, end);

    if (start === end || !selected.includes("\n")) {
      const nextValue = value.slice(0, start) + INDENT + value.slice(end);
      applyEdit(nextValue, start + INDENT.length, start + INDENT.length, true);
      return;
    }

    const blockStart = findLineStart(value, start);
    const blockEnd = findLineEnd(value, end > start && value[end - 1] === "\n" ? end - 1 : end);
    const lines = value.slice(blockStart, blockEnd).split("\n");
    const indented = lines.map((line) => INDENT + line).join("\n");
    const nextValue = value.slice(0, blockStart) + indented + value.slice(blockEnd);
    const addedTotal = lines.length * INDENT.length;
    applyEdit(nextValue, start + INDENT.length, end + addedTotal, true);
  }

  function outdentSelection() {
    const value = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const blockStart = findLineStart(value, start);
    const effectiveEnd = end > start && value[end - 1] === "\n" ? end - 1 : end;
    const blockEnd = findLineEnd(value, effectiveEnd);
    const lines = value.slice(blockStart, blockEnd).split("\n");

    let removedFirst = 0;
    let removedTotal = 0;
    const outdented = lines.map((line, idx) => {
      let remove = 0;
      if (line.startsWith("\t")) {
        remove = 1;
      } else {
        while (remove < INDENT.length && line[remove] === " ") remove += 1;
      }
      if (idx === 0) removedFirst = remove;
      removedTotal += remove;
      return line.slice(remove);
    }).join("\n");

    if (removedTotal === 0) return;
    const nextValue = value.slice(0, blockStart) + outdented + value.slice(blockEnd);
    const nextStart = Math.max(blockStart, start - removedFirst);
    const nextEnd = Math.max(nextStart, end - removedTotal);
    applyEdit(nextValue, nextStart, nextEnd, true);
  }

  function handleSmartEnter() {
    const value = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const lineStart = findLineStart(value, start);
    const lineBefore = value.slice(lineStart, start);
    const baseIndent = readLeadingIndent(lineBefore);
    const prevChar = value[start - 1] || "";
    const nextChar = value[end] || "";

    const isMatchingPair = (prevChar === "{" && nextChar === "}")
      || (prevChar === "(" && nextChar === ")")
      || (prevChar === "[" && nextChar === "]");

    if (isMatchingPair) {
      const innerIndent = baseIndent + INDENT;
      const insert = `\n${innerIndent}\n${baseIndent}`;
      const nextValue = value.slice(0, start) + insert + value.slice(end);
      const nextCursor = start + 1 + innerIndent.length;
      applyEdit(nextValue, nextCursor, nextCursor, true);
      return;
    }

    const extra = shouldIndentAfterEnter(lineBefore) ? INDENT : "";
    const insert = `\n${baseIndent}${extra}`;
    const nextValue = value.slice(0, start) + insert + value.slice(end);
    const nextCursor = start + insert.length;
    applyEdit(nextValue, nextCursor, nextCursor, true);
  }

  function toggleLineComments() {
    const value = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const blockStart = findLineStart(value, start);
    const effectiveEnd = end > start && value[end - 1] === "\n" ? end - 1 : end;
    const blockEnd = findLineEnd(value, effectiveEnd);
    const lines = value.slice(blockStart, blockEnd).split("\n");
    const nonEmpty = lines.filter((line) => line.trim().length > 0);
    const allCommented = nonEmpty.length > 0 && nonEmpty.every((line) => /^\s*\/\//.test(line));

    const updated = lines.map((line) => {
      if (allCommented) {
        return line.replace(/^(\s*)\/\/ ?/, "$1");
      }
      if (line.trim().length === 0) return line;
      const lead = readLeadingIndent(line);
      return `${lead}// ${line.slice(lead.length)}`;
    }).join("\n");

    const nextValue = value.slice(0, blockStart) + updated + value.slice(blockEnd);
    const delta = updated.length - (blockEnd - blockStart);
    const nextStart = start === end ? Math.max(blockStart, start + delta) : blockStart;
    const nextEnd = start === end ? nextStart : blockStart + updated.length;
    applyEdit(nextValue, nextStart, nextEnd, true);
  }

  function stepHistory(direction) {
    const nextIdx = historyIndex + direction;
    if (nextIdx < 0 || nextIdx >= history.length) return;
    historyIndex = nextIdx;
    const snap = history[historyIndex];
    closeAutocomplete();
    textarea.value = snap.value;
    textarea.setSelectionRange(snap.start, snap.end);
    renderHighlight();
    updateStatusBar();
    window.requestAnimationFrame(syncScroll);
    if (typeof onChange === "function") onChange();
  }

  textarea.addEventListener("keydown", (event) => {
    const mod = event.metaKey || event.ctrlKey;

    // Manual autocomplete trigger: Ctrl+Space
    if (event.ctrlKey && !event.metaKey && !event.altKey && event.code === "Space") {
      event.preventDefault();
      escapeTabTrap = false;
      refreshAutocomplete(true);
      return;
    }

    // Undo / Redo
    if (mod && !event.altKey && event.key.toLowerCase() === "z") {
      event.preventDefault();
      stepHistory(event.shiftKey ? 1 : -1);
      return;
    }
    if (event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "y") {
      event.preventDefault();
      stepHistory(1);
      return;
    }

    // Toggle line comment: Cmd/Ctrl + /
    if (mod && !event.altKey && event.key === "/") {
      event.preventDefault();
      closeAutocomplete();
      toggleLineComments();
      return;
    }

    // Autocomplete active navigation
    if (acState && acState.items.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        acState.activeIndex = (acState.activeIndex + 1) % acState.items.length;
        renderAutocompleteList();
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        acState.activeIndex = (acState.activeIndex - 1 + acState.items.length) % acState.items.length;
        renderAutocompleteList();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeAutocomplete();
        return;
      }
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        acceptAutocomplete();
        return;
      }
      if (event.key === "Enter" && !event.shiftKey && !mod) {
        event.preventDefault();
        acceptAutocomplete();
        return;
      }
    }

    // Escape when autocomplete is closed arms one-shot keyboard focus exit (WCAG 2.1.2)
    if (event.key === "Escape") {
      escapeTabTrap = true;
      updateStatusBar("Tab now moves focus out of the editor. Type or click to resume editing.");
      return;
    }

    // Tab / Shift+Tab indentation (4 spaces)
    if (event.key === "Tab" && !mod && !event.altKey) {
      if (escapeTabTrap) {
        escapeTabTrap = false;
        updateStatusBar();
        return;
      }
      event.preventDefault();
      if (event.shiftKey) outdentSelection();
      else indentSelection();
      return;
    }

    escapeTabTrap = false;

    // Smart Enter auto-indent
    if (event.key === "Enter" && !mod && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      handleSmartEnter();
      return;
    }

    // Backspace removes matching empty auto-pair
    if (event.key === "Backspace" && !mod && !event.altKey && textarea.selectionStart === textarea.selectionEnd) {
      const pos = textarea.selectionStart;
      const prev = textarea.value[pos - 1];
      const next = textarea.value[pos];
      if (prev && AUTO_PAIRS[prev] === next) {
        event.preventDefault();
        const nextValue = textarea.value.slice(0, pos - 1) + textarea.value.slice(pos + 1);
        applyEdit(nextValue, pos - 1, pos - 1, true);
        return;
      }
    }

    // Skip over existing closing delimiter
    if (!mod && !event.altKey && CLOSING_CHARS.has(event.key) && textarea.selectionStart === textarea.selectionEnd) {
      const pos = textarea.selectionStart;
      if (textarea.value[pos] === event.key) {
        event.preventDefault();
        textarea.setSelectionRange(pos + 1, pos + 1);
        closeAutocomplete();
        updateStatusBar();
        return;
      }
    }

    // Auto-close or wrap selection with bracket/quote pair
    if (!mod && !event.altKey && Object.prototype.hasOwnProperty.call(AUTO_PAIRS, event.key)) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const closeChar = AUTO_PAIRS[event.key];
      const value = textarea.value;
      if (start !== end) {
        event.preventDefault();
        const wrapped = `${event.key}${value.slice(start, end)}${closeChar}`;
        applyEdit(value.slice(0, start) + wrapped + value.slice(end), start + 1, end + 1, true);
        return;
      }
      const nextChar = value[end] || "";
      const prevChar = value[start - 1] || "";
      const isQuote = event.key === '"' || event.key === "'" || event.key === "`";
      const prevIsWord = /[A-Za-z0-9_$]/.test(prevChar);
      if (SAFE_AUTOPAIR_FOLLOW.has(nextChar) && (!isQuote || !prevIsWord)) {
        event.preventDefault();
        const nextValue = value.slice(0, start) + event.key + closeChar + value.slice(end);
        applyEdit(nextValue, start + 1, start + 1, true);
        if (isQuote) refreshAutocomplete(false);
        return;
      }
    }
  });

  textarea.addEventListener("input", () => {
    escapeTabTrap = false;
    recordHistory(false);
    renderHighlight();
    refreshAutocomplete(false);
    if (!acState) updateStatusBar();
    if (typeof onChange === "function") onChange();
  });

  textarea.addEventListener("scroll", syncScroll);

  textarea.addEventListener("click", () => {
    escapeTabTrap = false;
    closeAutocomplete();
    updateStatusBar();
  });

  textarea.addEventListener("keyup", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End") {
      closeAutocomplete();
      updateStatusBar();
    } else if (!acState && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      updateStatusBar();
    }
  });

  textarea.addEventListener("blur", () => {
    escapeTabTrap = false;
    closeAutocomplete();
  });

  renderHighlight();
  updateStatusBar();

  return {
    sync() {
      closeAutocomplete();
      renderHighlight();
      updateStatusBar();
    },
    closeAutocomplete,
    resetHistory
  };
}
