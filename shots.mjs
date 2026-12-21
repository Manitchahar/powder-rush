// Captures each world at several distances: node shots.mjs <out dir> <distances>
import { chromium } from "playwright";
const [out, list = "95,268,330,500"] = process.argv.slice(2);
const spots = list.split(",").map(Number);
const only = process.argv[4]?.split(",").map(Number) ?? [0, 1, 2, 3, 4, 5, 6];
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
async function world(n) {
  const p = await browser.newPage({ viewport: { width: 960, height: 600 } });
  p.on("pageerror", (e) => console.error("PAGE", n, e.message));
  p.on(
    "console",
    (m) =>
      m.type() === "error" &&
      console.error("CONSOLE", n, m.text().slice(0, 900)),
  );
  await p.goto(new URL("test.html?manual", import.meta.url).href);
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate((n) => {
    game.pick(n);
    game.start();
    game.simulate(1.9);
  }, n);
  if (process.argv[5] === "menu") {
    for (const [tag, width, height] of [
      ["menu", 960, 600],
      ["phone", 390, 844],
    ]) {
      await p.setViewportSize({ width, height });
      await p.evaluate(() => {
        game.reset();
        game.pause();
        document.querySelector("#home").click();
      });
      await p.evaluate(() => {
        game.frame(0.1);
      });
      await p.screenshot({ path: `${out}/${tag}${n}.png` });
      await p.evaluate((n) => {
        game.pick(n);
        game.start();
        game.simulate(1.9);
      }, n);
      if (tag === "phone") {
        await p.evaluate(() => {
          game.warp(300, true);
          game.simulate(0.02);
          game.frame(0.02);
        });
        await p.screenshot({ path: `${out}/phoneplay${n}.png` });
      }
    }
    await p.setViewportSize({ width: 960, height: 600 });
  }
  for (const s of spots) {
    const r = await p.evaluate((s) => {
      game.warp(s, true);
      game.simulate(0.02);
      game.frame(0.02);
      return game.state;
    }, s);
    console.log(
      n,
      s,
      r.state,
      "calls",
      r.render.calls,
      "tris",
      r.render.triangles,
    );
    await p.screenshot({
      path: `${out}/w${n}-${s}.jpg`,
      quality: 90,
      type: "jpeg",
    });
  }
  await p.close();
}
const queue = [...only];
await Promise.all(
  [0, 1, 2].map(async () => {
    while (queue.length) await world(queue.shift());
  }),
);
await browser.close();
const { spawnSync } = await import("node:child_process");
const { writeFileSync } = await import("node:fs");
for (const [name, ids] of [
  ["a", only.slice(0, 4)],
  ["b", only.slice(4)],
]) {
  if (!ids.length) continue;
  writeFileSync(
    `${out}/${name}.txt`,
    ids.flatMap((n) => spots.map((s) => `file 'w${n}-${s}.jpg'`)).join("\n"),
  );
  const r = spawnSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "concat",
      "-i",
      `${out}/${name}.txt`,
      "-vf",
      `scale=640:-1,tile=${spots.length}x${ids.length}`,
      "-frames:v",
      "1",
      `${out}/${name}.png`,
    ],
    { encoding: "utf8" },
  );
  if (r.stderr) console.log(r.stderr);
}
