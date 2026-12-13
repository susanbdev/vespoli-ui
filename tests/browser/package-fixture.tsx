import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useMotion, useOperation } from "@susanbdev/lifecycle";
import { Button, CanvasStage, Dialog, Icon } from "@susanbdev/ui";

const glyphs = ["shield", "branch", "lock", "merkle", "commit", "snapshot", "alert", "terminal"] as const;
const samples = new Float32Array([1, 2, 3]);
const worker = new Worker("/canvas-worker.js", { type: "module" });
worker.onmessage = (event) => {
  document.documentElement.dataset.canvas = String(event.data);
};
const root = createRoot(document.querySelector("main")!);
const events: string[] = [];
const tasks: Array<{ signal: AbortSignal; resolve(): void }> = [];

function Scene() {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const { run } = useOperation(({ signal }) => {
    const { promise, resolve } = Promise.withResolvers<number>();
    tasks.push({ signal, resolve: () => resolve(42) });
    return promise;
  }, {
    onLoadingStart: () => events.push(`${version}:start`),
    onLoadingEnd: () => events.push(`${version}:end`),
    onSuccess: () => events.push(`${version}:success`),
    onError: () => events.push(`${version}:error`),
    onCancel: (event) => events.push(`${version}:cancel:${event.reason}`)
  }, { concurrency: "parallel" });
  const { transition } = useMotion({
    onTransitionStart: () => events.push("motion:start"),
    onTransitionReady: () => events.push("motion:ready"),
    onTransitionEnd: () => events.push("motion:end"),
    onTransitionCancel: () => events.push("motion:cancel")
  });
  useEffect(() => {
    window.vuiFixture = {
      events,
      start: run,
      resolve: () => tasks.at(-1)!.resolve(),
      async checkUnmount() {
        events.length = 0;
        const index = tasks.length;
        const first = run();
        const second = run();
        const moving = transition(() => events.push("motion:update"));
        root.unmount();
        worker.terminate();
        const stale = run();
        const staleMotion = await transition(() => events.push("motion:stale"));
        for (const task of tasks.slice(index)) task.resolve();
        const outcomes = await Promise.allSettled([first.promise, second.promise, stale.promise]);
        await moving;
        return {
          events,
          aborted: tasks.slice(index).map(({ signal }) => signal.aborted && signal.reason === "unmounted"),
          outcomes: outcomes.map((outcome) => outcome.status === "rejected" ? outcome.reason.name : outcome.status),
          staleMotion: staleMotion.reason
        };
      }
    };
  }, [run, transition]);

  return <>
    <h1>Package verification</h1>
    <Button onClick={() => setVersion((prev) => prev + 1)}>Callbacks {version}</Button>
    <Button onClick={() => setOpen(true)}>Open inspection</Button>
    <Dialog open={open} onClose={() => setOpen(false)} aria-label="Inspection">
      <Button onClick={() => setOpen(false)}>Close inspection</Button>
    </Dialog>
    <CanvasStage aria-label="Telemetry" role="img" buffer={samples} worker={worker} width={60} height={30} />
    <p>{glyphs.map((name) => <Icon key={name} name={name} />)}</p>
  </>;
}

declare global {
  interface Window {
    vuiFixture: {
      events: string[];
      start(): import("@susanbdev/lifecycle").OperationHandle<number>;
      resolve(): void;
      checkUnmount(): Promise<{ events: string[]; aborted: boolean[]; outcomes: string[]; staleMotion?: string }>;
    };
  }
}

root.render(<StrictMode><Scene /></StrictMode>);
