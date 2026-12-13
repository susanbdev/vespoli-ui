# Vespoli Styled Compiler

`@susanbdev/styled-compiler`

Extract Vespoli templates at build time. Use React 18.3 or 19 with matching types, TypeScript 5.9.3, Node 24 and Rust 1.100.1 with Cargo. The first compilation builds the bundled Rust sources offline in the application's target directory. No postinstall script runs.

```tsx
import { createVitePlugin } from "@susanbdev/styled-compiler/vite";

export default { plugins: [createVitePlugin()] };
```

For esbuild use `createEsbuildPlugin` from `@susanbdev/styled-compiler/esbuild`. Keep emitted stylesheets in the served application. Treat compiler inputs as trusted build sources.

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [MIT license](LICENSE)
