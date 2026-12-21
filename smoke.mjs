import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 600 },
    hasTouch: true,
  });
  await page.addInitScript(() => {
    let seed = 1926;
    Math.random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 220));
  });
  const state = () => page.evaluate(() => game.state);
  const run = (dt) =>
    page.evaluate((dt) => {
      game.simulate(dt);
      game.frame(0);
      return game.state;
    }, dt);
  await page.goto(new URL("test.html?manual#classic", import.meta.url).href);
  await page.click("#help");
  assert.equal((await state()).state, "help");
  await page.click("#continue");
  await page.click("#audio");
  await page.click("#audio");
  await page.click("#play");
  assert.equal((await run(2.34)).coins, 5);
  await page.keyboard.press("Escape");
  const paused = await state();
  assert.equal(paused.state, "paused");
  assert.equal((await run(0.7)).s, paused.s);
  await page.click("#continue");
  const apex = await run(2.02);
  console.log("first jump", apex);
  assert.ok(apex.h > 3 && apex.boost > 0 && apex.coins >= 10);
  await run(0.91);
  await page.keyboard.down("ArrowLeft");
  assert.ok((await run(0.27)).x < -1.8);
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.press("Space");
  assert.ok((await run(0.3)).h > 1);
  await run(0.8);
  await page.click("#pause");
  await page.click("#home");
  await page.click("#play");
  // Hold an outside lane and deliberately drive into the first obstacle in it.
  const result = await page.evaluate(() => {
    game.frame(0.01);

    for (let i = 0; i < 200 && game.state.state === "play"; i++) {
      const target = game
        .nearby()
        .filter(
          (e) =>
            e.s > game.state.s - 1 &&
            ["barrier", "tractor", "chimney"].includes(e.type),
        )[0];
      game.simulate(0.05);
      if (target) {
        const key = target.x > game.state.x ? "ArrowRight" : "ArrowLeft";
        for (const code of ["ArrowLeft", "ArrowRight"])
          dispatchEvent(
            new KeyboardEvent(code === key ? "keydown" : "keyup", { code }),
          );
      }
    }
    return game.state;
  });
  assert.equal(result.state, "crash");
  await page.evaluate(() => game.frame(1));
  assert.equal((await state()).state, "over");
  assert.equal(
    await page.evaluate(() => +localStorage.getItem("pr-best")),
    Math.floor(result.s),
  );
  await page.click("#continue");
  assert.equal((await state()).s, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  const client = await page.context().newCDPSession(page);
  const touch = (type, x, y) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x ? [{ x, y }] : [],
    });
  await run(1.45);
  await touch("touchStart", 140, 620);
  await touch("touchMove", 240, 535);
  const steer = await run(0.34);
  assert.ok(steer.x > 2 && steer.h > 1);
  await touch("touchEnd");
  await page.click("#pause");
  await page.click("#home");
  await page.click("#play");
  // Take both forks and check that the map picker starts each run at zero.
  for (const direction of [-1, 1]) {
    for (const n of [1, 2, 5, 6]) {
      await page.click("#pause");
      await page.click("#home");
      await page.evaluate((n) => game.pick(n), n);
      assert.equal((await state()).s, 0);
      await page.click("#play");
      const branch = await page.evaluate((direction) => {
        let diverged = 0;
        for (
          let j = 0;
          j < 330 && game.state.state === "play" && game.state.s < 215;
          j++
        ) {
          const { s, x } = game.state;
          const dx = game.path(s + 3, direction) - x;
          for (const [code, on] of [
            ["KeyD", dx > 0.35],
            ["KeyA", dx < -0.35],
          ])
            dispatchEvent(
              new KeyboardEvent(on ? "keydown" : "keyup", { code }),
            );
          game.simulate(0.05);
          if (s > 94 && s < 102) diverged = x;
        }
        game.frame(0);
        return { diverged, s: game.state.s };
      }, direction);
      console.log("fork", n, direction, branch);
      assert.ok(branch.s >= 215 && branch.diverged * direction > 3.3);
    }
  }
  await page.click("#pause");
  await page.click("#home");
  await page.evaluate(() => game.pick(0));
  assert.equal(await page.textContent("#location"), "Pine Valley");
  await page.click("#play");
  // Follow the curving coin trail through multiple scenery and light cycles.
  const tour = await page.evaluate(() => {
    game.frame(0.01);
    const key = (code, on) =>
      dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
    let maxH = 0;
    for (
      let j = 0;
      j < 1500 && game.state.state === "play" && game.state.s < 900;
      j++
    ) {
      const { x, s } = game.state;
      const dx = game.path(s + 3) - x;
      key("KeyD", dx > 0.35);
      key("KeyA", dx < -0.35);
      game.simulate(0.05);
      maxH = Math.max(maxH, game.state.h);
    }
    game.frame(0);
    return { maxH, ...game.state };
  });
  console.log("long run", tour);
  assert.ok(tour.s >= 900);
  assert.equal(await page.textContent("#here"), "Sunken Dunes");
  assert.match(await page.textContent("#next-up"), /^Whale Lagoon in \d+ m$/);
  assert.deepEqual(errors, []);
  console.log(
    "Help, audio controls, ramp, boost, keyboard, drag, swipe, pause, crash, best distance, retry and course recycling passed.",
  );
} finally {
  await browser.close();
}