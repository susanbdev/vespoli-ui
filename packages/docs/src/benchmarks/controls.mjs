// Benchmarks page controller: 4-submodule tabs, Expand All 46 toggle,
// live sandboxed iframe race arena, and retained js-framework-benchmark table filter.

const selector = document.querySelector("#framework-operation");
const search = document.querySelector("#framework-query");
const toggle = document.querySelector("#all-implementations");
const body = document.querySelector("#framework-rows");
const status = document.querySelector("#framework-count");
const medianLabel = document.querySelector("#framework-median");
const p95Label = document.querySelector("#framework-p95");

if (selector && search && toggle && body && status && medianLabel && p95Label) {
  const rows = Array.from(body.rows, (row) => ({
    row,
    searchText: row.dataset.implementation.toLowerCase(),
    featured: row.dataset.featured === "true",
    samples: JSON.parse(row.dataset.samples)
  }));
  let showAll = false;

  function updateFrameworks() {
    const selected = Number(selector.value);
    const token = search.value.trim().toLowerCase();
    const unit = selector.selectedOptions[0].textContent.match(/\(([^)]+)\)$/)?.[1];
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
    toggle.textContent = showAll ? "Show major implementations" : `Show all ${rows.length} implementations`;
    updateFrameworks();
  });
}

// 4-Submodule Tabs + Expand All 46 Metrics
const tabButtons = Array.from(document.querySelectorAll("[data-bench-tab]"));
const tabPanels = Array.from(document.querySelectorAll("[data-bench-panel]"));
const expandAllBtn = document.querySelector("#bench-expand-all");
let activeTab = "ui";
let expandedAll = false;

function syncTabs() {
  for (const btn of tabButtons) {
    const isCurrent = btn.dataset.benchTab === activeTab;
    btn.setAttribute("aria-selected", String(expandedAll || isCurrent));
  }
  for (const panel of tabPanels) {
    panel.hidden = !expandedAll && panel.dataset.benchPanel !== activeTab;
  }
  if (expandAllBtn) {
    expandAllBtn.setAttribute("aria-pressed", String(expandedAll));
    expandAllBtn.textContent = expandedAll ? "Collapse to Submodule Tabs" : "Expand All 46 Metrics";
  }
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    expandedAll = false;
    activeTab = btn.dataset.benchTab || "ui";
    syncTabs();
  });
  btn.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const idx = tabButtons.indexOf(btn);
    const nextIdx = (idx + (event.key === "ArrowRight" ? 1 : -1) + tabButtons.length) % tabButtons.length;
    expandedAll = false;
    activeTab = tabButtons[nextIdx].dataset.benchTab || "ui";
    syncTabs();
    tabButtons[nextIdx].focus();
  });
}

expandAllBtn?.addEventListener("click", () => {
  expandedAll = !expandedAll;
  syncTabs();
});

// Live Browser Race Arena (sandbox="allow-scripts" isolated iframe swim lanes)
const arena = document.querySelector("#bench-race-arena");
const arenaTitle = document.querySelector("#race-arena-title");
const arenaStatus = document.querySelector("#race-arena-status");
const targetSelect = document.querySelector("#race-target");
const scaleSelect = document.querySelector("#race-scale");
const runBtn = document.querySelector("#race-run-btn");
const closeBtn = document.querySelector("#race-close-btn");
const lanesHost = document.querySelector("#race-lanes-host");

const LANE_PROFILES = {
  button: [
    { lib: "vespoli", label: "Vespoli (@susanbdev/ui -- static CSS, 0 B runtime)", vespoli: true },
    { lib: "radix", label: "Headless / Radix baseline (styled wrapper)", vespoli: false },
    { lib: "mui", label: "MUI / Emotion runtime CSS-in-JS model", vespoli: false },
    { lib: "antd", label: "Ant Design nested wrapper + CSSinJS model", vespoli: false }
  ],
  datatable: [
    { lib: "vespoli", label: "Vespoli (@susanbdev/ui VirtualTable + static CSS)", vespoli: true },
    { lib: "radix", label: "shadcn / Radix unvirtualized table model", vespoli: false },
    { lib: "mui", label: "MUI Emotion table model", vespoli: false },
    { lib: "antd", label: "Ant Design heavy table cell wrapper model", vespoli: false }
  ],
  select: [
    { lib: "vespoli", label: "Vespoli (native <Select>, 0 JS portal overhead)", vespoli: true },
    { lib: "radix", label: "Radix / React Aria composite listbox model", vespoli: false },
    { lib: "mui", label: "MUI Emotion Select model", vespoli: false },
    { lib: "antd", label: "Ant Design Select model", vespoli: false }
  ],
  state: [
    { lib: "vespoli", label: "Vespoli (@susanbdev/state -- O(1) slice subscribe)", vespoli: true },
    { lib: "zustand", label: "Zustand / Jotai selector scan model", vespoli: false },
    { lib: "mobx", label: "MobX / Valtio proxy tracking model", vespoli: false },
    { lib: "redux", label: "Redux Toolkit broad subscriber fan-out model", vespoli: false }
  ],
  router: [
    { lib: "vespoli", label: "Vespoli (@susanbdev/router -- static FS trie + cache hit)", vespoli: true },
    { lib: "tanstack", label: "TanStack Router match model", vespoli: false },
    { lib: "react-router", label: "React Router v7 route scan model", vespoli: false },
    { lib: "nextjs", label: "Next.js App Router RSC waterfall model", vespoli: false }
  ],
  compiler: [
    { lib: "vespoli", label: "Vespoli (@susanbdev/compiler -- 1 cache hit, 0ms CSS)", vespoli: true },
    { lib: "vite-emotion", label: "Vite + Emotion runtime CSS generation model", vespoli: false },
    { lib: "nextjs-swc", label: "Next.js SWC + 11 split chunk waterfall model", vespoli: false },
    { lib: "webpack", label: "Webpack 14-chunk + runtime CSS-in-JS model", vespoli: false }
  ]
};

let activeRaceSeq = 0;
let laneStateMap = new Map();
let activeInlineRow = null;

function detachInlineRow() {
  if (activeInlineRow) {
    activeInlineRow.remove();
    activeInlineRow = null;
  }
}

function launchRace(labelText) {
  if (!arena || !lanesHost || !targetSelect || !scaleSelect) return;
  activeRaceSeq += 1;
  const raceSeq = activeRaceSeq;
  const target = targetSelect.value || "button";
  const scale = Number(scaleSelect.value || "1000");
  const profiles = LANE_PROFILES[target] || LANE_PROFILES.button;

  arena.hidden = false;
  if (arenaTitle && labelText) {
    arenaTitle.textContent = `Live Browser Race Arena -- ${labelText}`;
  }
  if (arenaStatus) {
    arenaStatus.textContent = `Running fresh isolated sandbox="allow-scripts" swim lanes (${target}, scale=${scale.toLocaleString("en-US")})...`;
  }
  lanesHost.replaceChildren();
  laneStateMap = new Map();

  for (const profile of profiles) {
    const laneId = `r${raceSeq}-${profile.lib}`;
    const card = document.createElement("article");
    card.className = profile.vespoli ? "bench-lane bench-lane--vespoli" : "bench-lane";

    const head = document.createElement("div");
    head.className = "bench-lane-head";
    const nameEl = document.createElement("strong");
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
    const query = new URLSearchParams({
      run: "1",
      laneId,
      lib: profile.lib,
      target,
      scale: String(scale),
      nonce: String(raceSeq)
    });
    frame.src = `race-lane.html?${query.toString()}`;

    card.append(head, progress, frame);
    lanesHost.append(card);
    laneStateMap.set(laneId, {
      profile,
      timeEl,
      progress,
      done: false,
      paintMs: null,
      execMs: null
    });
  }
}

window.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object" || typeof data.laneId !== "string") return;
  const entry = laneStateMap.get(data.laneId);
  if (!entry) return;
  if (data.type === "race-progress") {
    entry.progress.value = Math.min(95, Number(data.pct) || 50);
    entry.timeEl.textContent = `${Number(data.elapsedMs).toFixed(2)} ms...`;
  } else if (data.type === "race-done") {
    entry.done = true;
    entry.paintMs = Number(data.paintMs);
    entry.execMs = Number(data.execMs);
    entry.progress.value = 100;
    entry.timeEl.textContent = `exec ${entry.execMs.toFixed(2)} ms | paint ${entry.paintMs.toFixed(2)} ms`;
    const all = Array.from(laneStateMap.values());
    if (all.every((item) => item.done) && arenaStatus) {
      const sorted = all.slice().sort((a, b) => a.execMs - b.execMs);
      const winner = sorted[0];
      const slowest = sorted[sorted.length - 1];
      const factor = winner.execMs > 0 ? (slowest.execMs / winner.execMs).toFixed(1) : "1.0";
      arenaStatus.textContent = `Race complete -- Fastest: ${winner.profile.label} (${winner.execMs.toFixed(2)} ms exec / ${winner.paintMs.toFixed(2)} ms paint, ${factor}x faster than slowest lane).`;
    }
  }
});

function mountArenaForButton(btn) {
  if (!arena || !targetSelect || !scaleSelect) return;
  const target = btn.dataset.raceTarget || "button";
  const scale = btn.dataset.raceScale || "1000";
  const label = btn.dataset.raceLabel || `${btn.dataset.runSection || "ecosystem"} submodule race`;
  targetSelect.value = target;
  scaleSelect.value = scale;

  detachInlineRow();
  const metricRow = btn.closest("tr[data-metric-row]");
  if (metricRow && metricRow.parentElement) {
    const tr = document.createElement("tr");
    tr.className = "bench-arena-row";
    const td = document.createElement("td");
    td.colSpan = metricRow.cells.length || 6;
    td.append(arena);
    tr.append(td);
    metricRow.after(tr);
    activeInlineRow = tr;
    const scroller = metricRow.closest(".benchmark-scroll");
    if (scroller) scroller.scrollLeft = 0;
  } else {
    const sectionCard = document.querySelector("#submodule-benchmarks");
    sectionCard?.append(arena);
  }
  launchRace(label);
  arena.scrollIntoView({ behavior: "auto", block: "nearest" });
}

document.addEventListener("click", (event) => {
  const trigger = event.target?.closest?.("[data-test-live], [data-run-section]");
  if (!trigger) return;
  const sub = trigger.dataset.raceSubmodule || trigger.dataset.runSection;
  if (sub && !expandedAll && trigger.closest("#bench-hero")) {
    activeTab = sub;
    syncTabs();
  }
  mountArenaForButton(trigger);
});

runBtn?.addEventListener("click", () => launchRace());
closeBtn?.addEventListener("click", () => {
  if (!arena) return;
  lanesHost?.replaceChildren();
  arena.hidden = true;
  const sectionCard = document.querySelector("#submodule-benchmarks");
  sectionCard?.append(arena);
  detachInlineRow();
});
