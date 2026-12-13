// Interactive prop knobs, surface toggle, dialog trigger, and copy-import handler for /docs/reference/*.html.
// Strictly CSP-safe: zero inline styles, zero eval.

const stageSurface = document.querySelector("#ref-stage-surface");
const stageToggle = document.querySelector("#ref-surface-toggle");
const liveWrap = document.querySelector("#ref-live-target");
const knobsRoot = document.querySelector("#ref-knobs");
const readout = document.querySelector("#ref-state-readout");
const copyBtn = document.querySelector("#ref-copy-import");

stageToggle?.addEventListener("click", () => {
  if (!stageSurface) return;
  const next = stageSurface.dataset.theme === "light" ? "dark" : "light";
  stageSurface.dataset.theme = next;
  stageToggle.setAttribute("aria-pressed", String(next === "light"));
  stageToggle.textContent = next === "light" ? "Dark stage" : "Light stage";
});

copyBtn?.addEventListener("click", async () => {
  const text = copyBtn.dataset.copyText ?? "";
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    }
    copyBtn.textContent = "Copied";
    window.setTimeout(() => { copyBtn.textContent = "Copy imports"; }, 1800);
  } catch {
    copyBtn.textContent = "Select snippet";
  }
});

// Wire interactive Dialog/Inspector demos if present on the reference page.
const openDialogBtn = document.querySelector("#ref-open-dialog");
const closeDialogBtn = document.querySelector("#ref-close-dialog");
const dialogEl = document.querySelector("#ref-dialog-el");
openDialogBtn?.addEventListener("click", () => {
  if (dialogEl && typeof dialogEl.showModal === "function" && !dialogEl.open) dialogEl.showModal();
});
closeDialogBtn?.addEventListener("click", () => {
  if (dialogEl?.open) dialogEl.close();
});

if (knobsRoot && liveWrap) {
  const config = JSON.parse(knobsRoot.dataset.knobs || "{}");
  const rootClass = config.rootClass || liveWrap.dataset.rootClass || "";
  const knobs = Array.isArray(config.knobs) ? config.knobs : [];
  const knobByName = new Map(knobs.map((k) => [k.name, k]));
  const target = liveWrap.querySelector(`.${CSS.escape(rootClass)}`) || liveWrap.firstElementChild;

  const allModifierClasses = new Set();
  for (const knob of knobs) {
    for (const cls of Object.values(knob.classMap || {})) {
      if (cls) allModifierClasses.add(cls);
    }
  }

  function readKnobState() {
    const state = {};
    for (const knob of knobs) {
      if (knob.kind === "boolean") {
        const el = knobsRoot.querySelector(`[data-knob-name="${knob.name}"]`);
        state[knob.name] = Boolean(el?.checked);
      } else if (knob.kind === "oneOf") {
        const checked = knobsRoot.querySelector(`input[type="radio"][data-knob-name="${knob.name}"]:checked`);
        state[knob.name] = checked ? checked.value : knob.defaultValue;
      } else if (knob.kind === "many") {
        const checked = Array.from(knobsRoot.querySelectorAll(`input[type="checkbox"][data-knob-name="${knob.name}"]:checked`));
        state[knob.name] = checked.map((c) => c.value);
      } else if (knob.kind === "number") {
        const el = knobsRoot.querySelector(`[data-knob-name="${knob.name}"]`);
        state[knob.name] = Number(el?.value ?? knob.defaultValue);
      } else {
        const el = knobsRoot.querySelector(`[data-knob-name="${knob.name}"]`);
        state[knob.name] = el?.value ?? knob.defaultValue ?? "";
      }
    }
    return state;
  }

  function applyKnobState() {
    if (!target) return;
    const state = readKnobState();
    for (const cls of allModifierClasses) target.classList.remove(cls);

    const jsxParts = [];
    for (const [name, value] of Object.entries(state)) {
      const knob = knobByName.get(name);
      if (!knob) continue;
      if (knob.isTextContent) {
        if (typeof value === "string" && value.trim() !== "") {
          target.textContent = value;
        }
        continue;
      }
      if (knob.kind === "boolean") {
        if (value) {
          jsxParts.push(name);
          const mapped = knob.classMap?.true;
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
        const mapped = knob.classMap?.[strVal];
        if (mapped) target.classList.add(mapped);
      } else if (knob.kind === "many") {
        jsxParts.push(`${name}={${JSON.stringify(value)}}`);
      } else if (knob.kind === "number") {
        jsxParts.push(`${name}={${value}}`);
        const mapped = knob.classMap?.[String(value)];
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

  knobsRoot.addEventListener("input", applyKnobState);
  knobsRoot.addEventListener("change", applyKnobState);
  applyKnobState();
}
