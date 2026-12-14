// Same-origin swim-lane benchmark executor (classic defer script, zero eval, zero inline styles).
// Strictly MessageChannel-initiated with non-null same-origin verification (ignores URL query parameters).
// Separates pre-timing fixture setup and decorative UI stage rendering from the timed workload kernel,
// then confirms browser paint via double requestAnimationFrame.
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
    ["redux", "Broad reducer + selector model"],
    ["tanstack", "Segment-split trie model"],
    ["react-router", "Compiled RegExp scan model"],
    ["nextjs", "Dynamic RegExp + params model"],
    ["nextjs-swc", "Split static manifest model"],
    ["vite-emotion", "Split chunks + CSS hash model"],
    ["webpack", "Multi-chunk + CSS injection model"]
  ]);
  const TARGET_LIBS = new Map([
    ["button", new Set(["vespoli", "radix", "mui", "antd"])],
    ["datatable", new Set(["vespoli", "radix", "mui", "antd"])],
    ["select", new Set(["vespoli", "radix", "mui", "antd"])],
    ["state", new Set(["vespoli", "mobx", "zustand", "redux"])],
    ["router", new Set(["vespoli", "tanstack", "react-router", "nextjs"])],
    ["compiler", new Set(["vespoli", "nextjs-swc", "vite-emotion", "webpack"])]
  ]);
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

  function applyLaneTheme(theme) {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = resolved;
    if (document.body) {
      document.body.dataset.theme = resolved;
    }
  }

  const ACTION_LABELS = ["Deploy", "Scale", "Inspect", "Verify", "Promote", "Audit", "Sync", "Rollback"];
  const SERVICE_REGIONS = ["us-east", "eu-west", "ap-south", "us-west"];

  function prepareDomWorkload(target, mode, scale) {
    if (target !== "datatable") {
      return { mode, scale };
    }
    const records = new Map();
    for (let i = 0; i < scale; i++) {
      records.set(i, {
        name: `svc-edge-${String(i + 1).padStart(3, "0")}`,
        region: SERVICE_REGIONS[i % SERVICE_REGIONS.length],
        latency: `${((i % 19) * 0.4 + 0.8).toFixed(1)}ms`,
        healthy: i % 5 !== 4
      });
    }
    return { mode, scale, records };
  }

  function runButtonWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const isStaticCss = isVespoli || mode === "radix";
    const nestingDepth = isVespoli ? 0 : mode === "antd" ? 2 : 1;
    const itemCount = Math.min(scale, 1500);
    const styleCache = new Map();
    const grid = document.createElement("div");
    grid.className = "race-btn-grid";
    let created = 1;

    for (let i = 0; i < itemCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-btn-${i % 64}`;
        if (!styleCache.has(key)) {
          styleCache.set(key, `.r-${hashCssRule(key)}{padding:${(i % 4) + 4}px;display:inline-flex;}`);
        }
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

  function runDataTableWorkload(prep) {
    const { mode, scale, records } = prep;
    const isVespoli = mode === "vespoli";
    const isStaticCss = isVespoli || mode === "radix";
    const nestingDepth = isVespoli ? 0 : mode === "antd" ? 2 : 1;
    // Vespoli VirtualTable mounts a fixed viewport window (40 rows);
    // unvirtualized peer table models mount up to 1,000 visible rows.
    const rowCount = isVespoli ? Math.min(scale, 40) : Math.min(scale, 1000);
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
    let created = 8;

    for (let i = 0; i < rowCount; i++) {
      if (!isStaticCss) {
        const key = `${mode}-row-${i % 64}`;
        if (!styleCache.has(key)) {
          styleCache.set(key, `.t-${hashCssRule(key)}{border-bottom:1px solid currentColor;}`);
        }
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
    const itemCount = Math.min(scale, 1000);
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
        const key = `${mode}-opt-${i % 64}`;
        if (!styleCache.has(key)) {
          styleCache.set(key, `.o-${hashCssRule(key)}{padding:4px 8px;}`);
        }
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

  function prepareStateWorkload(mode, scale) {
    const subCount = scale;
    const mutationSteps = Math.max(64, Math.min(scale, 400));
    if (mode === "vespoli") {
      const sliceIndex = new Map();
      for (let i = 0; i < subCount; i++) {
        const sliceKey = i % 64;
        if (!sliceIndex.has(sliceKey)) sliceIndex.set(sliceKey, []);
        sliceIndex.get(sliceKey).push({ seen: 0 });
      }
      return { mode, subCount, mutationSteps, sliceIndex };
    }
    if (mode === "mobx") {
      const proxyTargets = new Map();
      const buckets = new Map();
      for (let i = 0; i < subCount; i++) {
        const sliceKey = i % 64;
        if (!buckets.has(sliceKey)) buckets.set(sliceKey, []);
        buckets.get(sliceKey).push({ seen: 0 });
      }
      for (const [k, list] of buckets.entries()) {
        proxyTargets.set(k, new Proxy({ version: 0, list }, {
          get(target, prop) { return Reflect.get(target, prop); },
          set(target, prop, value) { return Reflect.set(target, prop, value); }
        }));
      }
      return { mode, subCount, mutationSteps, proxyTargets };
    }
    if (mode === "zustand") {
      const allSubscribers = new Array(subCount);
      for (let i = 0; i < subCount; i++) {
        allSubscribers[i] = { slice: i % 64, seen: 0 };
      }
      return { mode, subCount, mutationSteps, allSubscribers };
    }
    // redux: shallow slice state clone + selector equality fan-out across all subscribers
    const selectors = new Array(subCount);
    for (let i = 0; i < subCount; i++) {
      const sliceKey = i % 64;
      selectors[i] = { sliceKey, lastVal: 0, seen: 0, select: (st) => st.slices[sliceKey] };
    }
    return { mode, subCount, mutationSteps, selectors, slices: new Array(64).fill(0) };
  }

  function runStateKernel(prep) {
    let notifications = 0;
    const { mode, mutationSteps } = prep;
    if (mode === "vespoli") {
      for (let step = 0; step < mutationSteps; step++) {
        const bucket = prep.sliceIndex.get(step % 64);
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          bucket[b].seen += 1;
          notifications += 1;
        }
      }
      return notifications;
    }
    if (mode === "mobx") {
      for (let step = 0; step < mutationSteps; step++) {
        const proxy = prep.proxyTargets.get(step % 64);
        if (!proxy) continue;
        proxy.version += 1;
        const list = proxy.list;
        for (let b = 0; b < list.length; b++) {
          list[b].seen += 1;
          notifications += 1;
        }
      }
      return notifications;
    }
    if (mode === "zustand") {
      const subs = prep.allSubscribers;
      for (let step = 0; step < mutationSteps; step++) {
        const targetSlice = step % 64;
        for (let i = 0; i < subs.length; i++) {
          const item = subs[i];
          if (item.slice === targetSlice) {
            item.seen += 1;
            notifications += 1;
          }
        }
      }
      return notifications;
    }
    // redux
    let curState = { slices: prep.slices };
    const subs = prep.selectors;
    for (let step = 0; step < mutationSteps; step++) {
      const targetSlice = step % 64;
      const nextSlices = curState.slices.slice();
      nextSlices[targetSlice] += 1;
      curState = { slices: nextSlices };
      for (let i = 0; i < subs.length; i++) {
        const sub = subs[i];
        const nextVal = sub.select(curState);
        if (nextVal !== sub.lastVal) {
          sub.lastVal = nextVal;
          sub.seen += 1;
          notifications += 1;
        }
      }
    }
    return notifications;
  }

  function renderStateStage(prep, notifications) {
    if (!stage) return;
    const { mode, subCount, mutationSteps } = prep;
    const isVespoli = mode === "vespoli";
    const hotSlice = (mutationSteps - 1) % 64;
    const shell = document.createElement("div");
    shell.className = "race-visual-stack";
    const meta = document.createElement("div");
    meta.className = "race-meta-row";
    const pill = document.createElement("span");
    pill.className = isVespoli ? "race-pill race-pill--ok" : "race-pill race-pill--peer";
    pill.textContent = isVespoli ? "O(1) slice dispatch" : mode === "mobx" ? "Proxy dep graph" : mode === "redux" ? "Reducer + selectors" : "Linear scan";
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
  }

  function prepareRouterWorkload(mode, scale) {
    if (mode === "vespoli") {
      const staticTrie = new Map();
      for (let i = 0; i < 64; i++) {
        staticTrie.set(`/deployments/node-${i}`, { chunk: `super-${i}`, cached: true });
      }
      return { mode, scale, staticTrie };
    }
    if (mode === "tanstack") {
      const rootTrie = new Map();
      const children = new Map();
      for (let i = 0; i < 64; i++) {
        children.set(`node-${i}`, { chunk: `tan-${i}` });
      }
      rootTrie.set("deployments", children);
      return { mode, scale, rootTrie };
    }
    if (mode === "react-router") {
      const compiledPatterns = [];
      for (let i = 0; i < 64; i++) {
        compiledPatterns.push({ re: new RegExp(`^/deployments/node-${i}$`), chunk: `chunk-${i}` });
      }
      return { mode, scale, compiledPatterns };
    }
    // nextjs: capturing param pattern match
    const paramPatterns = [];
    for (let i = 0; i < 64; i++) {
      paramPatterns.push({ re: new RegExp(`^/deployments/(node-${i})$`), chunk: `app-${i}` });
    }
    return { mode, scale, paramPatterns };
  }

  function runRouterKernel(prep) {
    const { mode, scale } = prep;
    let matched = 0;
    for (let i = 0; i < scale; i++) {
      const path = `/deployments/node-${i % 64}`;
      if (mode === "vespoli") {
        if (prep.staticTrie.has(path)) matched += 1;
      } else if (mode === "tanstack") {
        const segs = path.split("/");
        if (prep.rootTrie.get(segs[1])?.get(segs[2])) matched += 1;
      } else if (mode === "react-router") {
        const patterns = prep.compiledPatterns;
        for (let p = 0; p < patterns.length; p++) {
          if (patterns[p].re.test(path)) {
            matched += 1;
            break;
          }
        }
      } else {
        const patterns = prep.paramPatterns;
        for (let p = 0; p < patterns.length; p++) {
          const hit = patterns[p].re.exec(path);
          if (hit) {
            const params = { node: hit[1] };
            if (params.node) matched += 1;
            break;
          }
        }
      }
    }
    return matched;
  }

  function renderRouterStage(prep, matched) {
    if (!stage) return;
    const { mode } = prep;
    const isVespoli = mode === "vespoli";
    const shell = document.createElement("div");
    shell.className = "race-visual-stack";
    const meta = document.createElement("div");
    meta.className = "race-meta-row";
    const pill = document.createElement("span");
    pill.className = isVespoli ? "race-pill race-pill--ok" : "race-pill race-pill--peer";
    pill.textContent = isVespoli ? "O(1) FS Trie" : mode === "tanstack" ? "Segment trie" : mode === "nextjs" ? "Dynamic params" : "RegExp table";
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
      stateEl.textContent = isVespoli ? "HIT" : mode === "tanstack" ? "SEG" : mode === "nextjs" ? "PARAM" : `SCAN ${(r + 1) * 9}`;
      card.append(pathEl, stateEl);
      grid.appendChild(card);
    }
    shell.append(meta, grid);
    stage.replaceChildren(shell);
  }

  function prepareCompilerWorkload(mode, scale) {
    const isVespoli = mode === "vespoli";
    const isBuildTimeSplit = mode === "nextjs-swc";
    const chunkCount = isVespoli ? 1 : mode === "webpack" ? 14 : isBuildTimeSplit ? 11 : 9;
    if (isVespoli) {
      const superBundle = new Map([["route-super-bundle", { cssBytes: 548, jsBytes: 398 }]]);
      return { mode, scale, chunkCount, isVespoli, isBuildTimeSplit, superBundle };
    }
    const chunkManifest = new Map();
    for (let c = 0; c < chunkCount; c++) {
      chunkManifest.set(`chunk-${c}`, { cssBytes: 620, jsBytes: 1840 });
    }
    return {
      mode,
      scale,
      chunkCount,
      isVespoli,
      isBuildTimeSplit,
      chunkManifest,
      styleMap: isBuildTimeSplit ? null : new Map(),
      sheetRules: mode === "webpack" ? new Array(64) : null
    };
  }

  function runCompilerKernel(prep) {
    const { mode, scale, chunkCount, isVespoli, isBuildTimeSplit } = prep;
    let processed = 0;
    if (isVespoli) {
      for (let i = 0; i < scale; i++) {
        if (prep.superBundle.has("route-super-bundle")) processed += 1;
      }
      return processed;
    }
    if (isBuildTimeSplit) {
      for (let i = 0; i < scale; i++) {
        for (let c = 0; c < chunkCount; c++) {
          if (prep.chunkManifest.has(`chunk-${c}`)) processed += 1;
        }
      }
      return processed;
    }
    for (let i = 0; i < scale; i++) {
      const chunkId = `chunk-${i % chunkCount}`;
      if (!prep.chunkManifest.has(chunkId)) continue;
      const key = `${mode}:${i % chunkCount}:${i % 64}`;
      let rule = prep.styleMap.get(key);
      if (!rule) {
        rule = `.c-${hashCssRule(key)}{color:#edf2f7}`;
        prep.styleMap.set(key, rule);
        if (prep.sheetRules) prep.sheetRules[i % 64] = rule;
      }
      processed += 1;
    }
    return processed;
  }

  function renderCompilerStage(prep, processed) {
    if (!stage) return;
    const { chunkCount, isVespoli, isBuildTimeSplit } = prep;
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
  }

  function executeRace(port, laneId, lib, target, scale) {
    const startMark = `race-start-${laneId}`;
    const execEndMark = `race-exec-${laneId}`;
    const paintEndMark = `race-paint-${laneId}`;
    const execMeasure = `race-exec-measure-${laneId}`;
    const paintMeasure = `race-paint-measure-${laneId}`;
    const displayLabel = ALLOWED_LIBS.get(lib) || "Lane";

    let prep = null;
    if (target === "state") prep = prepareStateWorkload(lib, scale);
    else if (target === "router") prep = prepareRouterWorkload(lib, scale);
    else if (target === "compiler") prep = prepareCompilerWorkload(lib, scale);
    else prep = prepareDomWorkload(target, lib, scale);

    port.postMessage({ type: "race-progress", laneId, pct: 15, elapsedMs: 0 });
    const t0 = performance.now();
    performance.mark(startMark);

    let workUnits = 0;
    if (target === "state") workUnits = runStateKernel(prep);
    else if (target === "router") workUnits = runRouterKernel(prep);
    else if (target === "compiler") workUnits = runCompilerKernel(prep);
    else if (target === "datatable") workUnits = runDataTableWorkload(prep);
    else if (target === "select") workUnits = runSelectWorkload(lib, scale);
    else workUnits = runButtonWorkload(lib, scale);

    performance.mark(execEndMark);
    performance.measure(execMeasure, startMark, execEndMark);
    const execMs = Math.max(0, performance.now() - t0);
    port.postMessage({ type: "race-progress", laneId, pct: 75, elapsedMs: Number(execMs.toFixed(2)) });

    // Render decorative status visualizations for compute workloads after execMs
    // so DOM visualization cost never distorts sub-millisecond algorithm timings.
    if (target === "state") renderStateStage(prep, workUnits);
    else if (target === "router") renderRouterStage(prep, workUnits);
    else if (target === "compiler") renderCompilerStage(prep, workUnits);

    let finished = false;
    let raf1 = 0;
    let raf2 = 0;
    let fallbackTimer = 0;

    function finishPaint(timedOut) {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      performance.mark(paintEndMark);
      performance.measure(paintMeasure, startMark, paintEndMark);
      const paintMs = timedOut ? null : Math.max(execMs, performance.now() - t0);
      if (status) {
        const paintLabel = timedOut ? "paint paused (offscreen)" : `paint ${paintMs.toFixed(2)} ms`;
        status.textContent = `${displayLabel}: exec ${execMs.toFixed(2)} ms | ${paintLabel} | ops ${workUnits}`;
      }
      try {
        performance.clearMarks(startMark);
        performance.clearMarks(execEndMark);
        performance.clearMarks(paintEndMark);
        performance.clearMeasures(execMeasure);
        performance.clearMeasures(paintMeasure);
      } catch {
        // Ignore performance entry cleanup errors in constrained runtimes.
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
        workUnits
      });
      port.close();
    }

    fallbackTimer = window.setTimeout(() => finishPaint(true), 1500);
    raf1 = requestAnimationFrame(() => {
      raf1 = 0;
      raf2 = requestAnimationFrame(() => {
        raf2 = 0;
        finishPaint(false);
      });
    });
  }

  window.addEventListener("message", (event) => {
    if (window.parent === window || event.source !== window.parent) return;
    if (!window.location.origin || window.location.origin === "null" || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "race-theme") {
      applyLaneTheme(msg.theme);
      return;
    }
    if (hasRun || msg.type !== "race-init") return;
    const port = event.ports && event.ports[0];
    if (!port) return;
    if (typeof msg.laneId !== "string" || !SAFE_LANE_ID.test(msg.laneId)) return;
    if (typeof msg.target !== "string" || !TARGET_LIBS.has(msg.target)) return;
    if (typeof msg.lib !== "string" || !TARGET_LIBS.get(msg.target).has(msg.lib)) return;
    const rawScale = Number(msg.scale);
    const scale = Number.isFinite(rawScale) ? Math.max(50, Math.min(5000, Math.round(rawScale))) : 1000;
    applyLaneTheme(msg.theme);
    hasRun = true;
    executeRace(port, msg.laneId, msg.lib, msg.target, scale);
  });
})();
