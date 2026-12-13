# Vespoli Contracts

`@susanbdev/contracts`

Define routes and schemas in TypeScript. Use the codegen entry on Node with ajv 8, ajv-formats 3 and esbuild 0.28.2 installed. The optional openapi-typescript 7 peer supports binding verification. The runtime entry consumes precompiled validators without generating code in the browser.

```tsx
import { s } from "@susanbdev/contracts";

export const message = s.object({ text: s.string() });
```

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [MIT license](LICENSE)
