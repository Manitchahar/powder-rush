import assert from "node:assert/strict";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--ignore-gpu-blocklist",
    "--use-angle=d3d11",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 600 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 320));
  });
  const file = process.argv[2] || "test.html";
  await p.goto(new URL(file + "?manual", import.meta.url).href);
  const data = await p.evaluate(() => {
    window.skipDraw = true;
    document.getElementById("audio").click();
    let all = [];
    for (let n = 0; n < 7; n++) {
      game.pick(n);
      game.start();
      let log = [];
      for (let i = 0; i < 2450 && game.state.s < 624; i++) {
        const { x, s, state } = game.state;
        if (state !== "play") throw Error("failed at " + s + ", world " + n);
        const dx = game.path(s + 3) - x;
        for (const [code, on] of [
          ["KeyA", dx < -0.35],
          ["KeyD", dx > 0.35],
        ])
          dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
        game.frame(1 / 60);
        if (i > 105) log.push([s, ...game.pose]);
      }
      all.push(log);
      game.pause();
      document.getElementById("home").click();
    }
    return all;
  });
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(data));
  // Catch a return of roll, zoom snaps or sharp vertical impulses on water.
  const samples = data[2];
  const peak = (k, order = 1) =>
    Math.max(
      ...samples.slice(2).map((row, i) => {
        const delta = row[k] - samples[i + 1][k];
        return Math.abs(
          order === 2 ? delta - (samples[i + 1][k] - samples[i][k]) : delta,
        );
      }),
    );
  const water = {
    samples: samples.length,
    maxFovStep: peak(4),
    maxRollStep: peak(3),
    maxVerticalSecondDifference: peak(5, 2),
  };
  console.log("Lagoon", water);
  if (file === "test.html") {
    assert.ok(samples.at(-1)[0] > 623);
    assert.ok(water.maxRollStep < 0.000001);
    assert.ok(water.maxFovStep < 0.16);
    assert.ok(water.maxVerticalSecondDifference < 0.025);
  }
  let diffs = [],
    second = [];
  for (const log of data)
    for (let i = 2; i < log.length; i++) {
      let next = log[i].map(
        (v, k) =>
          Math.abs(v - log[i - 1][k]) * (k >= 1 && k <= 3 ? 180 / Math.PI : 1),
      );
      diffs.push(next);
      second.push(
        log[i].map(
          (v, k) =>
            Math.abs(v - 2 * log[i - 1][k] + log[i - 2][k]) *
            (k >= 1 && k <= 3 ? 180 / Math.PI : 1),
        ),
      );
    }
  const measures = (v, k) => {
    let values = v.map((a) => a[k]).sort((a, b) => a - b);
    return [0.95, 0.99, 1]
      .map((q) => values[Math.ceil(q * values.length) - 1].toFixed(4))
      .join(" / ");
  };
  console.log(
    "60hz",
    file,
    diffs.length,
    "samples; 95th / 99th / max per frame",
  );
  for (const [k, title] of [
    "distance",
    "pitch",
    "yaw",
    "roll",
    "fov",
    "height",
    "lateral",
    "subjectX",
    "subjectY",
  ].entries())
    console.log(title, measures(diffs, k), " 2nd diff", measures(second, k));
  console.log(
    "Subject range x,y",
    ...[7, 8].map((k) => [
      Math.min(...data.flat().map((a) => a[k])),
      Math.max(...data.flat().map((a) => a[k])),
    ]),
  );
} finally {
  await browser.close();
}
