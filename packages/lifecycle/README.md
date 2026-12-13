# Vespoli Lifecycle

`@susanbdev/lifecycle`

Opt into React lifecycle observation outside the stateless UI package. Import a single feature from `/paint`, `/motion`, `/render` or `/operation`.

```tsx
import { useMotion } from "@susanbdev/lifecycle/motion";

export function ShowDetails({ reveal }: { reveal: () => void }) {
  const { transition } = useMotion();
  return <button type="button" onClick={() => void transition(reveal)}>Show details</button>;
}
```

[Repository and local setup](https://github.com/susanbdev/vespoli-ui) | [MIT license](LICENSE)
