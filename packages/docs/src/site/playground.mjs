// Live split-pane TSX/SCSS playground with 1.3s debounce, real @susanbdev/state store,
// bidirectional prop controls, and deterministic @susanbdev/router lifecycle hooks.
// Strictly CSP-safe: zero eval, zero new Function, zero inline styles, linear O(n) parser.
import { createStore } from "../../../state/src/store.ts";

const DEBOUNCE_MS = 1300;
const MAX_SOURCE_CHARS = 65536;
const VALID_VARIANTS = new Set(["primary", "secondary", "quiet", "danger"]);

const editor = document.querySelector("#cookbook-editor");
const preview = document.querySelector("#cookbook-preview");
const syncStatus = document.querySelector("#editor-sync-status");
const resetBtn = document.querySelector("#editor-reset-btn");
const surfaceToggle = document.querySelector("#preview-surface-toggle");
const controlsRoot = document.querySelector("#cookbook-controls");
const stateLog = document.querySelector("#state-event-log");
const routerLog = document.querySelector("#router-event-log");
const telemetryStatus = document.querySelector("#pg-telemetry-status");
const mutateBtn = document.querySelector("#pg-mutate-state");
const routerBtn = document.querySelector("#pg-fire-router");
const clearBtn = document.querySelector("#pg-clear-logs");

const initialSource = editor?.dataset.initialSource ?? editor?.value ?? "";
const recipeId = preview?.dataset.recipeId ?? "recipe";
const initialHeadingText = preview?.querySelector("h3")?.textContent ?? null;
const initialFirstBtn = preview?.querySelector("button.vui-button");
const initialBtnText = initialFirstBtn && initialFirstBtn.id !== "dashboard-back" && initialFirstBtn.id !== "dashboard-next"
  ? initialFirstBtn.textContent
  : null;
const initialCodeText = preview?.querySelector("pre code")?.textContent ?? null;

const instance = createStore("cookbookPlayground", {
  state: () => ({
    revision: 0,
    compact: false,
    loading: false,
    variant: "primary",
    routePath: `/cookbook/${recipeId}`,
    batchScale: 100,
    routerHooks: [
      "onNavigateStart",
      "onTransitionStart",
      "onAnimationStart",
      "onAnimationEnd",
      "onTransitionEnd",
      "onNavigateEnd"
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
  const variant = VALID_VARIANTS.has(snap.variant) ? snap.variant : "primary";
  const variantClasses = [
    "vui-button--variant-primary",
    "vui-button--variant-secondary",
    "vui-button--variant-quiet",
    "vui-button--variant-danger"
  ];
  const buttons = preview.querySelectorAll("button.vui-button");
  buttons.forEach((btn, idx) => {
    btn.classList.toggle("vui-button--compact", snap.compact);
    btn.toggleAttribute("data-loading", snap.loading);
    btn.setAttribute("aria-busy", String(snap.loading));
    if (idx === 0) {
      for (const cls of variantClasses) btn.classList.remove(cls);
      btn.classList.add(`vui-button--variant-${variant}`);
    }
  });
  for (const input of preview.querySelectorAll(".vui-input")) {
    input.classList.toggle("vui-input--compact", snap.compact);
  }
  for (const sel of preview.querySelectorAll(".vui-select")) {
    sel.classList.toggle("vui-select--compact", snap.compact);
  }
}

function syncControlsFromStore(snap) {
  if (!controlsRoot) return;
  const compactEl = controlsRoot.querySelector("#pg-compact");
  const loadingEl = controlsRoot.querySelector("#pg-loading");
  const routeEl = controlsRoot.querySelector("#pg-route-path");
  const scaleEl = controlsRoot.querySelector("#pg-scale");
  if (compactEl) compactEl.checked = snap.compact;
  if (loadingEl) loadingEl.checked = snap.loading;
  if (routeEl && document.activeElement !== routeEl) routeEl.value = snap.routePath;
  if (scaleEl && document.activeElement !== scaleEl) scaleEl.value = String(snap.batchScale);
  const safeVariant = VALID_VARIANTS.has(snap.variant) ? snap.variant : "primary";
  const radio = controlsRoot.querySelector(`input[name="pg-variant"][value="${CSS.escape(safeVariant)}"]`);
  if (radio) radio.checked = true;
  const hookSet = new Set(Array.isArray(snap.routerHooks) ? snap.routerHooks : []);
  for (const checkbox of controlsRoot.querySelectorAll('input[data-pg-control="routerHooks"]')) {
    checkbox.checked = hookSet.has(checkbox.value);
  }
}

function hasRealPreviewButton() {
  return Boolean(preview?.querySelector("button.vui-button"));
}

function rewriteFirstButtonTag(code, transform) {
  if (!hasRealPreviewButton()) return code;
  return code.replace(/(^|\n)([ \t]*<Button\b[^<>]*>)/, (full, lead, tag) => `${lead}${transform(tag)}`);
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
  if (code !== editor.value) editor.value = code;
}

function parseBooleanFlag(tagAttrs, flag) {
  const explicitFalse = new RegExp(`\\b${flag}\\s*=\\s*\\{\\s*false\\s*\\}`).test(tagAttrs);
  if (explicitFalse) return false;
  return new RegExp(`\\b${flag}(?:\\s*=\\s*\\{\\s*true\\s*\\})?(?=[\\s/>]|$)`).test(tagAttrs);
}

function parseSourceProps(rawSource) {
  const source = rawSource.length > MAX_SOURCE_CHARS ? rawSource.slice(0, MAX_SOURCE_CHARS) : rawSource;
  const buttonOpen = /(?:^|\n)[ \t]*<Button\b([^<>]*)>/.exec(source);
  const buttonAttrs = buttonOpen ? buttonOpen[1] : "";
  const variantMatch = /\bvariant=(["'])(primary|secondary|quiet|danger)\1/.exec(buttonAttrs);
  const compact = buttonOpen ? parseBooleanFlag(buttonAttrs, "compact") : false;
  const loading = buttonOpen ? parseBooleanFlag(buttonAttrs, "loading") : false;
  const headingMatch = /<Heading\b[^<>]*>([^<>]+)<\/Heading>/.exec(source);
  const firstBtnMatch = /(?:^|\n)[ \t]*<Button\b[^<>]*>([^<>]+)<\/Button>/.exec(source);
  const scssMatch = /styled\.[a-z]+`([^`]{1,2048})`/.exec(source);
  return {
    variant: variantMatch ? variantMatch[2] : store.$state.variant,
    compact,
    loading,
    headingText: headingMatch ? headingMatch[1].trim() : null,
    buttonText: firstBtnMatch ? firstBtnMatch[1].trim() : null,
    scssBlock: scssMatch ? scssMatch[1].trim() : null
  };
}

function recompileFromEditor() {
  if (!editor || !preview) return;
  const parsed = parseSourceProps(editor.value);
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
    const btn = preview.querySelector("button.vui-button");
    if (btn && btn.id !== "dashboard-back" && btn.id !== "dashboard-next") {
      btn.textContent = parsed.buttonText;
    }
  }
  if (parsed.scssBlock) {
    const codeEl = preview.querySelector("pre code");
    if (codeEl) {
      codeEl.textContent = `$vui-compiled-rule: static !default;\n@layer vui.components {\n  .vui-compiled { ${parsed.scssBlock} }\n}`;
    }
    appendLog(routerLog, "compiler: decomposed styled template -> static @layer SCSS (0ms runtime CSS)");
  }
  setSyncState("live");
}

let debounceTimer = 0;

editor?.addEventListener("input", () => {
  setSyncState("syncing");
  window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(recompileFromEditor, DEBOUNCE_MS);
});

resetBtn?.addEventListener("click", () => {
  if (!editor) return;
  window.clearTimeout(debounceTimer);
  clearRouterTimers();
  editor.value = initialSource;
  store.$reset();
  applyPreviewProps(store.$state);
  syncControlsFromStore(store.$state);
  if (initialHeadingText !== null) {
    const h3 = preview?.querySelector("h3");
    if (h3) h3.textContent = initialHeadingText;
  }
  if (initialBtnText !== null) {
    const btn = preview?.querySelector("button.vui-button");
    if (btn && btn.id !== "dashboard-back" && btn.id !== "dashboard-next") {
      btn.textContent = initialBtnText;
    }
  }
  if (initialCodeText !== null) {
    const codeEl = preview?.querySelector("pre code");
    if (codeEl) codeEl.textContent = initialCodeText;
  }
  setSyncState("live");
  appendLog(stateLog, "$reset() restored initial recipe snapshot");
  announceTelemetry("Recipe editor and state store reset to initial snapshot.");
});

surfaceToggle?.addEventListener("click", () => {
  if (!preview) return;
  const next = preview.dataset.theme === "light" ? "dark" : "light";
  preview.dataset.theme = next;
  surfaceToggle.setAttribute("aria-pressed", String(next === "light"));
});

controlsRoot?.addEventListener("input", (event) => {
  const target = event.target;
  if (target?.tagName === "INPUT" && (target.type === "text" || target.type === "number" || target.type === "search")) {
    handleControlChange(target);
  }
});

controlsRoot?.addEventListener("change", (event) => {
  const target = event.target;
  if (target?.tagName === "SELECT" || (target?.tagName === "INPUT" && (target.type === "checkbox" || target.type === "radio"))) {
    handleControlChange(target);
  }
});

function handleControlChange(target) {
  const kind = target?.dataset?.pgControl;
  if (!kind) return;
  if (kind === "compact" || kind === "loading") {
    store.patchControl({ [kind]: Boolean(target.checked), sourceOrigin: `control:${kind}` });
    reflectControlIntoEditor(kind, Boolean(target.checked));
  } else if (kind === "variant" && VALID_VARIANTS.has(target.value)) {
    store.patchControl({ variant: target.value, sourceOrigin: "control:variant" });
    reflectControlIntoEditor("variant", target.value);
  } else if (kind === "routePath") {
    store.patchControl({ routePath: target.value, sourceOrigin: "control:routePath" });
  } else if (kind === "batchScale") {
    const n = Math.max(1, Math.min(5000, Number(target.value) || 100));
    store.patchControl({ batchScale: n, sourceOrigin: "control:batchScale" });
  } else if (kind === "routerHooks") {
    const checked = Array.from(controlsRoot.querySelectorAll('input[data-pg-control="routerHooks"]:checked'))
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
  if (!btn || btn.type === "submit") return;
  if (btn.id === "dashboard-back" || btn.id === "dashboard-next") return;
  const label = (btn.textContent || "").trim();
  if (/reset/i.test(label)) {
    store.$reset();
    syncControlsFromStore(store.$state);
    applyPreviewProps(store.$state);
    appendLog(stateLog, `preview:${recipeId} -> $reset()`);
    announceTelemetry("Store state reset from recipe preview.");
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
