// Interactive prop knobs, surface toggle, dialog trigger, and copy-import handler for /docs/reference/*.html.
// Strictly CSP-safe: zero inline styles, zero eval, escaped selectors, prototype-safe lookups.

const SAFE_CLASS = /^[A-Za-z0-9_-]+$/;
const stageSurface = document.querySelector("#ref-stage-surface");
const stageToggle = document.querySelector("#ref-surface-toggle");
const liveWrap = document.querySelector("#ref-live-target");
const knobsPanel = document.querySelector("#ref-knobs");
const readout = document.querySelector("#ref-state-readout");
const copyBtn = document.querySelector("#ref-copy-import");
const copyStatus = document.querySelector("#ref-copy-status");

stageToggle?.addEventListener("click", () => {
  if (!stageSurface) return;
  const next = stageSurface.dataset.theme === "light" ? "dark" : "light";
  stageSurface.dataset.theme = next;
  stageToggle.setAttribute("aria-pressed", String(next === "light"));
});

let copyResetTimer = 0;
copyBtn?.addEventListener("click", async () => {
  const text = copyBtn.dataset.copyText ?? "";
  window.clearTimeout(copyResetTimer);
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      throw new Error("Clipboard unavailable");
    }
    await navigator.clipboard.writeText(text);
    copyBtn.textContent = "Copied";
    if (copyStatus) copyStatus.textContent = "Import snippet copied to clipboard.";
  } catch {
    copyBtn.textContent = "Copy unavailable";
    if (copyStatus) copyStatus.textContent = "Clipboard copy unavailable.";
  }
  copyResetTimer = window.setTimeout(() => {
    copyBtn.textContent = "Copy imports";
    if (copyStatus) copyStatus.textContent = "";
  }, 1800);
});

const openDialogBtn = document.querySelector("#ref-open-dialog");
const closeDialogBtn = document.querySelector("#ref-close-dialog");
const dialogEl = document.querySelector("#ref-dialog-el");

let syncOpenKnobState = null;

function openPreviewDialog() {
  if (dialogEl && typeof dialogEl.showModal === "function" && !dialogEl.open) {
    dialogEl.showModal();
    if (syncOpenKnobState) syncOpenKnobState(true);
  }
}

function closePreviewDialog() {
  if (dialogEl?.open) dialogEl.close();
}

openDialogBtn?.addEventListener("click", openPreviewDialog);
closeDialogBtn?.addEventListener("click", closePreviewDialog);
dialogEl?.addEventListener("click", (event) => {
  if (event.target !== dialogEl) return;
  if (event.clientX === 0 && event.clientY === 0) return;
  const rect = dialogEl.getBoundingClientRect();
  const outside = event.clientX < rect.left || event.clientX > rect.right
    || event.clientY < rect.top || event.clientY > rect.bottom;
  if (outside && dialogEl.open) dialogEl.close();
});
dialogEl?.addEventListener("close", () => {
  if (syncOpenKnobState) syncOpenKnobState(false);
});

if (knobsPanel && liveWrap) {
  let config = {};
  try {
    config = JSON.parse(knobsPanel.dataset.knobs || "{}");
  } catch {
    config = {};
  }
  const rootClass = typeof config.rootClass === "string" && SAFE_CLASS.test(config.rootClass)
    ? config.rootClass
    : (typeof liveWrap.dataset.rootClass === "string" && SAFE_CLASS.test(liveWrap.dataset.rootClass)
      ? liveWrap.dataset.rootClass
      : "");
  const knobs = Array.isArray(config.knobs) ? config.knobs : [];
  const knobByName = new Map(knobs.filter((k) => k && typeof k.name === "string").map((k) => [k.name, k]));
  const target = (rootClass ? liveWrap.querySelector(`.${CSS.escape(rootClass)}`) : null) || liveWrap.firstElementChild;

  const allModifierClasses = new Set();
  for (const knob of knobs) {
    if (!knob?.classMap || typeof knob.classMap !== "object") continue;
    for (const key of Object.keys(knob.classMap)) {
      const cls = knob.classMap[key];
      if (typeof cls === "string" && SAFE_CLASS.test(cls)) allModifierClasses.add(cls);
    }
  }

  function lookupMappedClass(classMap, key) {
    if (!classMap || typeof classMap !== "object" || !Object.hasOwn(classMap, key)) return null;
    const mapped = classMap[key];
    return typeof mapped === "string" && SAFE_CLASS.test(mapped) ? mapped : null;
  }

  function hydrateInitialKnobs() {
    if (!target) return;
    for (const knob of knobs) {
      const escaped = CSS.escape(knob.name);
      if (knob.kind === "oneOf") {
        let matchedOpt = null;
        let defaultUnmapped = null;
        for (const opt of knob.options ?? []) {
          const mapped = lookupMappedClass(knob.classMap, opt);
          if (mapped && target.classList.contains(mapped)) {
            matchedOpt = opt;
            break;
          }
          if (!mapped && defaultUnmapped === null) defaultUnmapped = opt;
        }
        if (matchedOpt === null && knob.name === "level" && /^H[1-6]$/.test(target.tagName)) {
          matchedOpt = target.tagName.slice(1);
        } else if (matchedOpt === null && knob.name === "mode" && target.hasAttribute("popover")) {
          matchedOpt = target.getAttribute("popover");
        } else if (matchedOpt === null && defaultUnmapped !== null) {
          matchedOpt = defaultUnmapped;
        }
        if (matchedOpt !== null) {
          const radio = knobsPanel.querySelector(
            `input[type="radio"][data-knob-name="${escaped}"][value="${CSS.escape(String(matchedOpt))}"]`
          );
          if (radio) radio.checked = true;
        }
      } else if (knob.kind === "number") {
        const el = knobsPanel.querySelector(`[data-knob-name="${escaped}"]`);
        if (!el) continue;
        let matchedNum = null;
        if (knob.classMap && typeof knob.classMap === "object") {
          for (const key of Object.keys(knob.classMap)) {
            const mapped = lookupMappedClass(knob.classMap, key);
            if (mapped && target.classList.contains(mapped)) {
              matchedNum = key;
              break;
            }
          }
        }
        if (matchedNum === null && knob.name === "level" && target.dataset.level) {
          matchedNum = target.dataset.level;
        }
        if (matchedNum !== null) el.value = String(matchedNum);
      } else if (knob.kind === "boolean") {
        const el = knobsPanel.querySelector(`[data-knob-name="${escaped}"]`);
        if (!el) continue;
        const mapped = lookupMappedClass(knob.classMap, "true");
        let active = false;
        if (mapped) {
          active = target.classList.contains(mapped);
        } else if (knob.name === "loading") {
          active = target.hasAttribute("data-loading") || target.getAttribute("aria-busy") === "true";
        } else if (knob.name === "invalid") {
          active = target.getAttribute("aria-invalid") === "true";
        } else if (knob.name === "disabled") {
          active = Boolean(target.disabled) || target.getAttribute("aria-disabled") === "true";
        } else if (knob.name === "open") {
          if (target.tagName === "DIALOG") active = Boolean(target.open);
          else if (target.classList.contains("vui-tooltip")) active = !target.hidden;
          else active = target.getAttribute("data-open") === "true";
        } else if (knob.name === "active") {
          active = target.getAttribute("aria-selected") === "true" || target.getAttribute("aria-checked") === "true";
        } else if (knob.name === "selected") {
          active = target.getAttribute("aria-selected") === "true";
        } else if (knob.name === "highlighted") {
          active = target.getAttribute("data-highlighted") === "true";
        } else if (knob.name === "excluded") {
          active = target.getAttribute("data-excluded") === "true";
        } else if (knob.name === "expanded") {
          active = target.getAttribute("aria-expanded") === "true";
        } else if (knob.name === "current") {
          active = target.hasAttribute("aria-current");
        }
        el.checked = active;
      } else if (knob.isTextContent && target.children.length === 0) {
        const el = knobsPanel.querySelector(`[data-knob-name="${escaped}"]`);
        const liveText = (target.textContent || "").trim();
        if (el && liveText !== "") el.value = liveText;
      }
    }
  }

  function readKnobState() {
    const state = Object.create(null);
    for (const knob of knobs) {
      const escaped = CSS.escape(knob.name);
      if (knob.kind === "boolean") {
        const el = knobsPanel.querySelector(`[data-knob-name="${escaped}"]`);
        state[knob.name] = Boolean(el?.checked);
      } else if (knob.kind === "oneOf") {
        const checked = knobsPanel.querySelector(`input[type="radio"][data-knob-name="${escaped}"]:checked`);
        state[knob.name] = checked ? checked.value : knob.defaultValue;
      } else if (knob.kind === "many") {
        const checked = Array.from(knobsPanel.querySelectorAll(`input[type="checkbox"][data-knob-name="${escaped}"]:checked`));
        state[knob.name] = checked.map((c) => c.value);
      } else if (knob.kind === "number") {
        const el = knobsPanel.querySelector(`[data-knob-name="${escaped}"]`);
        const raw = el?.value?.trim() ?? "";
        const parsed = raw === "" ? Number.NaN : Number(raw);
        state[knob.name] = Number.isFinite(parsed) ? parsed : knob.defaultValue;
      } else {
        const el = knobsPanel.querySelector(`[data-knob-name="${escaped}"]`);
        state[knob.name] = el?.value ?? knob.defaultValue ?? "";
      }
    }
    return state;
  }

  syncOpenKnobState = (isOpen) => {
    const openSwitch = knobsPanel.querySelector('[data-knob-name="open"]');
    if (openSwitch) openSwitch.checked = Boolean(isOpen);
    applyKnobState(false);
  };

  if (target && target.tagName === "DIALOG" && target !== dialogEl) {
    target.addEventListener("close", () => {
      syncOpenKnobState(false);
    });
  }

  function applyKnobState(userEditedLabel = false, isInitial = false) {
    if (!target) return;
    const state = readKnobState();
    if (!isInitial) {
      for (const cls of allModifierClasses) target.classList.remove(cls);
    }

    const jsxParts = [];
    for (const [name, value] of Object.entries(state)) {
      const knob = knobByName.get(name);
      if (!knob) continue;
      if (knob.isTextContent) {
        if (!isInitial && userEditedLabel && typeof value === "string" && value.trim() !== "" && target.children.length === 0) {
          target.textContent = value;
        }
        continue;
      }
      if (knob.kind === "boolean") {
        const mapped = lookupMappedClass(knob.classMap, "true");
        if (value) {
          jsxParts.push(name);
          if (!isInitial && mapped) target.classList.add(mapped);
        }
        if (!isInitial && !mapped) {
          if (name === "loading") {
            target.toggleAttribute("data-loading", Boolean(value));
            target.setAttribute("aria-busy", String(Boolean(value)));
          } else if (name === "invalid") {
            if (value) target.setAttribute("aria-invalid", "true");
            else target.removeAttribute("aria-invalid");
          } else if (name === "disabled") {
            if ("disabled" in target) target.disabled = Boolean(value);
            else target.setAttribute("aria-disabled", String(Boolean(value)));
          } else if (name === "open") {
            if (target.tagName === "DIALOG") {
              if (value && !target.open && typeof target.showModal === "function") target.showModal();
              else if (!value && target.open) target.close();
            } else if (target.classList.contains("vui-tooltip")) {
              target.hidden = !value;
            } else if (target.classList.contains("vui-popover")) {
              if (value) target.setAttribute("data-open", "true");
              else target.removeAttribute("data-open");
            }
          } else if (name === "active") {
            if (target.getAttribute("role") === "radio") {
              target.setAttribute("aria-checked", String(Boolean(value)));
              target.tabIndex = value ? 0 : -1;
            } else if (target.getAttribute("role") === "tab") {
              target.setAttribute("aria-selected", String(Boolean(value)));
              target.tabIndex = value ? 0 : -1;
            }
          } else if (name === "selected") {
            target.setAttribute("aria-selected", String(Boolean(value)));
          } else if (name === "highlighted") {
            if (value) target.setAttribute("data-highlighted", "true");
            else target.removeAttribute("data-highlighted");
          } else if (name === "excluded") {
            if (value) target.setAttribute("data-excluded", "true");
            else target.removeAttribute("data-excluded");
          } else if (name === "expanded") {
            target.setAttribute("aria-expanded", String(Boolean(value)));
          } else if (name === "current") {
            if (value) target.setAttribute("aria-current", "page");
            else target.removeAttribute("aria-current");
          }
        }
      } else if (knob.kind === "oneOf") {
        const strVal = String(value);
        jsxParts.push(`${name}="${strVal}"`);
        if (!isInitial) {
          const mapped = lookupMappedClass(knob.classMap, strVal);
          if (mapped) target.classList.add(mapped);
          if (name === "mode" && target.hasAttribute("popover") && (strVal === "auto" || strVal === "manual")) {
            target.setAttribute("popover", strVal);
          }
        }
      } else if (knob.kind === "many") {
        jsxParts.push(`${name}={${JSON.stringify(value)}}`);
      } else if (knob.kind === "number") {
        jsxParts.push(`${name}={${value}}`);
        if (!isInitial) {
          const mapped = lookupMappedClass(knob.classMap, String(value));
          if (mapped) target.classList.add(mapped);
        }
      } else if (typeof value === "string" && value !== "") {
        jsxParts.push(`${name}="${value}"`);
      }
    }

    if (readout) {
      const textVal = state.label ? `>${state.label}</${config.component}>` : " />";
      const attrs = jsxParts.length > 0 ? " " + jsxParts.join(" ") : "";
      readout.textContent = `<${config.component}${attrs}${textVal}  // class="${target.className}"`;
    }
  }

  knobsPanel.addEventListener("input", (event) => {
    const t = event.target;
    if (t?.tagName === "INPUT" && (t.type === "text" || t.type === "number" || t.type === "search")) {
      applyKnobState(t.dataset?.knobName === "label", false);
    }
  });
  knobsPanel.addEventListener("change", (event) => {
    const t = event.target;
    if (t?.tagName === "SELECT" || (t?.tagName === "INPUT" && (t.type === "checkbox" || t.type === "radio"))) {
      applyKnobState(false, false);
    }
  });
  hydrateInitialKnobs();
  applyKnobState(false, true);
}
