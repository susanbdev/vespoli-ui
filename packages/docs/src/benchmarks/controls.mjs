// Benchmarks page controller: 4-submodule tabs, Expand All toggle,
// MessageChannel-authenticated sandbox="allow-scripts" iframe race arena,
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
      return first - second || a.searchText.localeCompare(b.searchText);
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
    updateFrameworks();
  });
}

// 4-Submodule Tabs + Expand All Metrics
const tabButtons = Array.from(document.querySelectorAll("[data-bench-tab]"));
const tabPanels = Array.from(document.querySelectorAll("[data-bench-panel]"));
const expandAllBtn = document.querySelector("#bench-expand-all");
const tabStatus = document.querySelector("#bench-tab-status");
const totalMetricsCount = Number(expandAllBtn?.dataset.totalMetrics) || document.querySelectorAll("tr[data-metric-row]").length;
let activeTab = "ui";
let expandedAll = false;

function syncTabs(announce = false) {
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
      cleanupRaceSession();
      arena.hidden = true;
      document.querySelector("#submodule-benchmarks")?.append(arena);
    }
  }
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    expandedAll = false;
    activeTab = btn.dataset.benchTab || "ui";
    syncTabs(true);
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
    syncTabs(true);
    tabButtons[nextIdx].focus();
  });
}

expandAllBtn?.addEventListener("click", () => {
  expandedAll = !expandedAll;
  syncTabs(true);
});

// Live Browser Race Arena (MessageChannel-authenticated sandbox="allow-scripts" swim lanes)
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
    { lib: "vespoli", label: "Vespoli (@susanbdev/ui -- static CSS, 0 B runtime)", vespoli: true },
    { lib: "radix", label: "Headless / Radix baseline (styled wrapper)", vespoli: false },
    { lib: "mui", label: "MUI / Emotion runtime CSS-in-JS model", vespoli: false },
    { lib: "antd", label: "Ant Design nested wrapper + CSSinJS model", vespoli: false }
  ]],
  ["datatable", [
    { lib: "vespoli", label: "Vespoli (@susanbdev/ui VirtualTable + static CSS)", vespoli: true },
    { lib: "radix", label: "shadcn / Radix unvirtualized table model", vespoli: false },
    { lib: "mui", label: "MUI Emotion table model", vespoli: false },
    { lib: "antd", label: "Ant Design heavy table cell wrapper model", vespoli: false }
  ]],
  ["select", [
    { lib: "vespoli", label: "Vespoli (native <Select>, 0 JS portal overhead)", vespoli: true },
    { lib: "radix", label: "Radix / React Aria composite listbox model", vespoli: false },
    { lib: "mui", label: "MUI Emotion Select model", vespoli: false },
    { lib: "antd", label: "Ant Design Select model", vespoli: false }
  ]],
  ["state", [
    { lib: "vespoli", label: "Vespoli (@susanbdev/state -- O(1) slice subscribe)", vespoli: true },
    { lib: "zustand", label: "Zustand / Jotai selector scan model", vespoli: false },
    { lib: "mobx", label: "MobX / Valtio proxy tracking model", vespoli: false },
    { lib: "redux", label: "Redux Toolkit broad subscriber fan-out model", vespoli: false }
  ]],
  ["router", [
    { lib: "vespoli", label: "Vespoli (@susanbdev/router -- static FS trie + cache hit)", vespoli: true },
    { lib: "tanstack", label: "TanStack Router match model", vespoli: false },
    { lib: "react-router", label: "React Router v7 route scan model", vespoli: false },
    { lib: "nextjs", label: "Next.js App Router RSC waterfall model", vespoli: false }
  ]],
  ["compiler", [
    { lib: "vespoli", label: "Vespoli (@susanbdev/compiler -- 1 cache hit, 0ms CSS)", vespoli: true },
    { lib: "vite-emotion", label: "Vite + Emotion runtime CSS generation model", vespoli: false },
    { lib: "nextjs-swc", label: "Next.js SWC + 11 split chunk waterfall model", vespoli: false },
    { lib: "webpack", label: "Webpack 14-chunk + runtime CSS-in-JS model", vespoli: false }
  ]]
]);

let laneStateMap = new Map();
let lastArenaTrigger = null;
let raceTimeoutId = 0;

function generateLaneId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function cleanupRaceSession() {
  window.clearTimeout(raceTimeoutId);
  raceTimeoutId = 0;
  for (const entry of laneStateMap.values()) {
    try {
      entry.port.onmessage = null;
      entry.port.close();
    } catch {
      // Ignore already-closed port.
    }
  }
  laneStateMap.clear();
  lanesHost?.replaceChildren();
}

function selectOptionIfPresent(selectEl, value) {
  if (!selectEl) return;
  const exists = Array.from(selectEl.options).some((opt) => opt.value === value);
  if (exists) selectEl.value = value;
}

function readActiveTheme() {
  return document.querySelector(".docs-shell")?.dataset.theme === "light" ? "light" : "dark";
}

function summarizeCompletedRace() {
  const all = Array.from(laneStateMap.values());
  if (all.length === 0 || !all.every((item) => item.done) || !arenaStatus) return;
  window.clearTimeout(raceTimeoutId);
  raceTimeoutId = 0;
  const sorted = all.slice().sort((a, b) => a.execMs - b.execMs);
  const winner = sorted[0];
  const slowest = sorted[sorted.length - 1];
  const speedText = winner.execMs < 0.05
    ? (slowest.execMs >= 0.5 ? ">10x faster" : "fastest")
    : `${(slowest.execMs / winner.execMs).toFixed(1)}x faster`;
  arenaStatus.textContent = `Race complete -- Fastest: ${winner.profile.label} (${winner.execMs.toFixed(2)} ms exec / ${winner.paintMs.toFixed(2)} ms paint, ${speedText} than slowest lane).`;
}

function launchRace(labelText) {
  if (!arena || !lanesHost || !targetSelect || !scaleSelect) return;
  cleanupRaceSession();
  const target = LANE_PROFILES.has(targetSelect.value) ? targetSelect.value : "button";
  const scale = Math.max(50, Math.min(5000, Number(scaleSelect.value) || 1000));
  const profiles = LANE_PROFILES.get(target) || LANE_PROFILES.get("button");
  const activeTheme = readActiveTheme();

  arena.hidden = false;
  if (arenaTitle && labelText) {
    arenaTitle.textContent = `Live Browser Race Arena -- ${labelText}`;
  }
  if (arenaStatus) {
    arenaStatus.textContent = `Running fresh isolated sandbox="allow-scripts" swim lanes (${target}, scale=${scale.toLocaleString("en-US")})...`;
  }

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
    timeEl.textContent = "0.00 ms";
    head.append(nameEl, timeEl);

    const progress = document.createElement("progress");
    progress.className = profile.vespoli ? "bench-bar bench-bar--vespoli" : "bench-bar";
    progress.max = 100;
    progress.value = 5;
    progress.setAttribute("aria-label", `${profile.label} progress`);

    const frame = document.createElement("iframe");
    frame.className = "bench-lane-frame";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("title", `${profile.label} isolated benchmark lane`);

    const entry = {
      profile,
      timeEl,
      progress,
      frame,
      port: channel.port1,
      done: false,
      paintMs: null,
      execMs: null
    };
    laneStateMap.set(laneId, entry);

    channel.port1.onmessage = (event) => {
      const data = event.data;
      if (!data || typeof data !== "object" || data.laneId !== laneId || entry.done) return;
      if (data.type === "race-progress") {
        const pct = Number(data.pct);
        const elapsed = Number(data.elapsedMs);
        if (Number.isFinite(pct)) entry.progress.value = Math.max(0, Math.min(95, pct));
        if (Number.isFinite(elapsed) && elapsed >= 0) entry.timeEl.textContent = `${elapsed.toFixed(2)} ms...`;
      } else if (data.type === "race-done") {
        const execMs = Number(data.execMs);
        const paintMs = Number(data.paintMs);
        if (!Number.isFinite(execMs) || execMs < 0 || !Number.isFinite(paintMs) || paintMs < 0) return;
        entry.done = true;
        entry.execMs = execMs;
        entry.paintMs = paintMs;
        entry.progress.value = 100;
        entry.timeEl.textContent = `exec ${execMs.toFixed(2)} ms | paint ${paintMs.toFixed(2)} ms`;
        channel.port1.close();
        summarizeCompletedRace();
      }
    };

    frame.addEventListener("load", () => {
      if (!laneStateMap.has(laneId)) return;
      try {
        frame.contentWindow?.postMessage(
          { type: "race-init", laneId, lib: profile.lib, target, scale, theme: activeTheme },
          "*",
          [channel.port2]
        );
      } catch {
        // Frame may have been removed before load completed.
      }
    }, { once: true });

    frame.src = "race-lane.html";
    card.append(head, progress, frame);
    lanesHost.append(card);
  }

  raceTimeoutId = window.setTimeout(() => {
    const pending = Array.from(laneStateMap.values()).filter((item) => !item.done);
    if (pending.length > 0 && arenaStatus) {
      arenaStatus.textContent = "Race timed out waiting for background tab animation frames. Keep the tab active and retry.";
    }
  }, 10000);
}

function mountArenaForButton(btn) {
  if (!arena || !targetSelect || !scaleSelect) return;
  lastArenaTrigger = btn;
  const target = btn.dataset.raceTarget || "button";
  const scale = btn.dataset.raceScale || "1000";
  const label = btn.dataset.raceLabel || `${btn.dataset.runSection || "ecosystem"} submodule race`;
  selectOptionIfPresent(targetSelect, target);
  selectOptionIfPresent(scaleSelect, scale);

  // Always mount outside horizontally scrolling tables so 320px/360px/768px never clip the arena.
  const hostPanel = btn.closest(".bench-panel");
  if (hostPanel) {
    hostPanel.append(arena);
  } else {
    const sectionCard = document.querySelector("#submodule-benchmarks");
    sectionCard?.append(arena);
  }
  launchRace(label);
  arena.scrollIntoView({ behavior: "auto", block: "start" });
  arenaTitle?.focus({ preventScroll: true });
}

document.addEventListener("click", (event) => {
  const trigger = event.target?.closest?.("[data-test-live], [data-run-section]");
  if (!trigger) return;
  const sub = trigger.dataset.raceSubmodule || trigger.dataset.runSection;
  if (sub && !expandedAll && trigger.closest("#bench-hero")) {
    activeTab = sub;
    syncTabs(false);
  }
  mountArenaForButton(trigger);
});

runBtn?.addEventListener("click", () => launchRace());
closeBtn?.addEventListener("click", () => {
  if (!arena) return;
  cleanupRaceSession();
  arena.hidden = true;
  const sectionCard = document.querySelector("#submodule-benchmarks");
  sectionCard?.append(arena);
  if (lastArenaTrigger && lastArenaTrigger.isConnected) {
    lastArenaTrigger.focus();
  }
});
