// Benchmarks page controller: 4-submodule tabs, Expand All toggle,
// MessageChannel-authenticated same-origin swim-lane race arena,
// and retained js-framework-benchmark table filter.

const selector = document.querySelector("#framework-operation");
const search = document.querySelector("#framework-query");
const toggle = document.querySelector("#all-implementations");
const body = document.querySelector("#framework-rows");
const status = document.querySelector("#framework-count");
const medianLabel = document.querySelector("#framework-median");
const p95Label = document.querySelector("#framework-p95");

if (selector && search && toggle && body && status && medianLabel && p95Label) {
  const rows = Array.from(body.rows, (row) => {
    let samples = [];
    try {
      const parsed = JSON.parse(row.dataset.samples || "[]");
      if (Array.isArray(parsed)) samples = parsed;
    } catch {
      samples = [];
    }
    return {
      row,
      searchText: (row.dataset.implementation || "").toLowerCase(),
      featured: row.dataset.featured === "true",
      samples
    };
  });
  let showAll = false;

  function updateFrameworks() {
    const selected = Number(selector.value);
    const token = search.value.trim().toLowerCase();
    const optionText = selector.selectedOptions?.[0]?.textContent || "";
    const unit = optionText.match(/\(([^)]+)\)$/)?.[1] || "ms";
    medianLabel.textContent = `Median (${unit})`;
    p95Label.textContent = `p95 (${unit})`;
    const sorted = rows.slice().sort((a, b) => {
      const first = a.samples[selected]?.[0] ?? Infinity;
      const second = b.samples[selected]?.[0] ?? Infinity;
      return first - second || (a.searchText < b.searchText ? -1 : a.searchText > b.searchText ? 1 : 0);
    });
    let visible = 0;
    for (const entry of sorted) {
      const matches = (showAll || token !== "" || entry.featured) && entry.searchText.includes(token);
      entry.row.hidden = !matches;
      visible += Number(matches);
      const result = entry.samples[selected] ?? [];
      for (const index of [0, 1, 2]) entry.row.cells[index + 1].textContent = result[index] ?? "Unavailable";
      body.append(entry.row);
    }
    status.textContent = `${visible} of ${rows.length} implementations`;
  }

  selector.addEventListener("change", updateFrameworks);
  search.addEventListener("input", updateFrameworks);
  toggle.addEventListener("click", () => {
    showAll = !showAll;
    toggle.setAttribute("aria-pressed", String(showAll));
    toggle.textContent = showAll
      ? "Show featured implementations"
      : `Show all ${rows.length} implementations`;
    updateFrameworks();
  });
  if (search.value.trim() !== "") updateFrameworks();
}

// 4-Submodule Tabs + Expand All Metrics
const tabButtons = Array.from(document.querySelectorAll("[data-bench-tab]"));
const tabPanels = Array.from(document.querySelectorAll("[data-bench-panel]"));
const expandAllBtn = document.querySelector("#bench-expand-all");
const tabStatus = document.querySelector("#bench-tab-status");
const totalMetricsCount = Number(expandAllBtn?.dataset.totalMetrics) || document.querySelectorAll("tr[data-metric-row]").length;
let activeTab = "ui";
let expandedAll = false;

// Live Browser Race Arena (MessageChannel-authenticated same-origin swim-lane frames)
const docsShell = document.querySelector(".docs-shell");
const submoduleSection = document.querySelector("#submodule-benchmarks");
const panelMap = new Map(tabPanels.map((panel) => [panel.dataset.benchPanel || "", panel]));
const metricButtonMap = new Map(
  Array.from(document.querySelectorAll("button[data-test-live]"), (btn) => [btn.dataset.testLive || "", btn])
);
const arena = document.querySelector("#bench-race-arena");
const arenaTitle = document.querySelector("#race-arena-title");
const arenaStatus = document.querySelector("#race-arena-status");
const targetSelect = document.querySelector("#race-target");
const scaleSelect = document.querySelector("#race-scale");
const runBtn = document.querySelector("#race-run-btn");
const closeBtn = document.querySelector("#race-close-btn");
const lanesHost = document.querySelector("#race-lanes-host");

const LANE_PROFILES = new Map([
  ["button", [
    { lib: "vespoli", label: "Vespoli model (static CSS, 0-level nesting)", vespoli: true },
    { lib: "radix", label: "Static wrapper model (1-level nesting, 0 runtime CSS)", vespoli: false },
    { lib: "mui", label: "Runtime CSS-in-JS model (1-level nesting + style hash)", vespoli: false },
    { lib: "antd", label: "Nested CSSinJS model (2-level nesting + style hash)", vespoli: false }
  ]],
  ["datatable", [
    { lib: "vespoli", label: "Vespoli model (VirtualTable 40-row window + static CSS)", vespoli: true },
    { lib: "radix", label: "Unvirtualized static table model (1-level nesting)", vespoli: false },
    { lib: "mui", label: "Unvirtualized CSS-in-JS table model (1-level + hash)", vespoli: false },
    { lib: "antd", label: "Unvirtualized nested table model (2-level + hash)", vespoli: false }
  ]],
  ["select", [
    { lib: "vespoli", label: "Vespoli model (native <select> + <option>)", vespoli: true },
    { lib: "radix", label: "Composite listbox model (0 runtime CSS, 1-level item)", vespoli: false },
    { lib: "mui", label: "Composite listbox + runtime CSS-in-JS model", vespoli: false },
    { lib: "antd", label: "Composite listbox + nested CSSinJS model", vespoli: false }
  ]],
  ["state", [
    { lib: "vespoli", label: "Vespoli model (O(1) indexed slice dispatch)", vespoli: true },
    { lib: "mobx", label: "Proxy tracking model (per-slice wrapper)", vespoli: false },
    { lib: "zustand", label: "Linear subscriber scan model (single pass)", vespoli: false },
    { lib: "redux", label: "Broad reducer + selector model (full fan-out)", vespoli: false }
  ]],
  ["router", [
    { lib: "vespoli", label: "Vespoli model (O(1) static FS route trie)", vespoli: true },
    { lib: "tanstack", label: "Segment-split trie model", vespoli: false },
    { lib: "react-router", label: "Compiled RegExp scan model", vespoli: false },
    { lib: "nextjs", label: "Dynamic RegExp + params model", vespoli: false }
  ]],
  ["compiler", [
    { lib: "vespoli", label: "Vespoli model (1 coalesced bundle lookup, 0ms CSS)", vespoli: true },
    { lib: "nextjs-swc", label: "Split static manifest model (11 chunks, 0ms CSS)", vespoli: false },
    { lib: "vite-emotion", label: "Split chunks + CSS hash model (9 chunks)", vespoli: false },
    { lib: "webpack", label: "Multi-chunk + CSS injection model (14 chunks)", vespoli: false }
  ]]
]);

let laneStateMap = new Map();
let lastArenaTrigger = null;
let activeSession = null;
let raceRunSeq = 0;
let interruptedByPagehide = false;

function generateLaneId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function closeEntryPorts(entry) {
  try {
    entry.port.onmessage = null;
    entry.port.close();
  } catch {
    // Ignore already-closed port1.
  }
  if (!entry.transferred) {
    try {
      entry.port2.close();
    } catch {
      // Ignore already-closed port2.
    }
  }
}

function clearRaceSession() {
  if (activeSession) {
    window.clearTimeout(activeSession.timeoutId);
    if (activeSession.rafId) window.cancelAnimationFrame(activeSession.rafId);
    if (activeSession.launchTimerId) window.clearTimeout(activeSession.launchTimerId);
    if (activeSession.visibilityHandler) {
      document.removeEventListener("visibilitychange", activeSession.visibilityHandler);
    }
    activeSession = null;
  }
  for (const entry of laneStateMap.values()) {
    closeEntryPorts(entry);
  }
  laneStateMap.clear();
  lanesHost?.replaceChildren();
}

let activeMetricId = "";
let activeRaceOpen = false;
let lastSearch = window.location.search;
const validTabs = new Set(tabButtons.map((btn) => btn.dataset.benchTab || "ui"));

function hasValidOrigin() {
  return Boolean(window.location.origin && window.location.origin !== "null");
}

function writeBenchUrl(mode = "replace") {
  const params = new URLSearchParams(window.location.search);
  if (activeTab && activeTab !== "ui") params.set("tab", activeTab);
  else params.delete("tab");
  if (expandedAll) params.set("all", "1");
  else params.delete("all");
  if (activeRaceOpen && targetSelect && scaleSelect) {
    const target = LANE_PROFILES.has(targetSelect.value) ? targetSelect.value : "button";
    params.set("race", target);
    params.set("scale", String(scaleSelect.value || "1000"));
    if (activeMetricId) params.set("metric", activeMetricId);
    else params.delete("metric");
  } else {
    params.delete("race");
    params.delete("scale");
    params.delete("metric");
  }
  const qs = params.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  if (nextUrl === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
  try {
    if (mode === "push") window.history.pushState(null, "", nextUrl);
    else window.history.replaceState(null, "", nextUrl);
    lastSearch = window.location.search;
  } catch {
    // Ignore history restrictions on non-standard schemes.
  }
}

function closeRaceArena(restoreFocus = false, urlMode = "push") {
  if (!arena) return;
  clearRaceSession();
  interruptedByPagehide = false;
  activeRaceOpen = false;
  activeMetricId = "";
  arena.hidden = true;
  submoduleSection?.append(arena);
  if (urlMode) writeBenchUrl(urlMode);
  if (restoreFocus && lastArenaTrigger && lastArenaTrigger.isConnected) {
    lastArenaTrigger.focus();
  }
}

function syncTabs(announce = false, urlMode = null) {
  for (const btn of tabButtons) {
    const isCurrent = btn.dataset.benchTab === activeTab;
    btn.setAttribute("aria-selected", String(isCurrent));
    btn.tabIndex = isCurrent ? 0 : -1;
  }
  for (const panel of tabPanels) {
    panel.hidden = !expandedAll && panel.dataset.benchPanel !== activeTab;
  }
  if (expandAllBtn) {
    expandAllBtn.setAttribute("aria-pressed", String(expandedAll));
  }
  if (announce && tabStatus) {
    tabStatus.textContent = expandedAll
      ? `Expanded all ${totalMetricsCount} metrics across all four submodules.`
      : `Showing ${activeTab} submodule benchmarks.`;
  }
  if (arena && !arena.hidden) {
    const hostPanel = arena.closest(".bench-panel");
    if (hostPanel && hostPanel.hidden) {
      closeRaceArena(false, null);
    }
  }
  if (urlMode) writeBenchUrl(urlMode);
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    expandedAll = false;
    activeTab = btn.dataset.benchTab || "ui";
    syncTabs(true, "push");
  });
  btn.addEventListener("keydown", (event) => {
    const idx = tabButtons.indexOf(btn);
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % tabButtons.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = tabButtons.length - 1;
    if (nextIdx < 0) return;
    event.preventDefault();
    expandedAll = false;
    activeTab = tabButtons[nextIdx].dataset.benchTab || "ui";
    syncTabs(true, "replace");
    tabButtons[nextIdx].focus();
  });
}

expandAllBtn?.addEventListener("click", () => {
  expandedAll = !expandedAll;
  syncTabs(true, "push");
});

function selectOptionIfPresent(selectEl, value, fallbackValue = null) {
  if (!selectEl) return;
  const exists = Array.from(selectEl.options).some((opt) => opt.value === value);
  if (exists) {
    selectEl.value = value;
  } else if (fallbackValue !== null && Array.from(selectEl.options).some((opt) => opt.value === fallbackValue)) {
    selectEl.value = fallbackValue;
  }
}

function readActiveTheme() {
  return docsShell?.dataset.theme === "light" ? "light" : "dark";
}

function broadcastThemeToLanes() {
  if (!hasValidOrigin()) return;
  const theme = readActiveTheme();
  for (const entry of laneStateMap.values()) {
    try {
      entry.frame.contentWindow?.postMessage({ type: "race-theme", theme }, window.location.origin);
    } catch {
      // Ignore detached or cross-state frames.
    }
  }
}

if (docsShell && typeof MutationObserver === "function") {
  new MutationObserver(() => broadcastThemeToLanes()).observe(docsShell, {
    attributes: true,
    attributeFilter: ["data-theme"]
  });
}

function summarizeCompletedRace(session) {
  if (!session || activeSession !== session || session.timedOut) return;
  const all = Array.from(laneStateMap.values());
  if (all.length === 0 || !all.every((item) => item.done) || !arenaStatus) return;
  window.clearTimeout(session.timeoutId);
  session.timeoutId = 0;
  if (session.visibilityHandler) {
    document.removeEventListener("visibilitychange", session.visibilityHandler);
    session.visibilityHandler = null;
  }
  const succeeded = all.filter((item) => !item.failed && Number.isFinite(item.execMs));
  if (succeeded.length === 0) {
    arenaStatus.textContent = "All swim-lane frames failed to load. Click Run Fresh Race to retry.";
    return;
  }
  const sorted = succeeded.slice().sort((a, b) => a.execMs - b.execMs);
  const winner = sorted[0];
  const slowest = sorted[sorted.length - 1];
  const spread = slowest.execMs - winner.execMs;
  const winnerPaint = winner.paintTimedOut
    ? "paint paused (offscreen)"
    : `${winner.paintMs.toFixed(2)} ms paint`;

  for (const lane of succeeded) {
    const paintText = lane.paintTimedOut
      ? "paint paused"
      : `paint ${lane.paintMs.toFixed(2)} ms`;
    if (lane === winner && spread >= 0.1) {
      lane.timeEl.textContent = `WINNER | exec ${lane.execMs.toFixed(2)} ms | ${paintText}`;
    } else if (spread >= 0.1 && winner.execMs >= 0.05) {
      const ratio = (lane.execMs / winner.execMs).toFixed(1);
      lane.timeEl.textContent = `exec ${lane.execMs.toFixed(2)} ms | ${paintText} (${ratio}x)`;
    } else {
      lane.timeEl.textContent = `exec ${lane.execMs.toFixed(2)} ms | ${paintText}`;
    }
  }

  const failedCount = all.length - succeeded.length;
  const failedSuffix = failedCount > 0 ? ` (${failedCount} ${failedCount === 1 ? "lane" : "lanes"} failed to load)` : "";
  if (spread < 0.1) {
    arenaStatus.textContent = `Race complete -- Within timer resolution (tie: ${winner.execMs.toFixed(2)} ms to ${slowest.execMs.toFixed(2)} ms exec; ranked by exec time)${failedSuffix}.`;
    return;
  }
  const marginText = winner.execMs < 0.05
    ? (slowest.execMs >= 0.5 ? ">10x faster than slowest lane" : `${spread.toFixed(2)} ms faster than slowest lane`)
    : `${(slowest.execMs / winner.execMs).toFixed(1)}x faster than slowest lane`;
  arenaStatus.textContent = `Race complete -- Fastest by exec: ${winner.profile.label} (${winner.execMs.toFixed(2)} ms exec / ${winnerPaint}, ${marginText})${failedSuffix}.`;
}

function launchRace(labelText) {
  if (!arena || !lanesHost || !targetSelect || !scaleSelect) return;
  clearRaceSession();
  interruptedByPagehide = false;
  const target = LANE_PROFILES.has(targetSelect.value) ? targetSelect.value : "button";
  const targetLabel = targetSelect.selectedOptions?.[0]?.textContent || target;
  const scale = Math.max(50, Math.min(5000, Number(scaleSelect.value) || 1000));
  const profiles = LANE_PROFILES.get(target) || LANE_PROFILES.get("button");
  const rotation = raceRunSeq % profiles.length;
  const runId = raceRunSeq;
  raceRunSeq += 1;

  arena.hidden = false;
  if (arenaTitle) {
    arenaTitle.textContent = `Live Browser Race Arena -- ${labelText || targetLabel}`;
  }
  if (!hasValidOrigin()) {
    if (arenaStatus) {
      arenaStatus.textContent = "Live Race Arena requires an HTTP(S) origin to communicate with same-origin swim-lane frames.";
    }
    return;
  }
  if (arenaStatus) {
    arenaStatus.textContent = `Running 4 sequential same-origin swim-lane frames (${target}, scale=${scale.toLocaleString("en-US")})...`;
  }

  const session = {
    id: runId,
    timedOut: false,
    timeoutId: 0,
    rafId: 0,
    launchTimerId: 0,
    visibilityHandler: null,
    cursor: 0,
    ordered: []
  };
  activeSession = session;

  const isCurrentSession = () => activeSession === session && !session.timedOut;
  const pendingLaunch = [];
  let settledCount = 0;

  function markLaneFailed(entry) {
    entry.failed = true;
    entry.done = true;
    entry.progress.value = 0;
    entry.timeEl.textContent = "load failed";
    closeEntryPorts(entry);
  }

  function runNextLane() {
    if (!isCurrentSession()) return;
    while (session.cursor < session.ordered.length) {
      const item = session.ordered[session.cursor];
      session.cursor += 1;
      if (!laneStateMap.has(item.laneId) || item.entry.transferred || item.entry.done || item.entry.failed) {
        continue;
      }
      const win = item.frame.contentWindow;
      if (!win) {
        markLaneFailed(item.entry);
        continue;
      }
      try {
        win.postMessage(
          { type: "race-init", laneId: item.laneId, lib: item.profile.lib, target, scale, theme: readActiveTheme() },
          window.location.origin,
          [item.channel.port2]
        );
        item.entry.transferred = true;
        return;
      } catch {
        markLaneFailed(item.entry);
      }
    }
    summarizeCompletedRace(session);
  }

  function scheduleNextStep() {
    if (!isCurrentSession()) return;
    if (session.rafId) {
      window.cancelAnimationFrame(session.rafId);
      session.rafId = 0;
    }
    if (session.launchTimerId) {
      window.clearTimeout(session.launchTimerId);
      session.launchTimerId = 0;
    }
    if (document.hidden) {
      session.launchTimerId = window.setTimeout(() => {
        session.launchTimerId = 0;
        runNextLane();
      }, 0);
    } else {
      session.rafId = window.requestAnimationFrame(() => {
        session.rafId = 0;
        runNextLane();
      });
    }
  }

  session.visibilityHandler = () => {
    if (!isCurrentSession()) return;
    if (document.hidden && session.rafId) {
      window.cancelAnimationFrame(session.rafId);
      session.rafId = 0;
      session.launchTimerId = window.setTimeout(() => {
        session.launchTimerId = 0;
        runNextLane();
      }, 0);
    }
  };
  document.addEventListener("visibilitychange", session.visibilityHandler);

  for (const profile of profiles) {
    const laneId = generateLaneId();
    const channel = new MessageChannel();

    const card = document.createElement("article");
    card.className = profile.vespoli ? "bench-lane bench-lane--vespoli" : "bench-lane";

    const head = document.createElement("div");
    head.className = "bench-lane-head";
    const nameEl = document.createElement("h4");
    nameEl.className = "bench-lane-name";
    nameEl.textContent = profile.label;
    const timeEl = document.createElement("span");
    timeEl.className = "bench-lane-time";
    timeEl.textContent = "queued";
    head.append(nameEl, timeEl);

    const progress = document.createElement("progress");
    progress.className = profile.vespoli ? "bench-bar bench-bar--vespoli" : "bench-bar";
    progress.max = 100;
    progress.value = 5;
    progress.setAttribute("aria-label", `${profile.label} progress`);

    const frame = document.createElement("iframe");
    frame.className = "bench-lane-frame";
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.setAttribute("title", `${profile.label} benchmark swim lane`);

    const entry = {
      profile,
      timeEl,
      progress,
      frame,
      port: channel.port1,
      port2: channel.port2,
      transferred: false,
      done: false,
      failed: false,
      paintTimedOut: false,
      paintMs: null,
      execMs: null
    };
    laneStateMap.set(laneId, entry);

    channel.port1.onmessage = (event) => {
      if (!isCurrentSession()) return;
      const data = event.data;
      if (!data || typeof data !== "object" || data.laneId !== laneId || entry.done) return;
      if (data.type === "race-progress") {
        const pct = Number(data.pct);
        const elapsed = Number(data.elapsedMs);
        if (Number.isFinite(pct)) entry.progress.value = Math.max(0, Math.min(95, pct));
        if (Number.isFinite(elapsed) && elapsed >= 0) entry.timeEl.textContent = `${elapsed.toFixed(2)} ms...`;
      } else if (data.type === "race-done") {
        const execMs = Number(data.execMs);
        const timedOut = Boolean(data.paintTimedOut);
        const paintMs = timedOut ? null : Number(data.paintMs);
        if (!Number.isFinite(execMs) || execMs < 0) return;
        if (!timedOut && (!Number.isFinite(paintMs) || paintMs < 0)) return;
        entry.done = true;
        entry.execMs = execMs;
        entry.paintMs = paintMs;
        entry.paintTimedOut = timedOut;
        entry.progress.value = 100;
        entry.timeEl.textContent = timedOut
          ? `exec ${execMs.toFixed(2)} ms | paint paused (offscreen)`
          : `exec ${execMs.toFixed(2)} ms | paint ${paintMs.toFixed(2)} ms`;
        channel.port1.onmessage = null;
        channel.port1.close();
        if (Array.from(laneStateMap.values()).every((item) => item.done)) {
          summarizeCompletedRace(session);
        } else {
          scheduleNextStep();
        }
      }
    };

    const onLoad = () => {
      if (!isCurrentSession() || !laneStateMap.has(laneId) || entry.failed) return;
      settledCount += 1;
      if (settledCount >= pendingLaunch.length) {
        scheduleNextStep();
      }
    };

    const onError = () => {
      if (!isCurrentSession() || !laneStateMap.has(laneId) || entry.done) return;
      markLaneFailed(entry);
      settledCount += 1;
      if (settledCount >= pendingLaunch.length) {
        if (Array.from(laneStateMap.values()).every((item) => item.done)) {
          summarizeCompletedRace(session);
        } else {
          scheduleNextStep();
        }
      }
    };

    card.append(head, progress);
    lanesHost.append(card);
    pendingLaunch.push({ card, frame, onLoad, onError, laneId, profile, channel, entry });
  }

  for (let i = 0; i < pendingLaunch.length; i++) {
    const item = pendingLaunch[(i + rotation) % pendingLaunch.length];
    session.ordered.push(item);
    item.frame.addEventListener("load", item.onLoad, { once: true });
    item.frame.addEventListener("error", item.onError, { once: true });
    item.frame.src = "race-lane.html";
    item.card.append(item.frame);
  }

  session.timeoutId = window.setTimeout(() => {
    if (activeSession !== session || session.timedOut) return;
    const pending = Array.from(laneStateMap.values()).filter((item) => !item.done);
    if (pending.length > 0 && arenaStatus) {
      session.timedOut = true;
      if (session.rafId) {
        window.cancelAnimationFrame(session.rafId);
        session.rafId = 0;
      }
      if (session.launchTimerId) {
        window.clearTimeout(session.launchTimerId);
        session.launchTimerId = 0;
      }
      if (session.visibilityHandler) {
        document.removeEventListener("visibilitychange", session.visibilityHandler);
        session.visibilityHandler = null;
      }
      for (const item of pending) {
        closeEntryPorts(item);
        try {
          item.frame.src = "about:blank";
          item.frame.remove();
        } catch {
          // Ignore already-detached frame.
        }
        item.progress.value = 0;
        item.timeEl.textContent = "timed out";
      }
      arenaStatus.textContent = "One or more swim-lane frames did not complete within 12s. Keep the tab active and click Run Fresh Race to retry.";
    }
  }, 12000);
}

function mountArenaInPanel(sub) {
  const hostPanel = panelMap.get(sub || activeTab) || submoduleSection;
  hostPanel?.append(arena);
}

function mountArenaForButton(btn, urlMode = "push") {
  if (!arena || !targetSelect || !scaleSelect) return;
  lastArenaTrigger = btn;
  const sub = btn.dataset.raceSubmodule || btn.dataset.runSection || activeTab;
  if (validTabs.has(sub)) {
    activeTab = sub;
    syncTabs(false, null);
  }
  const target = btn.dataset.raceTarget || "button";
  const scale = btn.dataset.raceScale || "1000";
  const label = btn.dataset.raceLabel || `${btn.dataset.runSection || "ecosystem"} submodule race`;
  activeMetricId = btn.dataset.testLive || "";
  activeRaceOpen = true;
  selectOptionIfPresent(targetSelect, target, "button");
  selectOptionIfPresent(scaleSelect, scale, "1000");

  const nearestPanel = btn.closest(".bench-panel");
  if (nearestPanel) nearestPanel.append(arena);
  else mountArenaInPanel(sub);
  if (urlMode) writeBenchUrl(urlMode);
  launchRace(label);
  arena.scrollIntoView({ behavior: "auto", block: "start" });
  arenaTitle?.focus({ preventScroll: true });
}

function isReloadNavigation() {
  try {
    const entries = performance.getEntriesByType?.("navigation");
    return Boolean(entries && entries[0] && entries[0].type === "reload");
  } catch {
    return false;
  }
}

function restoreBenchFromUrl(allowAutoRun = false, shouldScroll = false) {
  lastSearch = window.location.search;
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get("tab") || "ui";
  activeTab = validTabs.has(rawTab) ? rawTab : "ui";
  expandedAll = params.get("all") === "1";

  const raceParam = params.get("race");
  const metricParam = params.get("metric") || "";
  const candidateBtn = metricParam ? (metricButtonMap.get(metricParam) || null) : null;
  const metricBtn = candidateBtn && candidateBtn.dataset.raceTarget === raceParam ? candidateBtn : null;
  const metricSub = metricBtn?.dataset.raceSubmodule;
  if (raceParam && LANE_PROFILES.has(raceParam) && metricSub && validTabs.has(metricSub)) {
    activeTab = metricSub;
  }

  syncTabs(false, null);

  if (raceParam && LANE_PROFILES.has(raceParam) && arena && targetSelect && scaleSelect) {
    const scaleParam = params.get("scale") || "1000";
    activeMetricId = metricBtn ? metricParam : "";
    activeRaceOpen = true;
    selectOptionIfPresent(targetSelect, raceParam, "button");
    selectOptionIfPresent(scaleSelect, scaleParam, "1000");
    mountArenaInPanel(metricSub && validTabs.has(metricSub) ? metricSub : activeTab);
    const label = metricBtn?.dataset.raceLabel || targetSelect.selectedOptions?.[0]?.textContent || raceParam;
    if (allowAutoRun) {
      launchRace(label);
    } else {
      clearRaceSession();
      arena.hidden = false;
      if (arenaTitle) {
        arenaTitle.textContent = `Live Browser Race Arena -- ${label}`;
      }
      if (arenaStatus) {
        arenaStatus.textContent = "Restored race settings from URL -- click Run Fresh Race to execute 4 swim-lane frames.";
      }
    }
    if (shouldScroll) {
      arena.scrollIntoView({ behavior: "auto", block: "start" });
    }
  } else if (arena && !arena.hidden) {
    closeRaceArena(false, null);
  }
  writeBenchUrl("replace");
}

document.addEventListener("click", (event) => {
  const trigger = event.target?.closest?.("[data-test-live], [data-run-section]");
  if (!trigger) return;
  mountArenaForButton(trigger, "push");
});

targetSelect?.addEventListener("change", () => {
  activeMetricId = "";
  if (arenaTitle) {
    const label = targetSelect.selectedOptions?.[0]?.textContent || targetSelect.value;
    arenaTitle.textContent = `Live Browser Race Arena -- ${label}`;
  }
  if (activeRaceOpen) writeBenchUrl("replace");
});

scaleSelect?.addEventListener("change", () => {
  if (activeRaceOpen) writeBenchUrl("replace");
});

runBtn?.addEventListener("click", () => {
  activeRaceOpen = true;
  writeBenchUrl("replace");
  const label = metricButtonMap.get(activeMetricId)?.dataset.raceLabel;
  launchRace(label);
  if (arena) {
    const rect = arena.getBoundingClientRect();
    if (rect.top < 64 || rect.bottom > window.innerHeight) {
      arena.scrollIntoView({ behavior: "auto", block: "start" });
    }
  }
});
closeBtn?.addEventListener("click", () => closeRaceArena(true, "push"));

window.addEventListener("pagehide", () => {
  if (activeSession && Array.from(laneStateMap.values()).some((item) => !item.done)) {
    interruptedByPagehide = true;
    clearRaceSession();
  }
});

window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  broadcastThemeToLanes();
  if (interruptedByPagehide && activeRaceOpen && arena) {
    interruptedByPagehide = false;
    arena.hidden = false;
    if (arenaStatus) {
      arenaStatus.textContent = "Page restored -- click Run Fresh Race to execute 4 swim-lane frames.";
    }
  }
});

window.addEventListener("popstate", () => {
  if (window.location.search === lastSearch) return;
  restoreBenchFromUrl(false, false);
});
if (window.location.search) {
  const reloaded = isReloadNavigation();
  restoreBenchFromUrl(reloaded, reloaded);
}


