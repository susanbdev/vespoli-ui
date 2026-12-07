let canvas;
let color;
self.addEventListener("message", ({ data }) => {
  if (data.type === "init") {
    canvas = data.canvas;
    color = data.palette.accent;
    return;
  }
  if (data.type !== "data" || !canvas) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  context.strokeStyle = color;
  context.beginPath();
  for (let column = 0; column < width; column += 1) {
    const sample = data.samples[Math.floor(column * data.samples.length / width)];
    context.lineTo(column, height * (1 - sample / 100));
  }
  context.stroke();
});
