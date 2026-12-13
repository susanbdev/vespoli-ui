# Vespoli Contracts

`@vespoli/contracts`

Define routes and schemas in TypeScript. Use the codegen entry on Node with ajv, ajv-formats and openapi-typescript installed. The runtime entry consumes precompiled validators without generating code in the browser.

```tsx
import { s } from "@vespoli/contracts";

export const message = s.object({ text: s.string() });
```

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [MIT license](LICENSE)
