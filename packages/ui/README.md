# Vespoli UI

`@susanbdev/ui`

React 18.3 and 19 components with native HTML semantics. Import the stylesheet once at your application boundary.

```tsx
import { Button } from "@susanbdev/ui";
import "@susanbdev/ui/styles.css";

export function Save() {
  return <Button variant="primary" onClick={() => console.log("Save")}>Save</Button>;
}
```

For a single control use the default export from `@susanbdev/ui/Button`. The aggregate stylesheet supplies all foundations. For granular CSS import the foundation files once in order (reset, tokens, typography, grid, motion, utilities), then every component dependency listed in `@susanbdev/ui/manifest.json`. Use a client boundary for browser-only interactions. See [the API reference](REFERENCE.md).

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [MIT license](LICENSE)
