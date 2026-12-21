import { chromium } from "playwright";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--enable-unsafe-swiftshader",
    "--disable-background-timer-throttling",
  ],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.on("pageerror", (e) => console.error(e));
  p.on("console", (msg) => {
    if (msg.type() !== "log") console.log(msg.text().slice(0, 350));
  });
  await p.goto(new URL("test.html?test", import.meta.url).href);
  await p.evaluate(() => document.fonts.ready);
  async function shot(name, dt = 0) {
    console.log(
      name,
      await p.evaluate((dt) => {
        game.frame(dt);
        return game.state;
      }, dt),
    );
    await p.screenshot({ path: name + ".jpg", quality: 92 });
  }
  await shot("menu", 0.15);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await shot("phone");
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.click("#play");
  await shot("start", 2.39);
  await shot("slope", 1.41);
  await shot("flip", 0.72);
  await shot("land", 0.85);
  for (let [s, name] of [
    [494, "lake"],
    [676, "city"],
    [744, "kitchen"],
    [927, "night"],
  ]) {
    await p.evaluate((s) => game.warp(s), s);
    await shot(name);
  }
} finally {
  await browser.close();
}
