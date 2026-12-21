import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 1024, height: 640 },
    offline: true,
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text().slice(0, 150));
  });
  await p.goto(new URL("index.html", import.meta.url).href);
  await p.waitForSelector("#loading", { state: "hidden" });
  await p.waitForFunction(
    () =>
      document.fonts.check("16px Lilita") &&
      document.querySelector("#logo").naturalWidth > 0,
  );
  assert.equal(await p.evaluate(() => typeof window.game), "undefined");
  await p.click("#play");
  await p.waitForFunction(
    () => parseInt(document.querySelector("#distance").textContent) > 6,
  );
  await p.keyboard.press("Escape");
  assert.equal(await p.textContent("#heading"), "PAUSED");
  await p.click("#home");
  await p.reload();
  await p.waitForSelector("#loading", { state: "hidden" });
  assert.ok(Number(await p.textContent("#coins")) >= 1);
  assert.deepEqual(errors, []);
  console.log(
    "Offline HTML opened, started, paused, returned home and saved coins across reload.",
  );
} finally {
  await browser.close();
}
