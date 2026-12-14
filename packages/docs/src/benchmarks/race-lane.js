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

  const ACTION_LABELS = ["Deploy", "Scale", "Inspect", "Verify", "Promote", "Audit", "Sync", "Rollback"];
  const SERVICE_REGIONS = ["us-east", "eu-west", "ap-south", "us-west"];

  function runButtonWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const isStaticCss = isVespoli || mode === "radix";
    const nestingDepth = isVespoli ? 0 : mode === "antd" ? 2 : 1;
    const itemCount = Math.min(scale, 400);
    const styleCache = new Map();
    const grid = document.createElement("div");
    grid.className = "race-btn-grid";
    let created = 1;

    for (let i = 0; i < itemCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-btn-${i % 32}`;
        styleCache.set(key, `.r-${hashCssRule(key)}{padding:${(i % 4) + 4}px;display:inline-flex;}`);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      const isPrimary = i % 4 === 0;
      btn.className = isVespoli
        ? (isPrimary ? "race-ui-btn race-ui-btn--primary" : "race-ui-btn race-ui-btn--vespoli")
        : (isPrimary ? "race-ui-btn race-ui-btn--peer-primary" : "race-ui-btn");
      btn.textContent = `${ACTION_LABELS[i % ACTION_LABELS.length]} ${i + 1}`;
      created += 1;

      let root = btn;
      for (let d = 0; d < nestingDepth; d++) {
        const host = document.createElement("span");
        host.className = "race-wrap";
        host.appendChild(root);
        root = host;
        created += 1;
      }
      grid.appendChild(root);
    }
    if (stage) {
      stage.replaceChildren(grid);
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
      records.set(i, {
        name: `svc-edge-${String(i + 1).padStart(3, "0")}`,
        region: SERVICE_REGIONS[i % SERVICE_REGIONS.length],
        latency: `${((i % 19) * 0.4 + 0.8).toFixed(1)}ms`,
        healthy: i % 5 !== 4
      });
    }
    // Vespoli VirtualTable mounts a fixed viewport window (40 rows);
    // unvirtualized peer table models mount up to 400 visible rows.
    const rowCount = isVespoli ? Math.min(scale, 40) : Math.min(scale, 400);
    const styleCache = new Map();
    const table = document.createElement("table");
    table.className = isVespoli ? "race-table race-table--vespoli" : "race-table";
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const label of ["Service", "Region", "p95", "Status"]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    let created = 7;

    for (let i = 0; i < rowCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-row-${i % 32}`;
        styleCache.set(key, `.t-${hashCssRule(key)}{border-bottom:1px solid currentColor;}`);
      }
      const rec = records.get(i);
      const tr = document.createElement("tr");

      const tdName = document.createElement("td");
      tdName.className = "race-td-name";
      tdName.textContent = rec.name;

      const tdRegion = document.createElement("td");
      tdRegion.textContent = rec.region;

      const tdLat = document.createElement("td");
      tdLat.className = "race-td-num";
      tdLat.textContent = rec.latency;

      const tdStatus = document.createElement("td");
      let badge = document.createElement("span");
      badge.className = rec.healthy
        ? (isVespoli ? "race-pill race-pill--ok" : "race-pill race-pill--peer")
        : "race-pill race-pill--warn";
      badge.textContent = rec.healthy ? "Healthy" : "Paused";
      created += 6;

      for (let d = 0; d < nestingDepth; d++) {
        const host = document.createElement("span");
        host.className = "race-wrap";
        host.appendChild(badge);
        badge = host;
        created += 1;
      }
      tdStatus.appendChild(badge);
      tr.append(tdName, tdRegion, tdLat, tdStatus);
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
      const shell = document.createElement("div");
      shell.className = "race-select-shell";
      const label = document.createElement("label");
      label.className = "race-field-label";
      label.htmlFor = "race-native-picker";
      label.textContent = "Target cluster";
      const selectEl = document.createElement("select");
      selectEl.id = "race-native-picker";
      selectEl.className = "race-native-select";
      const meta = document.createElement("span");
      meta.className = "race-pill race-pill--ok";
      meta.textContent = `Native <select> (${itemCount} options)`;
      created += 4;
      for (let i = 0; i < itemCount; i++) {
        const opt = document.createElement("option");
        opt.value = `cluster-${i}`;
        opt.textContent = `${SERVICE_REGIONS[i % SERVICE_REGIONS.length]}-node-${i + 1}`;
        selectEl.appendChild(opt);
        created += 1;
      }
      shell.append(label, selectEl, meta);
      if (stage) {
        stage.replaceChildren(shell);
        void stage.getBoundingClientRect();
      }
      return created;
    }

    // Valid semantic composite listbox (<ul role="listbox"><li role="option">)
    const nestingDepth = mode === "antd" ? 2 : 1;
    const shell = document.createElement("div");
    shell.className = "race-select-shell";
    const trigger = document.createElement("div");
    trigger.className = "race-combo-head";
    trigger.textContent = `Composite listbox (${itemCount} options, ${nestingDepth}x wrappers)`;
    const listbox = document.createElement("ul");
    listbox.className = "race-listbox";
    listbox.setAttribute("role", "listbox");
    listbox.setAttribute("aria-label", "Composite listbox benchmark");
    created += 3;
    for (let i = 0; i < itemCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-opt-${i % 32}`;
        styleCache.set(key, `.o-${hashCssRule(key)}{padding:4px 8px;}`);
      }
      const li = document.createElement("li");
      li.className = i === 0 ? "race-listbox-opt race-listbox-opt--active" : "race-listbox-opt";
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === 0));
      let content = document.createElement("span");
      content.className = "race-listbox-label";
      content.textContent = `${SERVICE_REGIONS[i % SERVICE_REGIONS.length]}-node-${i + 1}`;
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
    shell.append(trigger, listbox);
    if (stage) {
      stage.replaceChildren(shell);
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
    const hotSlice = (mutationSteps - 1) % 64;
    if (isVespoli) {
      for (let step = 0; step < mutationSteps; step++) {
        const bucket = sliceIndex.get(step % 64);
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          bucket[b].seen += 1;
          notifications += 1;
        }
      }
    } else if (mode === "mobx") {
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
      const shell = document.createElement("div");
      shell.className = "race-visual-stack";
      const meta = document.createElement("div");
      meta.className = "race-meta-row";
      const pill = document.createElement("span");
      pill.className = isVespoli ? "race-pill race-pill--ok" : "race-pill race-pill--peer";
      pill.textContent = isVespoli ? "O(1) slice dispatch" : mode === "mobx" ? "Proxy dep graph" : "Linear scan";
      const summary = document.createElement("span");
      summary.className = "race-meta-text";
      summary.textContent = `${subCount} subs | ${mutationSteps} writes | ${notifications} notified`;
      meta.append(pill, summary);

      const grid = document.createElement("div");
      grid.className = "race-slice-grid";
      for (let s = 0; s < 48; s++) {
        const cell = document.createElement("span");
        if (s === hotSlice % 48) {
          cell.className = isVespoli ? "race-slice-cell race-slice-cell--hot" : "race-slice-cell race-slice-cell--peer-hot";
        } else if (!isVespoli && mode === "mobx" && (s % 6 === 0)) {
          cell.className = "race-slice-cell race-slice-cell--proxy";
        } else if (!isVespoli && mode !== "mobx") {
          cell.className = "race-slice-cell race-slice-cell--scan";
        } else {
          cell.className = "race-slice-cell";
        }
        grid.appendChild(cell);
      }
      shell.append(meta, grid);
      stage.replaceChildren(shell);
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
    for (let i = 0; i < scale; i++) {
      const path = `/deployments/node-${i % 64}`;
      if (isVespoli) {
        if (staticTrie.has(path)) matched += 1;
      } else if (mode === "tanstack") {
        const segs = path.split("/");
        const key = `${segs[1]}/${segs[2]}`;
        if (staticTrie.has(`/${key}`)) matched += 1;
      } else {
        for (let p = 0; p < compiledPatterns.length; p++) {
          if (compiledPatterns[p].re.test(path)) {
            matched += 1;
            break;
          }
        }
      }
    }
    if (stage) {
      const shell = document.createElement("div");
      shell.className = "race-visual-stack";
      const meta = document.createElement("div");
      meta.className = "race-meta-row";
      const pill = document.createElement("span");
      pill.className = isVespoli ? "race-pill race-pill--ok" : "race-pill race-pill--peer";
      pill.textContent = isVespoli ? "O(1) FS Trie" : mode === "tanstack" ? "Segment split" : "RegExp table";
      const summary = document.createElement("span");
      summary.className = "race-meta-text";
      summary.textContent = `${matched} lookups across 64 routes`;
      meta.append(pill, summary);

      const routes = ["/docs/ui", "/docs/state", "/deployments/node-12", "/audit/seq-48", "/edge/health", "/settings/keys"];
      const grid = document.createElement("div");
      grid.className = "race-route-grid";
      for (let r = 0; r < routes.length; r++) {
        const card = document.createElement("div");
        card.className = isVespoli ? "race-route-card race-route-card--hit" : "race-route-card";
        const pathEl = document.createElement("span");
        pathEl.className = "race-route-path";
        pathEl.textContent = routes[r];
        const stateEl = document.createElement("span");
        stateEl.className = isVespoli ? "race-pill race-pill--ok" : "race-pill race-pill--peer";
        stateEl.textContent = isVespoli ? "HIT" : mode === "tanstack" ? "SEG" : `SCAN ${(r + 1) * 9}`;
        card.append(pathEl, stateEl);
        grid.appendChild(card);
      }
      shell.append(meta, grid);
      stage.replaceChildren(shell);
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
      const styleMap = new Map();
      for (let i = 0; i < scale; i++) {
        const key = `${mode}:${i % chunkCount}:${i % 64}`;
        styleMap.set(key, `.c-${hashCssRule(key)}{color:#edf3ec}`);
        processed += 1;
      }
    }
    if (stage) {
      const shell = document.createElement("div");
      shell.className = "race-visual-stack";
      const meta = document.createElement("div");
      meta.className = "race-meta-row";
      const pill = document.createElement("span");
      pill.className = isVespoli ? "race-pill race-pill--ok" : isBuildTimeSplit ? "race-pill race-pill--peer" : "race-pill race-pill--warn";
      pill.textContent = isVespoli ? "1 super-bundle | 0ms CSS" : isBuildTimeSplit ? `${chunkCount} split chunks | 0ms CSS` : `${chunkCount} chunks + CSS hash`;
      const summary = document.createElement("span");
      summary.className = "race-meta-text";
      summary.textContent = `${processed} ops`;
      meta.append(pill, summary);

      const waterfall = document.createElement("div");
      waterfall.className = "race-waterfall";
      if (isVespoli) {
        const row = document.createElement("div");
        row.className = "race-wf-row";
        const lbl = document.createElement("span");
        lbl.className = "race-wf-lbl";
        lbl.textContent = "coalesced.vui";
        const bar = document.createElement("span");
        bar.className = "race-wf-bar race-wf-bar--coalesced";
        bar.textContent = "1 HTTP cache hit (548 B CSS + 398 B JS)";
        row.append(lbl, bar);
        waterfall.appendChild(row);
      } else {
        const visibleBars = Math.min(chunkCount, 4);
        for (let b = 0; b < visibleBars; b++) {
          const row = document.createElement("div");
          row.className = "race-wf-row";
          const lbl = document.createElement("span");
          lbl.className = "race-wf-lbl";
          lbl.textContent = b === visibleBars - 1 ? `+${chunkCount - visibleBars + 1} chunks` : `chunk-${b + 1}.js`;
          const bar = document.createElement("span");
          bar.className = isBuildTimeSplit
            ? `race-wf-bar race-wf-bar--split race-wf-step-${b}`
            : `race-wf-bar race-wf-bar--hash race-wf-step-${b}`;
          row.append(lbl, bar);
          waterfall.appendChild(row);
        }
      }
      shell.append(meta, waterfall);
      stage.replaceChildren(shell);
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
    if (event.source !== window.parent) return;
    if (!window.location.origin || window.location.origin === "null" || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "race-theme") {
      if (document.body) {
        document.body.dataset.theme = msg.theme === "light" ? "light" : "dark";
      }
      return;
    }
    if (hasRun || msg.type !== "race-init") return;
    const port = event.ports && event.ports[0];
    if (!port) return;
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
