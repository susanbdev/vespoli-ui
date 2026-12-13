# Vespoli Styled

`@susanbdev/styled`

Compile-time tags for React. Enable the Vite or esbuild plugin from `@susanbdev/styled-compiler` before using a template. The tags deliberately throw if rendered without extraction.

```tsx
import { styled, t } from "@susanbdev/styled";

export const Note = styled.p`
  color: ${t.color.text};
`;
```

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [MIT license](LICENSE)
