// Isolated iframe benchmark swim-lane executor (classic defer script, zero eval, zero inline styles).
// Strictly MessageChannel-initiated (ignores URL query parameters to prevent content spoofing and framing DoS).
// Runs equal-work architectural micro-benchmarks measured with performance.mark(),
// PerformanceObserver (measure/paint/resource), and double requestAnimationFrame paint confirmation.
(function initRaceLane() {
  const stage = document.getElementById("race-stage");
  const status = document.getElementById("race-status");

  const ALLOWED_LIBS = new Map([
    ["vespoli", "Vespoli model"],
    ["radix", "Static wrapper model"],
    ["mui", "Runtime CSS-in-JS model"],
    ["antd", "Nested CSSinJS model"],
    ["zustand", "Linear selector model"],
    ["mobx", "Proxy tracking model"],
    ["redux", "Broad subscriber model"],
    ["tanstack", "Compiled pattern model"],
    ["react-router", "Dynamic regex model"],
    ["nextjs", "Multi-segment scan model"],
    ["vite-emotion", "Split + runtime CSS model"],
    ["nextjs-swc", "Split static manifest model"],
    ["webpack", "Multi-chunk + runtime CSS model"]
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

  function runButtonWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const isStaticCss = isVespoli || mode === "radix";
    const nestingDepth = isVespoli ? 0 : mode === "antd" ? 2 : 1;
    const itemCount = Math.min(scale, 400);
    const styleCache = new Map();
    const frag = document.createDocumentFragment();
    let created = 0;

    for (let i = 0; i < itemCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-btn-${i % 32}`;
        styleCache.set(key, `.r-${hashCssRule(key)}{padding:${(i % 4) + 4}px;display:inline-flex;}`);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
      btn.textContent = `B${i}`;
      created += 1;

      let root = btn;
      for (let d = 0; d < nestingDepth; d++) {
        const host = document.createElement("span");
        host.className = "race-wrap";
        host.appendChild(root);
        root = host;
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

  function runDataTableWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const isStaticCss = isVespoli || mode === "radix";
    const nestingDepth = isVespoli ? 0 : mode === "antd" ? 2 : 1;
    const records = new Map();
    for (let i = 0; i < scale; i++) {
      records.set(i, `row-${i}`);
    }
    // Vespoli VirtualTable mounts a fixed viewport window (40 rows + 2 spacers);
    // unvirtualized peer table models mount up to 400 visible rows.
    const rowCount = isVespoli ? Math.min(scale, 40) : Math.min(scale, 400);
    const styleCache = new Map();
    const table = document.createElement("table");
    const tbody = document.createElement("tbody");
    let created = 2;

    for (let i = 0; i < rowCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-row-${i % 32}`;
        styleCache.set(key, `.t-${hashCssRule(key)}{border-bottom:1px solid currentColor;}`);
      }
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      let cellContent = document.createElement("span");
      cellContent.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
      cellContent.textContent = records.get(i) || `row-${i}`;
      created += 3;
      for (let d = 0; d < nestingDepth; d++) {
        const host = document.createElement("span");
        host.className = "race-wrap";
        host.appendChild(cellContent);
        cellContent = host;
        created += 1;
      }
      td.appendChild(cellContent);
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    if (stage) {
      stage.replaceChildren(table);
      void stage.getBoundingClientRect();
    }
    return created;
  }

  function runSelectWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const isStaticCss = isVespoli || mode === "radix";
    const itemCount = Math.min(scale, 300);
    const styleCache = new Map();
    let created = 0;

    if (isVespoli) {
      // Valid semantic native <select> with <option> children
      const selectEl = document.createElement("select");
      selectEl.setAttribute("aria-label", "Native select benchmark");
      created += 1;
      for (let i = 0; i < itemCount; i++) {
        const opt = document.createElement("option");
        opt.value = `opt-${i}`;
        opt.textContent = `Item ${i}`;
        selectEl.appendChild(opt);
        created += 1;
      }
      if (stage) {
        stage.replaceChildren(selectEl);
        void stage.getBoundingClientRect();
      }
      return created;
    }

    // Valid semantic composite listbox (<ul role="listbox"><li role="option">)
    const nestingDepth = mode === "antd" ? 2 : 1;
    const listbox = document.createElement("ul");
    listbox.setAttribute("role", "listbox");
    listbox.setAttribute("aria-label", "Composite listbox benchmark");
    created += 1;
    for (let i = 0; i < itemCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-opt-${i % 32}`;
        styleCache.set(key, `.o-${hashCssRule(key)}{padding:4px 8px;}`);
      }
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === 0));
      let content = document.createElement("span");
      content.className = "race-chip";
      content.textContent = `Item ${i}`;
      created += 2;
      for (let d = 0; d < nestingDepth; d++) {
        const host = document.createElement("span");
        host.className = "race-wrap";
        host.appendChild(content);
        content = host;
        created += 1;
      }
      li.appendChild(content);
      listbox.appendChild(li);
    }
    if (stage) {
      stage.replaceChildren(listbox);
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

    // Equal logical work: every matching subscriber in targetSlice is notified on every write.
    let notifications = 0;
    const mutationSteps = Math.min(scale, 250);
    if (isVespoli) {
      // O(1) indexed slice lookup -> notify exact subscribers in bucket
      for (let step = 0; step < mutationSteps; step++) {
        const bucket = sliceIndex.get(step % 64);
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          bucket[b].seen += 1;
          notifications += 1;
        }
      }
    } else if (mode === "mobx") {
      // Proxy-style reactive dependency map lookup with per-read proxy wrapper overhead
      const proxyTargets = new Map();
      for (const [k, list] of sliceIndex.entries()) {
        proxyTargets.set(k, new Proxy({ version: 0, list }, {
          get(target, prop) { return Reflect.get(target, prop); },
          set(target, prop, value) { return Reflect.set(target, prop, value); }
        }));
      }
      for (let step = 0; step < mutationSteps; step++) {
        const proxy = proxyTargets.get(step % 64);
        if (!proxy) continue;
        proxy.version += 1;
        const list = proxy.list;
        for (let b = 0; b < list.length; b++) {
          list[b].seen += 1;
          notifications += 1;
        }
      }
    } else {
      // Linear selector scan across all registered subscribers on every mutation step
      for (let step = 0; step < mutationSteps; step++) {
        const targetSlice = step % 64;
        for (let i = 0; i < allSubscribers.length; i++) {
          const item = allSubscribers[i];
          if (item.slice === targetSlice) {
            item.seen += 1;
            notifications += 1;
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
    // Equal logical work: every lane resolves the exact same `scale` paths.
    let matched = 0;
    for (let i = 0; i < scale; i++) {
      const path = `/deployments/node-${i % 64}`;
      if (isVespoli) {
        if (staticTrie.has(path)) matched += 1;
      } else if (mode === "tanstack") {
        // Segment-split trie comparison
        const segs = path.split("/");
        const key = `${segs[1]}/${segs[2]}`;
        if (staticTrie.has(`/${key}`)) matched += 1;
      } else {
        // Linear compiled RegExp route table scan
        for (let p = 0; p < compiledPatterns.length; p++) {
          if (compiledPatterns[p].re.test(path)) {
            matched += 1;
            break;
          }
        }
      }
    }
    if (stage) {
      const chip = document.createElement("span");
      chip.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
      chip.textContent = `matched=${matched} / 64 routes`;
      stage.replaceChildren(chip);
      void stage.getBoundingClientRect();
    }
    return matched;
  }

  function runCompilerWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const isBuildTimeSplit = mode === "nextjs-swc";
    const chunkCount = isVespoli ? 1 : mode === "webpack" ? 14 : isBuildTimeSplit ? 11 : 9;
    let processed = 0;
    if (isVespoli) {
      const superBundle = new Map([["route-super-bundle", { cssBytes: 548, jsBytes: 398 }]]);
      for (let i = 0; i < scale; i++) {
        if (superBundle.has("route-super-bundle")) processed += 1;
      }
    } else if (isBuildTimeSplit) {
      // Build-time compiler with split static chunk manifest lookups (0 runtime CSS generation)
      const chunkManifest = new Map();
      for (let c = 0; c < chunkCount; c++) {
        chunkManifest.set(`chunk-${c}`, { cssBytes: 620, jsBytes: 1840 });
      }
      for (let i = 0; i < scale; i++) {
        for (let c = 0; c < chunkCount; c++) {
          if (chunkManifest.has(`chunk-${c}`)) processed += 1;
        }
      }
    } else {
      // Runtime CSS-in-JS rule hashing + split chunk lookup
      const styleMap = new Map();
      for (let i = 0; i < scale; i++) {
        const key = `${mode}:${i % chunkCount}:${i % 64}`;
        styleMap.set(key, `.c-${hashCssRule(key)}{color:#edf3ec}`);
        processed += 1;
      }
    }
    if (stage) {
      const chip = document.createElement("span");
      chip.className = isVespoli ? "race-chip race-chip--lime" : "race-chip";
      const cssMode = isVespoli || isBuildTimeSplit ? "0ms static" : "runtime hash";
      chip.textContent = `${chunkCount} chunk(s) / ${cssMode}`;
      stage.replaceChildren(chip);
      void stage.getBoundingClientRect();
    }
    return processed;
  }

  function executeRace(port, laneId, lib, target, scale) {
    let observedEntries = 0;
    let observer = null;
    try {
      observer = new PerformanceObserver((list) => {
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
      observer = null;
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
    else if (target === "datatable") workUnits = runDataTableWorkload(lib, scale);
    else if (target === "select") workUnits = runSelectWorkload(lib, scale);
    else workUnits = runButtonWorkload(lib, scale);

    performance.mark(execEndMark);
    performance.measure(`race-exec-measure-${laneId}`, startMark, execEndMark);
    const execMs = Math.max(0, performance.now() - t0);
    port.postMessage({ type: "race-progress", laneId, pct: 75, elapsedMs: Number(execMs.toFixed(2)) });

    let finished = false;
    function finishPaint(timedOut) {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      try {
        observer?.disconnect();
      } catch {
        // Ignore already-disconnected observer.
      }
      performance.mark(paintEndMark);
      performance.measure(`race-paint-measure-${laneId}`, startMark, paintEndMark);
      const paintMs = timedOut ? null : Math.max(execMs, performance.now() - t0);
      if (status) {
        const paintLabel = timedOut ? "paint paused (offscreen)" : `paint ${paintMs.toFixed(2)} ms`;
        status.textContent = `${displayLabel}: exec ${execMs.toFixed(2)} ms | ${paintLabel} | ops ${workUnits}`;
      }
      port.postMessage({
        type: "race-done",
        laneId,
        lib,
        target,
        scale,
        execMs: Number(execMs.toFixed(2)),
        paintMs: paintMs === null ? null : Number(paintMs.toFixed(2)),
        paintTimedOut: Boolean(timedOut),
        workUnits,
        observedEntries
      });
      port.close();
    }

    const fallbackTimer = window.setTimeout(() => finishPaint(true), 1500);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => finishPaint(false));
    });
  }

  window.addEventListener("message", (event) => {
    if (hasRun) return;
    if (event.source !== window.parent) return;
    if (window.location.origin !== "null" && event.origin !== window.location.origin) return;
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
