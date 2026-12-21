import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { once } from "node:events";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-angle=d3d11",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
  ],
});
const ff = spawn(
  "ffmpeg",
  [
    "-loglevel",
    "error",
    "-y",
    "-r",
    "30",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "-i",
    "-",
    "-an",
    "-vcodec",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "veryfast",
    "-crf",
    "17",
    "-threads",
    "4",
    "qa/ride.mp4",
  ],
  { stdio: ["pipe", "inherit", "inherit"] },
);
const exit = once(ff, "exit");
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  p.on("pageerror", (e) => console.error(e));
  await p.addInitScript(() => {
    let seed = 1912;
    Math.random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    window.now = 0;
    window.setInterval = (fn, ms) => {
      if (ms === 25) window.schedule = fn;
      return 1;
    };
    window.AudioContext = function () {
      const ctx = (window.offline = new OfflineAudioContext(
        2,
        44100 * 34,
        44100,
      ));
      Object.defineProperties(ctx, {
        state: {
          configurable: true,
          get: () => (window.skip ? "suspended" : "running"),
        },
        currentTime: { configurable: true, get: () => window.now },
      });
      return ctx;
    };
  });
  await p.goto(new URL("test.html?capture", import.meta.url).href);
  await p.evaluate(() => document.fonts.ready);
  for (let n = 0; n < 990; n++) {
    const st = await p.evaluate((n) => {
      window.now = n / 30;
      if (n === 33) game.start();
      function guide() {
        const { x, s } = game.state;
        const dx = game.path(s + 3, -1) - x;
        for (const [code, on] of [
          ["KeyD", dx > 0.35],
          ["KeyA", dx < -0.35],
        ])
          dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
      }
      const target = {
        246: 624 + 28,
        330: 1248 + 1,
        554: 1248 + 251,
        634: 1872 + 68,
        720: 2496 + 16,
        810: 3120 + 10,
        896: 3744 + 4,
      }[n];
      if (target) {
        window.skip = true;
        while (game.state.s < target && game.state.state === "play") {
          guide();
          game.simulate(0.05);
        }
        window.skip = false;
      }
      if (n >= 33) guide();
      game.frame(1 / 30);
      window.schedule?.();
      return game.state;
    }, n);
    if (n % 30 === 0) console.log(n, st.s, st.state);
    if (n >= 33 && st.state !== "play") throw Error("crashed");
    let buf = await p.screenshot({ type: "jpeg", quality: 94 });
    if (!ff.stdin.write(buf)) await once(ff.stdin, "drain");
  }
  const b64 = await p.evaluate(async () => {
    delete offline.state;
    delete offline.currentTime;
    const audio = await offline.startRendering();
    const raw = new Int16Array(audio.length * 2);
    for (let k = 0; k < 2; k++) {
      let ch = audio.getChannelData(k);
      for (let i = 0; i < ch.length; i++)
        raw[i * 2 + k] = Math.min(1, Math.max(-1, ch[i])) * 32767;
    }
    const bytes = new Uint8Array(raw.buffer);
    let s = "";
    for (let i = 0; i < bytes.length; i += 32768)
      s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  });
  writeFileSync("qa/sound.pcm", Buffer.from(b64, "base64"));
} finally {
  ff.stdin.end();
  await browser.close();
  await exit;
}
