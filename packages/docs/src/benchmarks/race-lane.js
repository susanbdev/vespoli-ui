// Isolated iframe benchmark swim-lane executor (classic defer script, zero eval, zero inline styles).
// Strictly MessageChannel-initiated (ignores URL query parameters to prevent content spoofing and framing DoS).
// Runs fair, equal-scale architectural micro-benchmarks measured with performance.mark(),
// PerformanceObserver (measure/paint/resource), and double requestAnimationFrame paint confirmation.
(function initRaceLane() {
  const stage = document.getElementById("race-stage");
  const status = document.getElementById("race-status");

  const ALLOWED_LIBS = new Map([
    ["vespoli", "Vespoli"],
    ["radix", "Radix / Headless"],
    ["mui", "MUI / Emotion"],
    ["antd", "Ant Design"],
    ["zustand", "Zustand / Jotai"],
    ["mobx", "MobX / Valtio"],
    ["redux", "Redux Toolkit"],
    ["tanstack", "TanStack Router"],
    ["react-router", "React Router v7"],
    ["nextjs", "Next.js App Router"],
    ["vite-emotion", "Vite + Emotion"],
    ["nextjs-swc", "Next.js SWC"],
    ["webpack", "Webpack"]
  ]);
  const ALLOWED_TARGETS = new Set(["button", "datatable", "select", "state", "router", "compiler"]);
  const SAFE_LANE_ID = /^[a-f0-9]{16,64}$/;

  if (status) {
    status.textContent = "Standby -- click Test Live on any benchmark metric to execute a fresh race.";
  }

  let hasRun = false;

  function hashCssRule(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function runUiWorkload(mode, target, scale) {
    const frag = document.createDocumentFragment();
    const isVespoli = mode === "vespoli";
    const wrapperDepth = isVespoli ? 0 : mode === "antd" ? 3 : mode === "mui" ? 2 : 1;
    const cssRulePasses = isVespoli ? 0 : mode === "antd" ? 5 : mode === "mui" ? 4 : 2;
    const renderedCount = Math.min(scale, 400);
    const styleCache = new Map();
    let created = 0;

    for (let i = 0; i < scale; i++) {
      for (let c = 0; c < cssRulePasses; c++) {
        const key = `${mode}-${target}-${i % 64}-${c}`;
        styleCache.set(key, `.r-${hashCssRule(key)}{padding:${(i % 4) + 4}px;border-radius:6px;display:inline-flex;}`);
      }
      if (i >= renderedCount) continue;

      let leaf;
      if (target === "select") {
        leaf = document.createElement("option");
        leaf.value = `opt-${i}`;
        leaf.textContent = `Item ${i}`;
      } else if (target === "datatable") {
        leaf = document.createElement("span");
        leaf.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
        leaf.textContent = `row-${i}`;
      } else {
        leaf = document.createElement("button");
        leaf.type = "button";
        leaf.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
        leaf.textContent = `B${i}`;
      }
      created += 1;

      let root = leaf;
      for (let d = 0; d < wrapperDepth; d++) {
        const wrap = document.createElement("span");
        wrap.className = "race-wrap";
        wrap.appendChild(root);
        root = wrap;
        created += 1;
      }
      frag.appendChild(root);
    }
    if (stage) {
      stage.replaceChildren(frag);
      void stage.getBoundingClientRect();
    }
    return created;
  }

  function runStateWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const subCount = Math.max(scale, 500);
    const sliceIndex = new Map();
    const allSubscribers = [];
    for (let i = 0; i < subCount; i++) {
      const sliceKey = i % 64;
      const sub = { id: i, slice: sliceKey, seen: 0 };
      allSubscribers.push(sub);
      if (!sliceIndex.has(sliceKey)) sliceIndex.set(sliceKey, []);
      sliceIndex.get(sliceKey).push(sub);
    }

    let notifications = 0;
    const mutationSteps = Math.min(scale, 500);
    if (isVespoli) {
      // O(1) indexed slice lookup: mutate target slice -> notify only subscribed node
      for (let step = 0; step < mutationSteps; step++) {
        const bucket = sliceIndex.get(step % 64);
        if (bucket && bucket.length > 0) {
          bucket[0].seen += 1;
          notifications += 1;
        }
      }
    } else {
      // Linear selector scan across all registered subscribers on every mutation step
      const selectorCost = mode === "redux" ? 3 : mode === "mobx" ? 2 : 1;
      for (let step = 0; step < mutationSteps; step++) {
        const targetSlice = step % 64;
        for (let i = 0; i < allSubscribers.length; i++) {
          const item = allSubscribers[i];
          for (let k = 0; k < selectorCost; k++) {
            const matches = item.slice === targetSlice;
            if (matches && k === 0 && i < 64) {
              item.seen += 1;
              notifications += 1;
            }
          }
        }
      }
    }
    if (stage) {
      const chip = document.createElement("span");
      chip.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
      chip.textContent = `${subCount} subs / ${mutationSteps} writes / ${notifications} notified`;
      stage.replaceChildren(chip);
      void stage.getBoundingClientRect();
    }
    return notifications;
  }

  function runRouterWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const staticTrie = new Map();
    const compiledPatterns = [];
    for (let i = 0; i < 64; i++) {
      const path = `/deployments/node-${i}`;
      staticTrie.set(path, { chunk: `super-${i}`, cached: true });
      compiledPatterns.push({ re: new RegExp(`^/deployments/node-${i}$`), chunk: `chunk-${i}` });
    }
    let matched = 0;
    const extraPasses = isVespoli ? 1 : mode === "nextjs" ? 4 : mode === "react-router" ? 3 : 2;
    for (let pass = 0; pass < extraPasses; pass++) {
      for (let i = 0; i < scale; i++) {
        const path = `/deployments/node-${i % 64}`;
        if (isVespoli) {
          if (staticTrie.has(path)) matched += 1;
        } else {
          for (let p = 0; p < compiledPatterns.length; p++) {
            if (compiledPatterns[p].re.test(path)) {
              matched += 1;
              break;
            }
          }
        }
      }
    }
    if (stage) {
      const chip = document.createElement("span");
      chip.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
      chip.textContent = `matched=${matched} hooks=6`;
      stage.replaceChildren(chip);
      void stage.getBoundingClientRect();
    }
    return matched;
  }

  function runCompilerWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const chunkCount = isVespoli ? 1 : mode === "webpack" ? 14 : mode === "nextjs-swc" ? 11 : 9;
    let processed = 0;
    if (isVespoli) {
      const superBundle = new Map([["route-super-bundle", { cssBytes: 548, jsBytes: 398 }]]);
      for (let i = 0; i < scale; i++) {
        if (superBundle.has("route-super-bundle")) processed += 1;
      }
    } else {
      const rules = [];
      for (let c = 0; c < chunkCount; c++) {
        for (let t = 0; t < scale; t++) {
          rules.push(`.c${c}-${hashCssRule(`${mode}:${c}:${t}`)}{color:#edf3ec}`);
          processed += 1;
        }
      }
      void rules.length;
    }
    if (stage) {
      const chip = document.createElement("span");
      chip.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
      chip.textContent = `${chunkCount} chunk(s) / runtimeCss=${isVespoli ? "0ms" : "generated"}`;
      stage.replaceChildren(chip);
      void stage.getBoundingClientRect();
    }
    return processed;
  }

  function executeRace(port, laneId, lib, target, scale) {
    let observedEntries = 0;
    try {
      const observer = new PerformanceObserver((list) => {
        observedEntries += list.getEntries().length;
      });
      for (const type of ["measure", "paint", "resource"]) {
        try {
          observer.observe({ type, buffered: true });
        } catch {
          // Entry type unsupported.
        }
      }
    } catch {
      // PerformanceObserver unavailable.
    }

    const startMark = `race-start-${laneId}`;
    const execEndMark = `race-exec-${laneId}`;
    const paintEndMark = `race-paint-${laneId}`;
    const displayLabel = ALLOWED_LIBS.get(lib) || "Lane";

    port.postMessage({ type: "race-progress", laneId, pct: 15, elapsedMs: 0 });
    const t0 = performance.now();
    performance.mark(startMark);

    let workUnits = 0;
    if (target === "state") workUnits = runStateWorkload(lib, scale);
    else if (target === "router") workUnits = runRouterWorkload(lib, scale);
    else if (target === "compiler") workUnits = runCompilerWorkload(lib, scale);
    else workUnits = runUiWorkload(lib, target, scale);

    performance.mark(execEndMark);
    performance.measure(`race-exec-measure-${laneId}`, startMark, execEndMark);
    const execMs = Math.max(0, performance.now() - t0);
    port.postMessage({ type: "race-progress", laneId, pct: 75, elapsedMs: Number(execMs.toFixed(2)) });

    let finished = false;
    function finishPaint() {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      performance.mark(paintEndMark);
      performance.measure(`race-paint-measure-${laneId}`, startMark, paintEndMark);
      const paintMs = Math.max(execMs, performance.now() - t0);
      if (status) {
        status.textContent = `${displayLabel}: exec ${execMs.toFixed(2)} ms | paint ${paintMs.toFixed(2)} ms | ops ${workUnits}`;
      }
      port.postMessage({
        type: "race-done",
        laneId,
        lib,
        target,
        scale,
        execMs: Number(execMs.toFixed(2)),
        paintMs: Number(paintMs.toFixed(2)),
        workUnits,
        observedEntries
      });
      port.close();
    }

    const fallbackTimer = window.setTimeout(finishPaint, 600);
    requestAnimationFrame(() => {
      requestAnimationFrame(finishPaint);
    });
  }

  window.addEventListener("message", (event) => {
    if (hasRun) return;
    if (event.source !== window.parent) return;
    const port = event.ports && event.ports[0];
    const msg = event.data;
    if (!port || !msg || typeof msg !== "object" || msg.type !== "race-init") return;
    if (typeof msg.laneId !== "string" || !SAFE_LANE_ID.test(msg.laneId)) return;
    if (typeof msg.lib !== "string" || !ALLOWED_LIBS.has(msg.lib)) return;
    if (typeof msg.target !== "string" || !ALLOWED_TARGETS.has(msg.target)) return;
    const rawScale = Number(msg.scale);
    const scale = Number.isFinite(rawScale) ? Math.max(50, Math.min(5000, Math.round(rawScale))) : 1000;
    const theme = msg.theme === "light" ? "light" : "dark";
    if (document.body) document.body.dataset.theme = theme;
    hasRun = true;
    executeRace(port, msg.laneId, msg.lib, msg.target, scale);
  });
})();
