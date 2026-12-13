# Vespoli Data

`@susanbdev/data`

Use native Fetch with typed endpoints. The query and SSR entries use TanStack Query 5. Create the query client inside each server request to isolate user data.

```tsx
import { createSSRQueryClient, dehydrateSafe } from "@susanbdev/data/ssr";

export function startRequest() {
  const client = createSSRQueryClient();
  return { client, snapshot: () => dehydrateSafe(client) };
}
```

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [MIT license](LICENSE)
