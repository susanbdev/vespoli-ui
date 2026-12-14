// Documentation shell controller: Cmd+K ARIA 1.2 combobox search, surface toggle,
// accessible mobile focus-trapped drawer, and hash/bottom-aware TOC scroll-spy.
// Strictly CSP-safe: zero inline styles, zero eval, same-origin validated URLs only.

const SAFE_PREFIX = /^(?:\.\.\/)*$/;
const SAFE_ENTRY_HREF = /^(?:\.\/|[A-Za-z0-9_-][A-Za-z0-9_./-]*)$/;

const shell = document.querySelector(".docs-shell");
const skipEl = document.querySelector(".docs-skip");
const headerEl = document.querySelector(".docs-header");
const mainEl = document.querySelector("#main");
const tocEl = document.querySelector(".docs-toc");
const rawPrefix = shell?.dataset.prefix ?? "";
const prefix = SAFE_PREFIX.test(rawPrefix) ? rawPrefix : "";
const surfaceBtn = document.querySelector("#docs-surface-toggle");
const drawerToggle = document.querySelector("#docs-drawer-toggle");
const drawerClose = document.querySelector("#docs-drawer-close");
const drawerBackdrop = document.querySelector("#docs-drawer-backdrop");
const sidebar = document.querySelector("#docs-sidebar");
const searchTrigger = document.querySelector("#docs-search-trigger");
const searchDialog = document.querySelector("#docs-search-dialog");
const searchInput = document.querySelector("#docs-search-input");
const searchResults = document.querySelector("#docs-search-results");
const searchStatus = document.querySelector("#docs-search-status");
const searchClose = document.querySelector("#docs-search-close");
const desktopMq = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 880px)") : null;

function resolveSafeHref(entryHref) {
  if (typeof entryHref !== "string" || !SAFE_ENTRY_HREF.test(entryHref)) return null;
  if (entryHref.includes("..") || entryHref.includes("//") || entryHref.includes(":")) return null;
  try {
    const resolved = new URL(`${prefix}${entryHref}`, window.location.href);
    if (resolved.origin !== window.location.origin) return null;
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") return null;
    return resolved.href;
  } catch {
    return null;
  }
}

function applySurfaceTheme(mode) {
  if (!shell) return;
  const resolved = mode === "light" ? "light" : "dark";
  shell.dataset.theme = resolved;
  document.documentElement.dataset.theme = resolved;
  if (surfaceBtn) {
    // Keep label constant per WAI-ARIA APG toggle button pattern.
    surfaceBtn.setAttribute("aria-pressed", String(resolved === "light"));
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

function setBackgroundInert(isInert) {
  for (const el of [skipEl, headerEl, mainEl, tocEl]) {
    if (el && "inert" in el) el.inert = isInert;
  }
}

function setDrawerOpen(open, restoreFocus = true) {
  if (!shell || !drawerToggle || !sidebar) return;
  const shouldOpen = open && !(desktopMq?.matches);
  shell.dataset.drawerOpen = shouldOpen ? "true" : "false";
  drawerToggle.setAttribute("aria-expanded", String(shouldOpen));
  if (drawerBackdrop) drawerBackdrop.hidden = !shouldOpen;
  setBackgroundInert(shouldOpen);
  if (shouldOpen) {
    sidebar.setAttribute("role", "dialog");
    sidebar.setAttribute("aria-modal", "true");
    const firstFocusable = sidebar.querySelector("button, a[href]");
    firstFocusable?.focus();
  } else {
    sidebar.removeAttribute("role");
    sidebar.removeAttribute("aria-modal");
    if (restoreFocus && !(desktopMq?.matches)) {
      drawerToggle.focus();
    }
  }
}

function initMobileDrawer() {
  if (!sidebar || !drawerToggle) return;
  drawerToggle.addEventListener("click", () => {
    setDrawerOpen(shell?.dataset.drawerOpen !== "true", true);
  });
  drawerClose?.addEventListener("click", () => setDrawerOpen(false, true));
  drawerBackdrop?.addEventListener("click", () => setDrawerOpen(false, true));
  sidebar.addEventListener("keydown", (event) => {
    if (shell?.dataset.drawerOpen !== "true") return;
    if (event.key !== "Tab") return;
    const focusables = Array.from(sidebar.querySelectorAll('button:not([disabled]), a[href], input:not([disabled])'));
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && shell?.dataset.drawerOpen === "true" && !searchDialog?.open) {
      event.preventDefault();
      setDrawerOpen(false, true);
    }
  });
  desktopMq?.addEventListener?.("change", (event) => {
    if (event.matches && shell?.dataset.drawerOpen === "true") {
      setDrawerOpen(false, false);
    }
  });
}

let cachedIndex = null;
let pendingIndexPromise = null;
let indexLoadFailed = false;
let activeResultIdx = 0;

function normalizeIndex(raw) {
  if (!Array.isArray(raw)) return [];
  const clean = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    if (
      typeof item.title !== "string" ||
      typeof item.href !== "string" ||
      typeof item.module !== "string" ||
      typeof item.summary !== "string"
    ) continue;
    const safeUrl = resolveSafeHref(item.href);
    if (!safeUrl) continue;
    clean.push({
      title: item.title,
      url: safeUrl,
      module: item.module,
      category: typeof item.category === "string" ? item.category : "",
      summary: item.summary
    });
  }
  return clean;
}

async function loadSearchIndex() {
  if (cachedIndex) return cachedIndex;
  if (!pendingIndexPromise) {
    indexLoadFailed = false;
    pendingIndexPromise = (async () => {
      try {
        const indexUrl = resolveSafeHref("search-index.json");
        if (!indexUrl) throw new Error("Invalid search index path");
        const response = await fetch(indexUrl);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const parsed = normalizeIndex(await response.json());
        cachedIndex = parsed;
        return parsed;
      } catch {
        indexLoadFailed = true;
        return [];
      } finally {
        pendingIndexPromise = null;
      }
    })();
  }
  return pendingIndexPromise;
}

function syncActiveOption(links) {
  if (!searchInput) return;
  if (links.length === 0) {
    searchInput.removeAttribute("aria-activedescendant");
    searchInput.setAttribute("aria-expanded", "false");
    return;
  }
  searchInput.setAttribute("aria-expanded", "true");
  links.forEach((el, idx) => {
    const isCurrent = idx === activeResultIdx;
    el.dataset.active = String(isCurrent);
    el.setAttribute("aria-selected", String(isCurrent));
  });
  const activeEl = links[activeResultIdx];
  if (activeEl) {
    searchInput.setAttribute("aria-activedescendant", activeEl.id);
    activeEl.scrollIntoView({ block: "nearest" });
  }
}

function renderSearchItems(items, totalMatched) {
  if (!searchResults || !searchStatus) return;
  searchResults.replaceChildren();
  activeResultIdx = 0;
  if (indexLoadFailed) {
    searchStatus.textContent = "Search index unavailable. Retry or use sidebar navigation.";
    syncActiveOption([]);
    return;
  }
  if (items.length === 0) {
    searchStatus.textContent = "No matching pages or primitives.";
    syncActiveOption([]);
    return;
  }
  const shown = items.slice(0, 24);
  const total = totalMatched ?? items.length;
  searchStatus.textContent = shown.length < total
    ? `Showing ${shown.length} of ${total} results`
    : `${shown.length} result${shown.length === 1 ? "" : "s"}`;
  const fragment = document.createDocumentFragment();
  const links = [];
  shown.forEach((item, idx) => {
    const li = document.createElement("li");
    li.setAttribute("role", "presentation");
    const link = document.createElement("a");
    link.id = `docs-search-opt-${idx}`;
    link.className = "docs-search-item";
    link.setAttribute("role", "option");
    link.tabIndex = -1;
    link.href = item.url;
    const title = document.createElement("span");
    title.className = "docs-search-item-title";
    title.textContent = item.title;
    const meta = document.createElement("span");
    meta.className = "docs-search-item-meta";
    meta.textContent = `${item.module} -- ${item.summary}`;
    link.append(title, meta);
    li.append(link);
    fragment.append(li);
    links.push(link);
  });
  searchResults.append(fragment);
  syncActiveOption(links);
}

function updateSearchSelection(delta) {
  if (!searchResults) return;
  const links = Array.from(searchResults.querySelectorAll('a.docs-search-item[role="option"]'));
  if (links.length === 0) return;
  activeResultIdx = (activeResultIdx + delta + links.length) % links.length;
  syncActiveOption(links);
}

async function openSearchModal() {
  if (!searchDialog || typeof searchDialog.showModal !== "function") return;
  // Do not stack on top of another active modal dialog.
  const otherOpen = document.querySelector("dialog[open]");
  if (otherOpen && otherOpen !== searchDialog) return;
  if (shell?.dataset.drawerOpen === "true") setDrawerOpen(false, false);

  if (!searchDialog.open) searchDialog.showModal();
  // Focus input synchronously so immediate typing works while index fetches.
  searchInput?.focus();
  const initialInput = searchInput?.value ?? "";
  if (searchStatus && !cachedIndex) searchStatus.textContent = "Loading search index...";
  const entries = await loadSearchIndex();
  if (!searchDialog.open) return;
  const currentQuery = searchInput?.value ?? "";
  filterSearch(entries, currentQuery);
  if (currentQuery === initialInput && currentQuery.length > 0 && document.activeElement === searchInput) {
    searchInput?.select();
  }
}

function filterSearch(entries, rawQuery) {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    renderSearchItems(entries.slice(0, 16), entries.length);
    return;
  }
  const scored = [];
  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    const hay = `${title} ${entry.module} ${entry.category} ${entry.summary}`.toLowerCase();
    if (!hay.includes(query)) continue;
    const rank = title === query ? 0 : title.startsWith(query) ? 1 : title.includes(query) ? 2 : 3;
    scored.push([rank, entry]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title));
  renderSearchItems(scored.map((pair) => pair[1]), scored.length);
}

function initSearch() {
  if (!searchDialog) return;
  // Update shortcut hint for non-Apple platforms.
  const kbd = searchTrigger?.querySelector(".docs-kbd");
  if (kbd && typeof navigator !== "undefined" && !/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "")) {
    kbd.textContent = "Ctrl+K";
  }

  searchTrigger?.addEventListener("click", () => { openSearchModal(); });
  searchClose?.addEventListener("click", () => { searchDialog.close(); });
  searchDialog.addEventListener("close", () => {
    searchInput?.setAttribute("aria-expanded", "false");
    searchTrigger?.focus();
  });
  // Because .docs-search-dialog has padding: 0 and inner .docs-search-body wraps all controls,
  // event.target === searchDialog is strictly true only on backdrop clicks.
  searchDialog.addEventListener("click", (event) => {
    if (event.target === searchDialog) searchDialog.close();
  });
  searchInput?.addEventListener("input", async () => {
    const entries = await loadSearchIndex();
    if (!searchDialog.open) return;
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
      const current = searchResults?.querySelector('a.docs-search-item[aria-selected="true"]');
      if (current) {
        try {
          const parsed = new URL(current.href, window.location.href);
          if (parsed.origin === window.location.origin && (parsed.protocol === "https:" || parsed.protocol === "http:")) {
            event.preventDefault();
            window.location.assign(parsed.href);
          }
        } catch {
          // Ignore invalid URL.
        }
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
  if (tocLinks.length === 0) return;
  const targetMap = new Map();
  const linkByHash = new Map();
  for (const link of tocLinks) {
    const href = link.getAttribute("href");
    const id = href?.slice(1);
    const heading = id ? document.getElementById(id) : null;
    if (heading) {
      targetMap.set(heading, link);
      linkByHash.set(`#${id}`, link);
    }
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

  const initialHashLink = window.location.hash ? linkByHash.get(window.location.hash) : null;
  markActive(initialHashLink || tocLinks[0]);

  window.addEventListener("hashchange", () => {
    const matched = window.location.hash ? linkByHash.get(window.location.hash) : null;
    if (matched) markActive(matched);
  });

  if (typeof IntersectionObserver !== "undefined") {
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

  window.addEventListener("scroll", () => {
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      markActive(tocLinks[tocLinks.length - 1]);
    }
  }, { passive: true });
}

function initCodeCopy() {
  const timers = new WeakMap();
  document.addEventListener("click", async (event) => {
    const btn = event.target?.closest?.("button[data-copy-text]");
    if (!btn || btn.id === "ref-copy-import") return;
    const text = btn.dataset.copyText ?? "";
    const statusEl = btn.parentElement?.querySelector?.(".docs-copy-status") ?? null;
    const prevTimer = timers.get(btn);
    if (prevTimer) window.clearTimeout(prevTimer);
    const defaultLabel = btn.dataset.copyDefault || btn.textContent || "Copy";
    btn.dataset.copyDefault = defaultLabel;
    let outcome = "Copied";
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
    } catch {
      outcome = "Copy unavailable";
    }
    const racedTimer = timers.get(btn);
    if (racedTimer) window.clearTimeout(racedTimer);
    btn.textContent = outcome;
    if (statusEl) statusEl.textContent = outcome === "Copied" ? "Code snippet copied to clipboard." : "Clipboard copy unavailable.";
    const id = window.setTimeout(() => {
      btn.textContent = defaultLabel;
      if (statusEl) statusEl.textContent = "";
      timers.delete(btn);
    }, 1800);
    timers.set(btn, id);
  });
}

initSurfaceToggle();
initMobileDrawer();
initSearch();
initScrollSpy();
initCodeCopy();
