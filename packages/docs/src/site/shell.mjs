// Documentation shell controller: Cmd+K search, surface preview toggle, mobile drawer, TOC scroll-spy.
// Strictly CSP-safe: zero inline styles, zero eval, same-origin fetch only.

const shell = document.querySelector(".docs-shell");
const prefix = shell?.dataset.prefix ?? "";
const surfaceBtn = document.querySelector("#docs-surface-toggle");
const drawerToggle = document.querySelector("#docs-drawer-toggle");
const drawerClose = document.querySelector("#docs-drawer-close");
const sidebar = document.querySelector("#docs-sidebar");
const searchTrigger = document.querySelector("#docs-search-trigger");
const searchDialog = document.querySelector("#docs-search-dialog");
const searchInput = document.querySelector("#docs-search-input");
const searchResults = document.querySelector("#docs-search-results");
const searchStatus = document.querySelector("#docs-search-status");
const searchClose = document.querySelector("#docs-search-close");

function applySurfaceTheme(mode) {
  if (!shell) return;
  const resolved = mode === "light" ? "light" : "dark";
  shell.dataset.theme = resolved;
  if (surfaceBtn) {
    surfaceBtn.setAttribute("aria-pressed", String(resolved === "light"));
    surfaceBtn.textContent = resolved === "light" ? "Dark surface" : "Light surface";
  }
  try {
    window.localStorage.setItem("vespoli-docs-surface", resolved);
  } catch {
    // Storage may be restricted in private or sandboxed contexts.
  }
}

function readStoredSurface() {
  try {
    return window.localStorage.getItem("vespoli-docs-surface");
  } catch {
    return null;
  }
}

function initSurfaceToggle() {
  const stored = readStoredSurface();
  if (stored === "light" || stored === "dark") applySurfaceTheme(stored);
  surfaceBtn?.addEventListener("click", () => {
    const next = shell?.dataset.theme === "light" ? "dark" : "light";
    applySurfaceTheme(next);
  });
}

function setDrawerOpen(open) {
  if (!shell || !drawerToggle) return;
  shell.dataset.drawerOpen = open ? "true" : "false";
  drawerToggle.setAttribute("aria-expanded", String(open));
  if (open) {
    const firstLink = sidebar?.querySelector("a, button");
    firstLink?.focus();
  } else {
    drawerToggle.focus();
  }
}

function initMobileDrawer() {
  drawerToggle?.addEventListener("click", () => {
    setDrawerOpen(shell?.dataset.drawerOpen !== "true");
  });
  drawerClose?.addEventListener("click", () => setDrawerOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && shell?.dataset.drawerOpen === "true") {
      setDrawerOpen(false);
    }
  });
}

let cachedIndex = null;
let activeResultIdx = 0;

async function loadSearchIndex() {
  if (cachedIndex) return cachedIndex;
  try {
    const response = await fetch(`${prefix}search-index.json`);
    if (!response.ok) return [];
    cachedIndex = await response.json();
    return cachedIndex;
  } catch {
    return [];
  }
}

function renderSearchItems(items) {
  if (!searchResults || !searchStatus) return;
  searchResults.replaceChildren();
  activeResultIdx = 0;
  if (items.length === 0) {
    searchStatus.textContent = "No matching pages or primitives.";
    return;
  }
  searchStatus.textContent = `${items.length} result${items.length === 1 ? "" : "s"}`;
  const fragment = document.createDocumentFragment();
  items.slice(0, 24).forEach((item, idx) => {
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.className = "docs-search-item";
    link.href = `${prefix}${item.href}`;
    link.dataset.active = String(idx === 0);
    const title = document.createElement("span");
    title.className = "docs-search-item-title";
    title.textContent = item.title;
    const meta = document.createElement("span");
    meta.className = "docs-search-item-meta";
    meta.textContent = `${item.module} -- ${item.summary}`;
    link.append(title, meta);
    li.append(link);
    fragment.append(li);
  });
  searchResults.append(fragment);
}

function updateSearchSelection(delta) {
  if (!searchResults) return;
  const links = Array.from(searchResults.querySelectorAll("a.docs-search-item"));
  if (links.length === 0) return;
  activeResultIdx = (activeResultIdx + delta + links.length) % links.length;
  links.forEach((el, idx) => {
    el.dataset.active = String(idx === activeResultIdx);
  });
  links[activeResultIdx]?.scrollIntoView({ block: "nearest" });
}

async function openSearchModal() {
  if (!searchDialog || typeof searchDialog.showModal !== "function") return;
  if (!searchDialog.open) searchDialog.showModal();
  const entries = await loadSearchIndex();
  filterSearch(entries, searchInput?.value ?? "");
  searchInput?.focus();
  searchInput?.select();
}

function filterSearch(entries, rawQuery) {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    renderSearchItems(entries.slice(0, 16));
    return;
  }
  const scored = [];
  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    const hay = `${title} ${entry.module} ${entry.category ?? ""} ${entry.summary}`.toLowerCase();
    if (!hay.includes(query)) continue;
    const rank = title === query ? 0 : title.startsWith(query) ? 1 : title.includes(query) ? 2 : 3;
    scored.push([rank, entry]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title));
  renderSearchItems(scored.map((pair) => pair[1]));
}

function initSearch() {
  if (!searchDialog) return;
  searchTrigger?.addEventListener("click", () => { openSearchModal(); });
  searchClose?.addEventListener("click", () => { searchDialog.close(); });
  searchDialog.addEventListener("click", (event) => {
    if (event.target === searchDialog) searchDialog.close();
  });
  searchInput?.addEventListener("input", async () => {
    const entries = await loadSearchIndex();
    filterSearch(entries, searchInput.value);
  });
  searchInput?.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      updateSearchSelection(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      updateSearchSelection(-1);
    } else if (event.key === "Enter") {
      const current = searchResults?.querySelector('a.docs-search-item[data-active="true"]');
      if (current) {
        event.preventDefault();
        window.location.assign(current.href);
      }
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (searchDialog.open) searchDialog.close();
      else openSearchModal();
    }
  });
}

function initScrollSpy() {
  const tocLinks = Array.from(document.querySelectorAll(".docs-toc a[href^='#']"));
  if (tocLinks.length === 0 || typeof IntersectionObserver === "undefined") return;
  const targetMap = new Map();
  for (const link of tocLinks) {
    const id = link.getAttribute("href")?.slice(1);
    const heading = id ? document.getElementById(id) : null;
    if (heading) targetMap.set(heading, link);
  }
  if (targetMap.size === 0) return;

  function markActive(activeLink) {
    for (const link of tocLinks) {
      const isCurrent = link === activeLink;
      link.dataset.active = String(isCurrent);
      if (isCurrent) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }

  markActive(tocLinks[0]);
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible.length > 0) {
        const link = targetMap.get(visible[0].target);
        if (link) markActive(link);
      }
    },
    { rootMargin: "-80px 0px -65% 0px", threshold: 0 }
  );
  for (const heading of targetMap.keys()) observer.observe(heading);
}

initSurfaceToggle();
initMobileDrawer();
initSearch();
initScrollSpy();
