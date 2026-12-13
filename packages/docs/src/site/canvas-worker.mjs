import { decimateMinMax, interpolateColumns } from "@susanbdev/ui/canvas";

let context;
let previous;
let frame;
let image;
let pixels;
let ink;
self.addEventListener("message", ({ data }) => {
  if (data.type === "init") {
    context = data.canvas.getContext("2d");
    context.fillStyle = data.palette.accent;
    context.fillRect(0, 0, 1, 1);
    ink = new Uint32Array(context.getImageData(0, 0, 1, 1).data.buffer)[0];
    image = context.createImageData(data.canvas.width, data.canvas.height);
    pixels = new Uint32Array(image.data.buffer);
    return;
  }
  if (data.type !== "data" || !context || !data.samples.length) return;
  const { width, height } = context.canvas;
  const next = decimateMinMax(data.samples, width);
  const current = new Float32Array(next.length);
  const from = previous ?? next;
  if (frame !== undefined) cancelAnimationFrame(frame);
  const times = [];
  function draw(time) {
    times.push(time);
    const progress = previous ? Math.min(1, (time - times[0]) / 120) : 1;
    interpolateColumns(from, next, progress, current);
    pixels.fill(0);
    for (let x = 0; x < width; x += 1) {
      const top = (100 - current[x * 2 + 1]) * height / 100;
      const bottom = (100 - current[x * 2]) * height / 100;
      const start = Math.max(0, Math.min(height - 1, Math.floor(top)));
      const end = Math.min(height, Math.max(start + 1, Math.ceil(bottom)));
      for (let y = start; y < end; y++) pixels[y * width + x] = ink;
    }
    context.putImageData(image, 0, 0);
    if (progress < 1) frame = requestAnimationFrame(draw);
    else {
      frame = undefined;
      previous = next;
      self.postMessage({ type: "complete", points: data.samples.length, times });
    }
  }
  if (!previous || data.reducedMotion || typeof requestAnimationFrame !== "function") {
    previous = undefined;
    draw(performance.now());
  } else frame = requestAnimationFrame(draw);
});
