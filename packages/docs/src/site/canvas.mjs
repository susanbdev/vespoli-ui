import { appendSamples, connectCanvas, createRingBuffer } from "@susanbdev/ui/canvas";

const canvas = document.querySelector("#telemetry-canvas");
const samples = Float32Array.from({ length: 100_000 }, (_, index) => 50 + 35 * Math.sin(index / 1200));
const buffer = appendSamples(createRingBuffer(samples.length), samples);
const channel = connectCanvas(canvas, { buffer, workerUrl: new URL("./canvas-worker.mjs", import.meta.url).href });
if (channel && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  channel.port.addEventListener("message", () => {
    appendSamples(buffer, samples.subarray(0, 2500));
    connectCanvas(canvas, { buffer });
  }, { once: true });
}
