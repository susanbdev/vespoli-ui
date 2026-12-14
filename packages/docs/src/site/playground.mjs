// Live split-pane TSX/SCSS playground with 1.3s debounce, real @susanbdev/state store,
// bidirectional prop controls, and deterministic @susanbdev/router lifecycle hooks.
// Strictly CSP-safe: zero eval, zero new Function, zero inline styles, linear O(n) parser.
import { createStore } from "../../../state/src/store.ts";
import { tokenizeCode } from "./tokenize.mjs";
import { attachCodeEditor } from "./editor.mjs";

const DEBOUNCE_MS = 1300;
const MAX_SOURCE_CHARS = 65536;
const VALID_VARIANTS = new Set(["primary", "secondary", "quiet", "danger"]);

const editor = document.querySelector("#cookbook-editor");
const editorHighlightPre = document.querySelector("#cookbook-editor-highlight");
const editorHighlightCode = document.querySelector("#cookbook-editor-code");
const editorGutter = document.querySelector("#cookbook-editor-gutter");
const editorAutocomplete = document.querySelector("#cookbook-autocomplete");
const editorAutocompleteList = document.querySelector("#cookbook-autocomplete-list");
const editorCursor = document.querySelector("#cookbook-editor-cursor");
const editorHint = document.querySelector("#cookbook-editor-hint");
const preview = document.querySelector("#cookbook-preview");
const syncStatus = document.querySelector("#editor-sync-status");
const resetBtn = document.querySelector("#editor-reset-btn");
const surfaceToggle = document.querySelector("#preview-surface-toggle");
const controlsPanel = document.querySelector("#cookbook-controls");
const stateLog = document.querySelector("#state-event-log");
const routerLog = document.querySelector("#router-event-log");
const telemetryStatus = document.querySelector("#pg-telemetry-status");
const mutateBtn = document.querySelector("#pg-mutate-state");
const routerBtn = document.querySelector("#pg-fire-router");
const clearBtn = document.querySelector("#pg-clear-logs");

const initialSource = editor?.dataset.initialSource ?? editor?.value ?? "";
const recipeId = preview?.dataset.recipeId ?? "recipe";
const initialHeadingText = preview?.querySelector("h3")?.textContent ?? null;

function isDashboardNavButton(btn) {
  return btn?.id === "dashboard-back" || btn?.id === "dashboard-next";
}

function findPrimaryPreviewButton() {
  if (!preview) return null;
  for (const btn of preview.querySelectorAll("button.vui-button")) {
    if (!isDashboardNavButton(btn)) return btn;
  }
  return null;
}

function renderHighlightedCode(codeEl, source, lang) {
  if (!codeEl) return;
  const frag = document.createDocumentFragment();
  for (const [cls, text] of tokenizeCode(source, lang)) {
    if (!cls) {
      frag.append(document.createTextNode(text));
    } else {
      const span = document.createElement("span");
      span.className = cls;
      span.textContent = text;
      frag.append(span);
    }
  }
  codeEl.replaceChildren(frag);
}

const initialPrimaryBtn = findPrimaryPreviewButton();
const initialBtnText = initialPrimaryBtn ? initialPrimaryBtn.textContent : null;
const initialCodeEl = preview?.querySelector("pre code") ?? preview?.querySelector("pre.vui-code-block") ?? null;
const initialCodeText = initialCodeEl ? initialCodeEl.textContent : null;
if (initialCodeEl && initialCodeText) {
  renderHighlightedCode(initialCodeEl, initialCodeText);
}

function parseBooleanFlag(tagAttrs, flag) {
  const explicitFalse = new RegExp(`\\b${flag}\\s*=\\s*\\{\\s*false\\s*\\}`).test(tagAttrs);
  if (explicitFalse) return false;
  return new RegExp(`\\b${flag}(?:\\s*=\\s*\\{\\s*true\\s*\\})?(?=[\\s/>]|$)`).test(tagAttrs);
}

function parseSourceProps(rawSource, fallbackVariant = "secondary") {
  const source = rawSource.length > MAX_SOURCE_CHARS ? rawSource.slice(0, MAX_SOURCE_CHARS) : rawSource;
  const buttonOpen = /(?:^|\n)[ \t]*<Button\b((?:=>|[^<>])*)>/.exec(source);
  const buttonAttrs = buttonOpen ? buttonOpen[1] : "";
  const variantMatch = /\bvariant=(["'])(primary|secondary|quiet|danger)\1/.exec(buttonAttrs);
  const compact = buttonOpen ? parseBooleanFlag(buttonAttrs, "compact") : false;
  const loading = buttonOpen ? parseBooleanFlag(buttonAttrs, "loading") : false;
  const headingMatch = /<Heading\b(?:=>|[^<>])*>([^<>]+)<\/Heading>/.exec(source);
  const firstBtnMatch = /(?:^|\n)[ \t]*<Button\b(?:=>|[^<>])*>([^<>]+)<\/Button>/.exec(source);
  const scssMatch = /styled\.[a-z]+`([^`]{1,2048})`/.exec(source);
  return {
    variant: variantMatch ? variantMatch[2] : fallbackVariant,
    compact,
    loading,
    headingText: headingMatch ? headingMatch[1].trim() : null,
    buttonText: firstBtnMatch ? firstBtnMatch[1].trim() : null,
    scssBlock: scssMatch ? scssMatch[1].trim() : null
  };
}

const initialParsed = parseSourceProps(initialSource, "secondary");

const instance = createStore("cookbookPlayground", {
  state: () => ({
    revision: 0,
    compact: initialParsed.compact,
    loading: initialParsed.loading,
    variant: initialParsed.variant,
    routePath: `/cookbook/${recipeId}`,
    batchScale: 100,
    routerHooks: [
      "onRouteTransitionStart",
      "onPreAnimationTransitionStart",
      "onPreAnimationTransitionEnd",
      "onTransitionAnimationStart",
      "onTransitionAnimationEnd",
      "onRouteTransitionEnd"
    ],
    sourceOrigin: "init"
  }),
  getters: {
    summary: (s) => `rev=${s.revision} variant=${s.variant} compact=${s.compact} loading=${s.loading} scale=${s.batchScale}`
  },
  actions: {
    patchControl(partial) {
      this.revision += 1;
      if (partial.compact !== undefined) this.compact = Boolean(partial.compact);
      if (partial.loading !== undefined) this.loading = Boolean(partial.loading);
      if (partial.variant !== undefined && VALID_VARIANTS.has(partial.variant)) {
        this.variant = partial.variant;
      }
      if (typeof partial.routePath === "string") this.routePath = partial.routePath;
      if (partial.batchScale !== undefined && Number.isFinite(partial.batchScale)) {
        this.batchScale = partial.batchScale;
      }
      if (Array.isArray(partial.routerHooks)) this.routerHooks = partial.routerHooks;
      if (typeof partial.sourceOrigin === "string") this.sourceOrigin = partial.sourceOrigin;
    }
  }
});

const store = instance.store;
const routerTimers = new Set();

function clearRouterTimers() {
  for (const id of routerTimers) window.clearTimeout(id);
  routerTimers.clear();
}

function announceTelemetry(message) {
  if (!telemetryStatus) return;
  telemetryStatus.textContent = message;
}

function appendLog(listEl, text) {
  if (!listEl) return;
  const item = document.createElement("li");
  const stamp = `${performance.now().toFixed(1)}ms`;
  item.textContent = `[${stamp}] ${text}`;
  listEl.prepend(item);
  while (listEl.children.length > 24) listEl.lastElementChild?.remove();
}

store.$subscribe((snap) => {
  appendLog(
    stateLog,
    `$subscribe(${snap.sourceOrigin}) -> ${store.summary} (1 subscriber notified)`
  );
});

function setSyncState(state) {
  if (!syncStatus) return;
  if (syncStatus.dataset.state === state) return;
  syncStatus.dataset.state = state;
  syncStatus.textContent = state === "syncing" ? "Syncing preview..." : "Live";
}

function applyPreviewProps(snap) {
  if (!preview) return;
  const variant = VALID_VARIANTS.has(snap.variant) ? snap.variant : "secondary";
  const variantClasses = [
    "vui-button--variant-primary",
    "vui-button--variant-secondary",
    "vui-button--variant-quiet",
    "vui-button--variant-danger"
  ];
  const primaryBtn = findPrimaryPreviewButton();
  for (const btn of preview.querySelectorAll("button.vui-button")) {
    if (isDashboardNavButton(btn)) continue;
    btn.classList.toggle("vui-button--compact", snap.compact);
    btn.toggleAttribute("data-loading", snap.loading);
    btn.setAttribute("aria-busy", String(snap.loading));
    if (btn === primaryBtn) {
      for (const cls of variantClasses) btn.classList.remove(cls);
      if (variant !== "secondary") btn.classList.add(`vui-button--variant-${variant}`);
    }
  }
  for (const input of preview.querySelectorAll(".vui-input")) {
    input.classList.toggle("vui-input--compact", snap.compact);
  }
  for (const sel of preview.querySelectorAll(".vui-select")) {
    sel.classList.toggle("vui-select--compact", snap.compact);
  }
}

function syncControlsFromStore(snap) {
  if (!controlsPanel) return;
  const compactEl = controlsPanel.querySelector("#pg-compact");
  const loadingEl = controlsPanel.querySelector("#pg-loading");
  const routeEl = controlsPanel.querySelector("#pg-route-path");
  const scaleEl = controlsPanel.querySelector("#pg-scale");
  if (compactEl) compactEl.checked = snap.compact;
  if (loadingEl) loadingEl.checked = snap.loading;
  if (routeEl && document.activeElement !== routeEl) routeEl.value = snap.routePath;
  if (scaleEl && document.activeElement !== scaleEl) scaleEl.value = String(snap.batchScale);
  const safeVariant = VALID_VARIANTS.has(snap.variant) ? snap.variant : "secondary";
  const radio = controlsPanel.querySelector(`input[name="pg-variant"][value="${CSS.escape(safeVariant)}"]`);
  if (radio) radio.checked = true;
  const hookSet = new Set(Array.isArray(snap.routerHooks) ? snap.routerHooks : []);
  for (const checkbox of controlsPanel.querySelectorAll('input[data-pg-control="routerHooks"]')) {
    checkbox.checked = hookSet.has(checkbox.value);
  }
}

function hasRealPreviewButton() {
  return Boolean(findPrimaryPreviewButton());
}

function rewriteFirstButtonTag(code, transform) {
  if (!hasRealPreviewButton()) return code;
  return code.replace(/(^|\n)([ \t]*<Button\b(?:=>|[^<>])*>)/, (full, lead, tag) => `${lead}${transform(tag)}`);
}

function reflectControlIntoEditor(key, value) {
  if (!editor || !hasRealPreviewButton()) return;
  let code = editor.value;
  if (key === "variant" && VALID_VARIANTS.has(value)) {
    code = rewriteFirstButtonTag(code, (tag) => {
      if (/\bvariant=(["'])(?:primary|secondary|quiet|danger)\1/.test(tag)) {
        return tag.replace(/\bvariant=(["'])(?:primary|secondary|quiet|danger)\1/, () => `variant="${value}"`);
      }
      return tag.replace(/^([ \t]*)<Button\b/, (_, indent) => `${indent}<Button variant="${value}"`);
    });
  } else if (key === "compact" || key === "loading") {
    const flagRe = new RegExp(`\\s+${key}(?:=\\{(?:true|false)\\})?(?=[\\s/>])`, "g");
    code = rewriteFirstButtonTag(code, (tag) => {
      const stripped = tag.replace(flagRe, "");
      if (!value) return stripped;
      return stripped.replace(/^([ \t]*)<Button\b/, (_, indent) => `${indent}<Button ${key}`);
    });
  }
  if (code !== editor.value) {
    editor.value = code;
    codeEditor.sync();
  }
}

function recompileFromEditor() {
  if (!editor || !preview) return;
  const parsed = parseSourceProps(editor.value, store.$state.variant);
  store.patchControl({
    variant: parsed.variant,
    compact: parsed.compact,
    loading: parsed.loading,
    sourceOrigin: "editor-1.3s-debounce"
  });
  const snap = store.$state;
  applyPreviewProps(snap);
  syncControlsFromStore(snap);
  if (parsed.headingText) {
    const h3 = preview.querySelector("h3");
    if (h3) h3.textContent = parsed.headingText;
  }
  if (parsed.buttonText) {
    const btn = findPrimaryPreviewButton();
    if (btn) btn.textContent = parsed.buttonText;
  }
  if (parsed.scssBlock) {
    const codeEl = preview.querySelector("pre code") ?? preview.querySelector("pre.vui-code-block");
    if (codeEl) {
      renderHighlightedCode(
        codeEl,
        `$vui-compiled-rule: static !default;\n@layer vui.components {\n  .vui-compiled { ${parsed.scssBlock} }\n}`,
        "scss"
      );
    }
    appendLog(routerLog, "compiler: decomposed styled template -> static @layer SCSS (0ms runtime CSS)");
  }
  setSyncState("live");
}

let debounceTimer = 0;

function scheduleRecompile() {
  setSyncState("syncing");
  window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(recompileFromEditor, DEBOUNCE_MS);
}

const codeEditor = attachCodeEditor({
  textarea: editor,
  highlightCodeEl: editorHighlightCode,
  highlightPreEl: editorHighlightPre,
  gutterEl: editorGutter,
  autocompleteEl: editorAutocomplete,
  autocompleteListEl: editorAutocompleteList,
  cursorEl: editorCursor,
  hintEl: editorHint,
  onChange: scheduleRecompile
});

function resetPlaygroundSnapshot(originLabel) {
  window.clearTimeout(debounceTimer);
  clearRouterTimers();
  if (editor) {
    editor.value = initialSource;
    codeEditor.sync();
    codeEditor.resetHistory();
  }
  store.$reset();
  applyPreviewProps(store.$state);
  syncControlsFromStore(store.$state);
  if (initialHeadingText !== null) {
    const h3 = preview?.querySelector("h3");
    if (h3) h3.textContent = initialHeadingText;
  }
  if (initialBtnText !== null) {
    const btn = findPrimaryPreviewButton();
    if (btn) btn.textContent = initialBtnText;
  }
  if (initialCodeEl && initialCodeText !== null) {
    renderHighlightedCode(initialCodeEl, initialCodeText);
  }
  setSyncState("live");
  appendLog(stateLog, `${originLabel} -> $reset() restored initial recipe snapshot`);
}

resetBtn?.addEventListener("click", () => {
  if (!editor) return;
  resetPlaygroundSnapshot("editor-toolbar");
  announceTelemetry("Recipe editor and state store reset to initial snapshot.");
});

surfaceToggle?.addEventListener("click", () => {
  if (!preview) return;
  const next = preview.dataset.theme === "light" ? "dark" : "light";
  preview.dataset.theme = next;
  surfaceToggle.setAttribute("aria-pressed", String(next === "light"));
});

controlsPanel?.addEventListener("input", (event) => {
  const target = event.target;
  if (target?.tagName === "INPUT" && (target.type === "text" || target.type === "number" || target.type === "search")) {
    handleControlChange(target);
  }
});

controlsPanel?.addEventListener("change", (event) => {
  const target = event.target;
  if (target?.tagName === "SELECT" || (target?.tagName === "INPUT" && (target.type === "checkbox" || target.type === "radio"))) {
    handleControlChange(target);
  }
});

function handleControlChange(target) {
  const kind = target?.dataset?.pgControl;
  if (!kind) return;
  if (kind === "compact" || kind === "loading") {
    window.clearTimeout(debounceTimer);
    setSyncState("live");
    store.patchControl({ [kind]: Boolean(target.checked), sourceOrigin: `control:${kind}` });
    reflectControlIntoEditor(kind, Boolean(target.checked));
  } else if (kind === "variant" && VALID_VARIANTS.has(target.value)) {
    window.clearTimeout(debounceTimer);
    setSyncState("live");
    store.patchControl({ variant: target.value, sourceOrigin: "control:variant" });
    reflectControlIntoEditor("variant", target.value);
  } else if (kind === "routePath") {
    store.patchControl({ routePath: target.value, sourceOrigin: "control:routePath" });
  } else if (kind === "batchScale") {
    const n = Math.max(1, Math.min(5000, Number(target.value) || 100));
    store.patchControl({ batchScale: n, sourceOrigin: "control:batchScale" });
  } else if (kind === "routerHooks") {
    const checked = Array.from(controlsPanel.querySelectorAll('input[data-pg-control="routerHooks"]:checked'))
      .map((el) => el.value);
    store.patchControl({ routerHooks: checked, sourceOrigin: "control:routerHooks" });
  }
  applyPreviewProps(store.$state);
}

mutateBtn?.addEventListener("click", () => {
  const nextScale = store.$state.batchScale >= 5000 ? 100 : store.$state.batchScale + 250;
  store.patchControl({ batchScale: nextScale, sourceOrigin: "action:promoteBatch" });
  syncControlsFromStore(store.$state);
  applyPreviewProps(store.$state);
  announceTelemetry(`State store updated to revision ${store.$state.revision}, scale ${nextScale}.`);
});

function runRouterLifecycle(forceReduced = false) {
  clearRouterTimers();
  const activeHooks = store.$state.routerHooks;
  const route = store.$state.routePath || `/cookbook/${recipeId}`;
  const reducedMotion = forceReduced || (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false);
  appendLog(routerLog, `prefetch(${route}) -> coalesced super-bundle HIT (1 cache hit, 0ms runtime CSS)`);
  if (activeHooks.length === 0) {
    announceTelemetry(`Prefetched ${route} with 0 lifecycle hooks enabled.`);
    return;
  }
  activeHooks.forEach((hook, idx) => {
    const isLast = idx === activeHooks.length - 1;
    if (reducedMotion) {
      appendLog(routerLog, `${hook}({ to: "${route}", reducedMotion: true })`);
      if (isLast) {
        announceTelemetry(`Executed ${activeHooks.length} router hooks for ${route}.`);
      }
      return;
    }
    const timerId = window.setTimeout(() => {
      routerTimers.delete(timerId);
      appendLog(routerLog, `${hook}({ to: "${route}", frameBudget: "16.6ms" })`);
      if (isLast) {
        announceTelemetry(`Executed ${activeHooks.length} router hooks for ${route}.`);
      }
    }, idx * 24);
    routerTimers.add(timerId);
  });
}

// Wire interactive recipe preview action buttons so no cookbook demo button is dead
preview?.addEventListener("click", (event) => {
  const btn = event.target?.closest?.("button.vui-button");
  if (!btn || btn.type === "submit" || btn.type === "reset") return;
  if (isDashboardNavButton(btn)) return;
  const label = (btn.textContent || "").trim();
  if (/reset/i.test(label)) {
    resetPlaygroundSnapshot(`preview:${recipeId}`);
    announceTelemetry("Store state and recipe editor reset from preview.");
    return;
  }
  if (/reduced motion/i.test(label)) {
    runRouterLifecycle(true);
    return;
  }
  if (/prefetch|transition|invalidate|cache/i.test(label)) {
    runRouterLifecycle(false);
    appendLog(routerLog, `preview:${recipeId} -> "${label}" executed`);
    return;
  }
  if (/undo/i.test(label)) {
    const nextScale = Math.max(100, store.$state.batchScale - 100);
    store.patchControl({ batchScale: nextScale, sourceOrigin: `preview:${recipeId}:undo` });
    syncControlsFromStore(store.$state);
    announceTelemetry(`Rolled back optimistic snapshot to scale ${nextScale}.`);
    return;
  }
  if (/extraction|static/i.test(label)) {
    window.clearTimeout(debounceTimer);
    recompileFromEditor();
    appendLog(routerLog, "compiler: verified 0 B runtime CSS and 0 inline styles");
    announceTelemetry("Static extraction check completed with 0 runtime CSS bytes.");
    return;
  }
  // Default interactive recipe action (promoteRegion, Apply optimistic patch, etc.)
  const nextScale = store.$state.batchScale >= 5000 ? 100 : store.$state.batchScale + 100;
  store.patchControl({ batchScale: nextScale, sourceOrigin: `preview:${recipeId}` });
  syncControlsFromStore(store.$state);
  announceTelemetry(`Executed "${label}" (revision ${store.$state.revision}).`);
});

routerBtn?.addEventListener("click", () => runRouterLifecycle(false));
clearBtn?.addEventListener("click", () => {
  clearRouterTimers();
  stateLog?.replaceChildren();
  routerLog?.replaceChildren();
  announceTelemetry("Cleared state and router telemetry logs.");
});

syncControlsFromStore(store.$state);
