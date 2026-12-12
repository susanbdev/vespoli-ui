import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

type SnapshotSource<S> = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => S;
  getServerSnapshot: () => S;
};

export function useSelection<S, T>(
  source: SnapshotSource<S>,
  select: (snapshot: S) => T,
  equal: (left: T, right: T) => boolean
): T {
  const committed = useRef<{ value: T } | undefined>(undefined);
  const [read, readServer] = useMemo(() => {
    let hasSnapshot = false;
    let snapshot: S;
    let selection: T;

    function selectSnapshot(next: S): T {
      if (hasSnapshot && Object.is(snapshot, next)) return selection;

      const value = select(next);
      if (hasSnapshot) {
        if (!equal(selection, value)) selection = value;
      } else {
        const previous = committed.current;
        selection = previous && equal(previous.value, value) ? previous.value : value;
      }
      snapshot = next;
      hasSnapshot = true;
      return selection;
    }
    return [
      () => selectSnapshot(source.getSnapshot()),
      () => selectSnapshot(source.getServerSnapshot())
    ] as const;
  }, [source, select, equal]);
  const value = useSyncExternalStore(source.subscribe, read, readServer);
  useEffect(() => {
    committed.current = { value };
  }, [value]);
  return value;
}
