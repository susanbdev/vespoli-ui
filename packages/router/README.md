# Vespoli Router

`@susanbdev/router`

Single-router client navigation, native `<a href>` interception, static remote asset optimization, typed query codecs, optional Next.js App Router file-system routing, dual-mode SSG, and six deterministic View Transition lifecycle hooks for `vespoli-ui`.

## Usage

```ts
import { createRouter } from "@susanbdev/router";

export const router = createRouter({
  routes: [
    { path: "/", id: "home" },
    { path: "/deployments/[id]", id: "deployment" }
  ],
  prefetch: "intent"
});

router.start();
```

### Query Params (`@susanbdev/router/query`)

```ts
import { q, parseQuery, formatQuery } from "@susanbdev/router/query";

const FilterQuery = {
  page: q.integer().min(1).default(1),
  sort: q.enum(["newest", "oldest"] as const).default("newest")
};
```

### React Bindings (`@susanbdev/router/react`)

- `RouterScope`, `RouterOutlet`
- `useRouter(selector?)`, `useHistory(selector?)`, `useParams()`
- `useQuery(schema, options?)`, `useQueryParam(key, codec, options?)`
- `useRouteTransition({ onRouteTransitionStart, onPreAnimationTransitionStart, onPreAnimationTransitionEnd, onTransitionAnimationStart, onTransitionAnimationEnd, onRouteTransitionEnd })`

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [Specification](SPEC.md) | [MIT license](LICENSE)
