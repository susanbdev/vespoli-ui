// Instant filter and category chip controller for /docs/ui/ and /docs/components/ with URL state sync.
const filterInput = document.querySelector("#catalog-filter");
const chips = Array.from(document.querySelectorAll(".docs-cat-chip"));
const cards = Array.from(document.querySelectorAll(".docs-comp-card"));
const statusEl = document.querySelector("#catalog-count");
const emptyEl = document.querySelector("#catalog-empty");

const categoryLookup = new Map(
  chips.map((chip) => [(chip.dataset.category ?? "all").toLowerCase(), chip.dataset.category ?? "all"])
);
const cardEntries = cards.map((card) => ({
  card,
  category: card.dataset.category ?? "",
  hay: `${card.dataset.name ?? ""} ${card.dataset.element ?? ""} ${card.dataset.summary ?? ""} ${card.dataset.categoryLabel ?? ""}`.toLowerCase()
}));

let activeCategory = "all";
let announceTimer = 0;
let urlSyncTimer = 0;
let lastSearch = window.location.search;

function announceCount(visible) {
  if (statusEl) {
    statusEl.textContent = `Showing ${visible} of ${cardEntries.length} components`;
  }
}

function writeCatalogUrl(mode = "replace") {
  window.clearTimeout(urlSyncTimer);
  urlSyncTimer = 0;
  const params = new URLSearchParams(window.location.search);
  const query = (filterInput?.value ?? "").trim().slice(0, 128);
  if (activeCategory && activeCategory !== "all") params.set("cat", activeCategory);
  else params.delete("cat");
  if (query) params.set("q", query);
  else params.delete("q");
  const qs = params.toString();
  const nextSearch = qs ? `?${qs}` : "";
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  if (nextUrl === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
  try {
    if (mode === "push") window.history.pushState(null, "", nextUrl);
    else window.history.replaceState(null, "", nextUrl);
    lastSearch = window.location.search;
  } catch {
    // Ignore history restrictions on non-standard schemes.
  }
}

function syncChipStates() {
  for (const btn of chips) {
    btn.setAttribute("aria-pressed", String((btn.dataset.category ?? "all") === activeCategory));
  }
}

function updateCatalog(immediateStatus = false, syncUrl = null) {
  const query = (filterInput?.value ?? "").trim().slice(0, 128).toLowerCase();
  let visible = 0;
  for (const entry of cardEntries) {
    const matchesCat = activeCategory === "all" || entry.category === activeCategory;
    const matchesText = !query || entry.hay.includes(query);
    const show = matchesCat && matchesText;
    entry.card.hidden = !show;
    if (show) visible += 1;
  }
  if (emptyEl) emptyEl.hidden = visible > 0;
  window.clearTimeout(announceTimer);
  if (immediateStatus) {
    if (syncUrl) writeCatalogUrl(syncUrl);
    announceCount(visible);
  } else {
    if (syncUrl === "push") {
      writeCatalogUrl("push");
    } else if (syncUrl === "replace") {
      window.clearTimeout(urlSyncTimer);
      urlSyncTimer = window.setTimeout(() => writeCatalogUrl("replace"), 150);
    }
    announceTimer = window.setTimeout(() => announceCount(visible), 250);
  }
}

function restoreCatalogFromUrl() {
  lastSearch = window.location.search;
  const params = new URLSearchParams(window.location.search);
  const rawCat = (params.get("cat") ?? "all").trim().toLowerCase();
  activeCategory = categoryLookup.get(rawCat) ?? "all";
  if (filterInput) {
    filterInput.value = (params.get("q") ?? "").trim().slice(0, 128);
  }
  syncChipStates();
  updateCatalog(true, null);
  writeCatalogUrl("replace");
}

filterInput?.addEventListener("input", () => updateCatalog(false, "replace"));
filterInput?.addEventListener("change", () => writeCatalogUrl("replace"));
filterInput?.addEventListener("search", () => updateCatalog(true, "replace"));

for (const chip of chips) {
  chip.addEventListener("click", () => {
    if (urlSyncTimer) writeCatalogUrl("replace");
    activeCategory = chip.dataset.category ?? "all";
    syncChipStates();
    updateCatalog(true, "push");
  });
}

window.addEventListener("popstate", () => {
  if (window.location.search === lastSearch) return;
  restoreCatalogFromUrl();
});

if (window.location.search) {
  restoreCatalogFromUrl();
} else if ((filterInput?.value ?? "").trim() !== "") {
  updateCatalog(true, "replace");
}


