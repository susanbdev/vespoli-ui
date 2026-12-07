const filter = document.querySelector("#dashboard-filter");
const previous = document.querySelector("#dashboard-back");
const next = document.querySelector("#dashboard-next");
const status = document.querySelector("#dashboard-status");
const rows = Array.from(document.querySelectorAll("#dashboard-table tbody tr"));
const size = 3;
let page = 0;

function update() {
  const query = filter.value.trim().toLowerCase();
  const matching = rows.filter((row) => row.textContent.toLowerCase().includes(query));
  const start = page * size;
  const visible = new Set(matching.slice(start, start + size));
  for (const row of rows) row.hidden = !visible.has(row);
  previous.disabled = page === 0;
  next.disabled = start + size >= matching.length;
  status.textContent = matching.length
    ? `Showing ${start + 1}-${Math.min(start + size, matching.length)} of ${matching.length}`
    : "No matching deployments.";
}

filter.addEventListener("input", () => { page = 0; update(); });
previous.addEventListener("click", () => { page -= 1; update(); });
next.addEventListener("click", () => { page += 1; update(); });
for (const controls of document.querySelectorAll("[data-dashboard-controls]")) controls.hidden = false;
update();
