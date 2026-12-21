// Rides a full lap from every starting world, once on each trail.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
const jobs = [];
for (let n = 0; n < 7; n++) for (const side of [-1, 1]) jobs.push([n, side]);
const failures = [];
async function ride(p, [n, side], seed) {
  const r = await p.evaluate(
    ({ n, side, seed }) => {
      window.seedNow = seed;
      // No shields, so a hazard on the trail always ends the run.
      window.fragile = true;
      if (game.state.state !== "menu") {
        game.pause();
        document.querySelector("#home").click();
      }
      game.pick(n);
      document.querySelector("#play").click();
      const key = (code, on) =>
        dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
      const lap = game.span * game.names.length,
        seen = new Set();
      let launches = 0,
        was = 0,
        off = 0;
      for (
        let j = 0;
        j < 9000 && game.state.state === "play" && game.state.s < lap + 60;
        j++
      ) {
        const { x, s, flip } = game.state;
        // side 1 takes the gold fork and the far trail in each open bowl.
        const goal =
            side === 1 && game.wide(s + 6) > 0.72
              ? game.alt(s + 3)
              : game.path(s + 3, side),
          dx = goal - x;
        key("KeyD", dx > 0.35);
        key("KeyA", dx < -0.35);
        game.simulate(0.05);
        if (flip > 0 && !was) launches++;
        was = flip;
        seen.add(document.querySelector("#here").textContent);
      }
      const near = game
        .nearby()
        .filter((e) => e.type !== "coin" && Math.abs(e.s - game.state.s) < 3);
      return {
        ...game.state,
        render: 0,
        launches,
        worlds: seen.size,
        near,
        lap,
        d: game.state.s % game.span,
      };
    },
    { n, side, seed },
  );
  const ok = r.s >= r.lap && r.worlds === 7;
  console.log(
    ok ? "ok  " : "FAIL",
    "start",
    n,
    "trail",
    side,
    Math.floor(r.s) + " m",
    r.launches + " launches",
    r.coins + " coins",
    ok ? "" : JSON.stringify({ d: r.d, x: r.x, h: r.h, near: r.near }),
  );
  if (!ok) failures.push([n, side]);
}
await Promise.all(
  [0, 1, 2, 3].map(async (w) => {
    const p = await browser.newPage({ viewport: { width: 480, height: 300 } });
    p.on("pageerror", (e) => failures.push(e.message));
    await p.addInitScript(() => {
      window.seedNow = 5;
      Math.random = () =>
        (window.seedNow =
          (Math.imul(window.seedNow, 1664525) + 1013904223) >>> 0) / 4294967296;
    });
    await p.goto(new URL("test.html?manual", import.meta.url).href);
    while (jobs.length) {
      const job = jobs.shift();
      await ride(p, job, 1000 + job[0] * 77 + job[1] + (+process.argv[2] || 0));
    }
  }),
);
await browser.close();
assert.deepEqual(failures, []);
