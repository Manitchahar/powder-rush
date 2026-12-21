import { chromium } from "playwright";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1080, height: 675 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 1200));
  });
  await p.goto(new URL("test.html?test", import.meta.url).href);
  await p.evaluate(() => document.fonts.ready);
  for (let n = 0; n < 5; n++) {
    await p.evaluate((n) => {
      game.pick(n);
      game.frame(0.1);
    }, n);
    await p.screenshot({ path: "map" + n + ".jpg", quality: 93 });
  }
  await p.evaluate(() => {
    game.pick(0);
    game.start();
    game.simulate(2.35);
  });
  for (let [n, s] of [
    [1, 228],
    [2, 436],
    [3, 675],
    [4, 862],
    [5, 281],
    [6, 498],
    [7, 553],
    [8, 190],
    [9, 383],
  ]) {
    await p.evaluate((s) => {
      game.warp(s);
      game.frame(0);
    }, s);
    await p.screenshot({ path: "zone" + n + ".jpg", quality: 93 });
  }
} finally {
  await browser.close();
}
