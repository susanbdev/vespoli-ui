# `@susanbdev/router` v1.0 -- Canonical Architecture & Engineering Specification (Rev 2)

**Repository**: `susanbdev/vespoli-ui`
**Package**: `@susanbdev/router` (`packages/router`)
**Status**: Canonical v1.0 Specification (Ratified via 6-Model Architectural Review)
**Target Runtime**: Browser (Navigation API + History fallback), Workerd/Edge SSR, Node `>=24.0.0`, Optional React `^18.3.0 || ^19.0.0`
**Runtime Style Overhead**: `0 bytes`
**Vector Markup Footprint**: `0 elements / 0 files`

---

## 1. Mission & Core Invariants

`@susanbdev/router` provides a single unified routing, static remote asset optimization, query parameter, View Transition, optional file-system compilation, and SSG/HTML-swap layer for `vespoli-ui` while obeying all Seven Architectural Laws in `<repo_root>/AGENTS.md` and `<repo_root>/spec.md`:

1. **One Single Router (`createRouter`)**: There is NO `HistoryRouter`, `NavigationRouter`, `BrowserRouter`, `HashRouter`, `StaticRouter`, or `MemoryRouter` split, and no user-facing `engine` flavor property. One `createRouter()` API transparently uses:
   - The native **Navigation API** (`window.navigation` / `NavigateEvent.intercept()`) when available.
   - A delegated capture `<a href>` click + `popstate` + `window.history` fallback when Navigation API is unavailable.
   - A headless in-memory stack when `typeof window === "undefined"` (SSR / SSG / Node / tests).
2. **Native `<a href>` First (Zero `toHref` Rewrite)**: Plain `<a href="/...">` and `@susanbdev/ui` `<Link href="/...">` work directly with progressive enhancement via `data-prefetch`, `data-transition`, `data-replace`, `data-scroll`, and `data-router="off"`. Pure `buildHref()` always generates percent-encoded canonical root-relative `/...` URLs compatible with `@susanbdev/ui` `sanitizeHref`.
3. **Law 1 Isolation**: Living in `packages/router` keeps `packages/ui/src/**` 100% stateless (`0 B` added to `@susanbdev/ui`).
4. **Law 2 Org Naming & Verb Ontology**: All exported PascalCase nouns are `<= 3` words with zero banned suffixes (`*Manager`, `*Helper`, `*Util`, `*DO`, `*Wrapper`, `*Root`, `*Contract`, `*Check`, compound `*Container`) and no `utils`/`helpers`/`common`/`misc` directories. Functions and methods start with action verbs.
5. **Laws 3, 4, 5, 7**: Zero hand-authored `.css`/`.scss`, zero inline `style` attributes or `element.style.*` mutations (all View Transition tags use static `data-vui-*` attributes), zero vector assets or vector markup, and zero `<Spinner />` components (`data-vui-nav-state="loading"` shimmer and Law-7 `loading.tsx` skeletons only).

---

## 2. Ratified Design Decisions (6-Vote Tally)

| Decision | Tally | Ratified Architecture |
| :--- | :--- | :--- |
| D1: Single-Router & Native `href` | A: 6/6 | One `createRouter()`; transparent Navigation API -> click/`popstate` -> headless memory; native `<a href>` + optional build-time static `href` audit |
| D2: Package & Subpaths | A: 6/6 | Dedicated `packages/router` (`@susanbdev/router`) with tree-shakable subpaths |
| D3: Provider-Free + SSR Scope | A: 6/6 | Provider-free client singleton + `<RouterScope router={...}>` for SSR/tests; fails closed (throws) on SSR without scope |
| D4: 6-Hook Boundary & Docs | B: 6/6 | `onPreAnimationTransitionEnd` fires strictly before `document.startViewTransition()` sync commit; replace stale docs names with zero aliases |
| D5: React Hook Naming | C: 6/6 | Exact 6 verbatim `on*` names on `router.on*`, `createRouter` options, route exports, and keys of `useRouteTransition({ ... })` |
| D6: Optional FS Conventions | B: 6/6 | Strict Next.js App Router (`page.tsx` only, no `index.tsx` leaf alias, `layout.tsx`, `template.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, `[id]`, `[...slug]`, `[[...slug]]`, `(group)`, `_private`); `@parallel` & `(.)intercepting` deferred to v2 |
| D7: Static Remote Assets | A: 6/6 | `AssetManifest` + bounded `img.decode()`/`document.fonts.load()` + zero-vector icons (WOFF2 + raster) + adaptive prefetch + HTTPS allowlist + L2 Cache Storage strictly for JSON/HTML |
| D8: Unified SSG Model | A: 5/6 | Dual-mode SSG: React SSG + static JSON payloads (`/_vui/data/<hash>.json`) AND tree-shakable zero-React HTML-Swap mode |
| D9: Standard Query Params | A: 6/6 | Schema-driven `q.*` codecs, canonical sorted keys, `omitDefaults: true`, proto-safe `Object.create(null)`, microtask-batched updates defaulting to `history: "replace"` and `scroll: false` |
| D10: `useRouter` & `useHistory` | B: 6/6 | Unified `useRouter(selector?)` and `useHistory(selector?)` without raw silent `pushState`/`replaceState` and without engine leaks |
| D11: Phased Delivery | B: 6/6 | Sequential build of core runtime + tests then FS/SSG/plugins + docs before full CI and adversarial audit |

---

## 3. Subpath Exports & Module Topology

| Subpath | Source | Environment | Responsibility |
| :--- | :--- | :--- | :--- |
| `@susanbdev/router` | `src/index.ts`, `src/trie.ts`, `src/url.ts`, `src/history.ts`, `src/transitions.ts` | Browser / Workerd / Node | `createRouter`, radix match trie, canonical URLs, unified history, 6-hook View Transition engine |
| `@susanbdev/router/query` | `src/query.ts` | Universal | Standalone typed `q.*` codecs, `parseQuery`, `formatQuery`, `mergeQuery`, `createQueryBatcher` |
| `@susanbdev/router/assets` | `src/assets.ts` | Browser / Workerd / Node | `AssetManifest`, `createAssetCache`, bounded `img.decode()`/`fonts.load()`, adaptive prefetch scheduler |
| `@susanbdev/router/react` | `src/react.ts` | Browser / SSR (React) | `RouterScope`, `RouterOutlet`, `useRouter`, `useHistory`, `useParams`, `useQuery`, `useQueryParam`, `useRouteTransition` |
| `@susanbdev/router/fs` | `src/fs.ts` | Node build-time | Next.js App Router scanner (`page.tsx`), collision checks, ESM trie + `.d.ts` generator |
| `@susanbdev/router/ssg` | `src/ssg.ts` | Node / Browser (swap) | `renderStaticSite`, XSS/proto-safe hydration payload helpers, Speculation Rules, hardened HTML-Swap adapter |
| `@susanbdev/router/vite` | `src/vite.ts` | Node build-time | Structural Vite plugin (`virtual:vespoli-router`, static `href` audit, manifest emission) |
| `@susanbdev/router/esbuild` | `src/esbuild.ts` | Node build-time | Structural esbuild plugin (`virtual:vespoli-router`, static `href` audit, manifest emission) |

---

## 4. Six Native Lifecycle Hooks & Transition Physics

Every navigation executes with a monotonic `navigationId` and an `AbortController` across three strictly ordered phases:

1. `onRouteTransitionStart(ctx)`: Synchronous `history.block()` guards execute **before** `NavigateEvent.intercept()` so cancellations call `event.preventDefault()` with zero URL flicker; `onRouteTransitionStart` hooks, async guards/loaders, and route asset preloads run inside the intercepted transition bound to `ctx.signal` with automatic history rollback on cancel, error, or redirect; slow transitions stamp `data-vui-nav-state="loading"` on the origin trigger/root (no `<Spinner />`).
2. `onPreAnimationTransitionStart(ctx)`: Async pre-snapshot preparation capped by `preAnimationTimeoutMs` (default `150ms`) -- decodes hero images (`img.decode()`), awaits bounded `document.fonts.load()`, awaits newly injected stylesheets, and applies static `data-vui-transition` direction/morph attributes (zero inline `style`).
3. `onPreAnimationTransitionEnd(ctx)`: Fires **strictly before** `document.startViewTransition()`.
4. **Synchronous DOM Commit**: Executes inside `document.startViewTransition({ update, types })` (coordinated via shared `Symbol.for("@susanbdev/view-transition-owner")` between `@susanbdev/router` and `@susanbdev/lifecycle`). `vt.ready`, `vt.updateCallbackDone`, and `vt.finished` always attach rejection handlers.
5. `onTransitionAnimationStart(ctx)` / `onTransitionAnimationEnd(ctx)`: Fire on `vt.ready` and `vt.finished` (or skip/supersede). Under `prefers-reduced-motion: reduce`, `transition: "none"`, or unsupported View Transitions, both animation hooks are skipped (`0` starts = `0` ends) while `onRouteTransitionEnd` reports `animationOutcome: "reduced-motion" | "skipped" | "unsupported"`.
6. `onRouteTransitionEnd(ctx)`: Always fires once `onRouteTransitionStart` has fired, reporting `outcome` (`"completed" | "cancelled" | "redirected" | "superseded" | "error"`) and `animationOutcome`, restoring WCAG focus, applying scroll restoration, and emitting route announcements.

**Closed-Pair Guarantee**: Every `*Start` hook that executes is guaranteed its matching `*End` hook on cancellation, redirect, supersede, or error.

---

## 5. Static Remote Asset Optimization & Security

- **Asset Validation**: `validateAsset()` enforces same-origin by default unless `allowedOrigins` explicitly allowlists HTTPS remote CDN origins, rejects unsafe schemes (`javascript:`, `data:`, `blob:`), and rejects vector assets under Law 5.
- **Two-Tier `AssetCache`**:
  - **L1 (In-Memory)**: Single-flight `Map<string, Promise<unknown>>` + bounded LRU (`maxEntries`, `maxBytes`) of decoded image readiness, font readiness, and route JSON/HTML payloads.
  - **L2 (`Cache Storage API`)**: Strictly opt-in for CORS-verified, non-opaque (`res.type !== "opaque"`) fetch-consumed JSON route payloads and HTML-swap fragments; honors `Cache-Control: no-store`/`private`; versioned per `buildId` with soft fallback on `SecurityError`/`QuotaExceededError`. Zero `blob:` URL minting for images, fonts, or styles.
- **Adaptive Prefetching**: `intent` (65ms hover/focus dwell, default), `viewport` (`IntersectionObserver` + idle callback), `render`, or `none`. Auto-disables when `navigator.connection.saveData === true` or `effectiveType` is `"2g"`/`"slow-2g"`, and yields to active navigations.

---

## 6. Query Params, Escape Hatches & SSR/HTML-Swap Hardening

- **Query (`@susanbdev/router/query`)**: `q.string()`, `q.number()`, `q.integer()`, `q.boolean()`, `q.enum()`, `q.array()`, `q.date()`, `q.json(validator?)`. Rejects empty/whitespace/`NaN`/`Infinity` numbers, rejects invalid dates, caps `q.json()` bytes (`8192`) and depth (`16`) with `__proto__`/`constructor`/`prototype` reviver stripping, writes canonical sorted keys with `omitDefaults: true`, preserves unmanaged query params (e.g. `utm_*`), and batches synchronous updates in one microtask defaulting to `history: "replace"` and `scroll: false`.
- **Escape Hatches (`@susanbdev/router/react`)**:
  - `useRouter(selector?)`: Reactive snapshot (`location`, `match`, `status`, `pendingLocation`, `error`) + `navigate`, `push`, `replace` (`{ shallow: true, transition: false, scroll: false }`), `reload`, `prefetch`, `cancel`, `resolve`, `buildHref`, `isActive`, and raw `router`.
  - `useHistory(selector?)`: Unified stack (`index`, `length`, `entries`, `canGoBack`, `canGoForward`, `direction`, `state`, `back`, `forward`, `go`, `traverseTo`, `updateCurrentState`, `block`). Omits raw silent `pushState`/`replaceState` and exposes no `engine` property. On pre-Navigation-API browsers, `entries`/`index`/`canGoBack`/`canGoForward` reflect the current session stack.
  - **Fail-Closed SSR**: Hooks throw immediately when `typeof window === "undefined"` without an active `<RouterScope>` or explicit `router`.
- **HTML-Swap (`@susanbdev/router/ssg`)**: Validates post-redirect `response.url` origin and `Content-Type: text/html`, parses via `DOMParser` + `document.adoptNode()` into an explicit `[data-router-outlet]` / `<main>` root, strips `<script>`, `on*`, `style`, unsafe URLs, and vector elements, and awaits newly added stylesheets before removing obsolete sheets after `onTransitionAnimationEnd`.
