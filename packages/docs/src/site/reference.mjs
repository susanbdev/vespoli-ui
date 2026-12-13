// Interactive prop knobs, surface toggle, dialog trigger, and copy-import handler for /docs/reference/*.html.
// Strictly CSP-safe: zero inline styles, zero eval, escaped selectors, prototype-safe lookups.

const SAFE_CLASS = /^[A-Za-z0-9_-]+$/;
const stageSurface = document.querySelector("#ref-stage-surface");
const stageToggle = document.querySelector("#ref-surface-toggle");
const liveWrap = document.querySelector("#ref-live-target");
const knobsRoot = document.querySelector("#ref-knobs");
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

if (knobsRoot && liveWrap) {
  let config = {};
  try {
    config = JSON.parse(knobsRoot.dataset.knobs || "{}");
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

  function readKnobState() {
    const state = Object.create(null);
    for (const knob of knobs) {
      const escaped = CSS.escape(knob.name);
      if (knob.kind === "boolean") {
        const el = knobsRoot.querySelector(`[data-knob-name="${escaped}"]`);
        state[knob.name] = Boolean(el?.checked);
      } else if (knob.kind === "oneOf") {
        const checked = knobsRoot.querySelector(`input[type="radio"][data-knob-name="${escaped}"]:checked`);
        state[knob.name] = checked ? checked.value : knob.defaultValue;
      } else if (knob.kind === "many") {
        const checked = Array.from(knobsRoot.querySelectorAll(`input[type="checkbox"][data-knob-name="${escaped}"]:checked`));
        state[knob.name] = checked.map((c) => c.value);
      } else if (knob.kind === "number") {
        const el = knobsRoot.querySelector(`[data-knob-name="${escaped}"]`);
        state[knob.name] = Number(el?.value ?? knob.defaultValue);
      } else {
        const el = knobsRoot.querySelector(`[data-knob-name="${escaped}"]`);
        state[knob.name] = el?.value ?? knob.defaultValue ?? "";
      }
    }
    return state;
  }

  syncOpenKnobState = (isOpen) => {
    const openSwitch = knobsRoot.querySelector('[data-knob-name="open"]');
    if (openSwitch) openSwitch.checked = Boolean(isOpen);
    applyKnobState(false);
  };

  if (target && target.tagName === "DIALOG" && target !== dialogEl) {
    target.addEventListener("close", () => {
      syncOpenKnobState(false);
    });
  }

  function applyKnobState(userEditedLabel = false) {
    if (!target) return;
    const state = readKnobState();
    for (const cls of allModifierClasses) target.classList.remove(cls);

    const jsxParts = [];
    for (const [name, value] of Object.entries(state)) {
      const knob = knobByName.get(name);
      if (!knob) continue;
      if (knob.isTextContent) {
        if (userEditedLabel && typeof value === "string" && value.trim() !== "" && target.children.length === 0) {
          target.textContent = value;
        }
        continue;
      }
      if (knob.kind === "boolean") {
        if (value) {
          jsxParts.push(name);
          const mapped = lookupMappedClass(knob.classMap, "true");
          if (mapped) target.classList.add(mapped);
        }
        if (name === "loading") {
          target.toggleAttribute("data-loading", Boolean(value));
          target.setAttribute("aria-busy", String(Boolean(value)));
        } else if (name === "invalid") {
          target.setAttribute("aria-invalid", String(Boolean(value)));
        } else if (name === "disabled" && "disabled" in target) {
          target.disabled = Boolean(value);
        } else if (name === "open" && target.tagName === "DIALOG") {
          if (value && !target.open && typeof target.showModal === "function") target.showModal();
          else if (!value && target.open) target.close();
        }
      } else if (knob.kind === "oneOf") {
        const strVal = String(value);
        jsxParts.push(`${name}="${strVal}"`);
        const mapped = lookupMappedClass(knob.classMap, strVal);
        if (mapped) target.classList.add(mapped);
      } else if (knob.kind === "many") {
        jsxParts.push(`${name}={${JSON.stringify(value)}}`);
      } else if (knob.kind === "number") {
        jsxParts.push(`${name}={${value}}`);
        const mapped = lookupMappedClass(knob.classMap, String(value));
        if (mapped) target.classList.add(mapped);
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

  knobsRoot.addEventListener("input", (event) => {
    const t = event.target;
    if (t?.tagName === "INPUT" && (t.type === "text" || t.type === "number" || t.type === "search")) {
      applyKnobState(t.dataset?.knobName === "label");
    }
  });
  knobsRoot.addEventListener("change", (event) => {
    const t = event.target;
    if (t?.tagName === "SELECT" || (t?.tagName === "INPUT" && (t.type === "checkbox" || t.type === "radio"))) {
      applyKnobState(false);
    }
  });
  applyKnobState(false);
}
