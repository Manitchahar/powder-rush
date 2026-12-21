// Real frame times on the GPU: node fps.mjs <html file> <start world>
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
const [file, zone] = process.argv.slice(2);
const b = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-angle=d3d11",
    "--ignore-gpu-blocklist",
    "--disable-gpu-vsync",
    "--disable-frame-rate-limit",
  ],
});
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const t0 = Date.now();
await p.goto(pathToFileURL(file).href);
const load = Date.now() - t0;
const r = await p.evaluate(async (z) => {
  const gl = document.createElement("canvas").getContext("webgl2"),
    e = gl.getExtension("WEBGL_debug_renderer_info");
  game.pick(z);
  game.start();
  game.simulate(1.5);
  const cost = [],
    calls = [];
  for (let i = 0; i < 420 && game.state.state === "play"; i++) {
    const { s, x } = game.state,
      dx = game.path(s + 3) - x;
    for (const [code, on] of [
      ["KeyD", dx > 0.35],
      ["KeyA", dx < -0.35],
    ])
      dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
    const a = performance.now();
    game.frame(1 / 60);
    const g = document.querySelector("#view").getContext("webgl2");
    g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4));
    cost.push(performance.now() - a);
    calls.push(game.state.render.calls);
  }
  cost.sort((a, b) => a - b);
  return {
    gpu: gl.getParameter(e.UNMASKED_RENDERER_WEBGL).slice(0, 70),
    frames: cost.length,
    median: cost[cost.length >> 1].toFixed(1),
    p95: cost[Math.floor(cost.length * 0.95)].toFixed(1),
    max: cost.at(-1).toFixed(1),
    calls: Math.max(...calls),
    reached: Math.floor(game.state.s),
  };
}, +zone);
console.log(
  file.split(/[\\/]/).slice(-2).join("/"),
  "load",
  load,
  "world",
  zone,
  JSON.stringify(r),
);
await b.close();
