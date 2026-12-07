const selector = document.querySelector("#framework-operation");
const search = document.querySelector("#framework-query");
const toggle = document.querySelector("#all-implementations");
const body = document.querySelector("#framework-rows");
const status = document.querySelector("#framework-count");
const medianLabel = document.querySelector("#framework-median");
const p95Label = document.querySelector("#framework-p95");

const rows = Array.from(body.rows, (row) => ({
  row, searchText: row.dataset.implementation.toLowerCase(),
  featured: row.dataset.featured === "true", samples: JSON.parse(row.dataset.samples)
}));
let showAll = false;

function update() {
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

selector.addEventListener("change", update);
search.addEventListener("input", update);
toggle.addEventListener("click", () => {
  showAll = !showAll;
  toggle.setAttribute("aria-pressed", String(showAll));
  toggle.textContent = showAll ? "Show major implementations" : `Show all ${rows.length} implementations`;
  update();
});
