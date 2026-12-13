// Instant filter and category chip controller for /docs/ui/ and /docs/components/.
const filterInput = document.querySelector("#catalog-filter");
const chips = Array.from(document.querySelectorAll(".docs-cat-chip"));
const cards = Array.from(document.querySelectorAll(".docs-comp-card"));
const statusEl = document.querySelector("#catalog-count");
const emptyEl = document.querySelector("#catalog-empty");

let activeCategory = "all";
let announceTimer = 0;

function announceCount(visible) {
  if (statusEl) {
    statusEl.textContent = `Showing ${visible} of ${cards.length} components`;
  }
}

function updateCatalog(immediateStatus = false) {
  const query = (filterInput?.value ?? "").trim().toLowerCase();
  let visible = 0;
  for (const card of cards) {
    const matchesCat = activeCategory === "all" || card.dataset.category === activeCategory;
    const hay = `${card.dataset.name ?? ""} ${card.dataset.element ?? ""} ${card.dataset.summary ?? ""} ${card.dataset.categoryLabel ?? ""}`.toLowerCase();
    const matchesText = !query || hay.includes(query);
    const show = matchesCat && matchesText;
    card.hidden = !show;
    if (show) visible += 1;
  }
  if (emptyEl) emptyEl.hidden = visible > 0;
  window.clearTimeout(announceTimer);
  if (immediateStatus) {
    announceCount(visible);
  } else {
    announceTimer = window.setTimeout(() => announceCount(visible), 250);
  }
}

filterInput?.addEventListener("input", () => updateCatalog(false));

for (const chip of chips) {
  chip.addEventListener("click", () => {
    activeCategory = chip.dataset.category ?? "all";
    for (const btn of chips) {
      btn.setAttribute("aria-pressed", String(btn === chip));
    }
    updateCatalog(true);
  });
}

if ((filterInput?.value ?? "").trim() !== "") {
  updateCatalog(true);
}
