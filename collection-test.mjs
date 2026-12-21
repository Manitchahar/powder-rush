import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const dir = "qa/proof";
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-angle=d3d11",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 600 },
    hasTouch: true,
  });
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text().slice(0, 300));
      console.log(errors.at(-1));
    }
  });
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  await page.route("https://game.test/**", (r) =>
    r.request().resourceType() === "document"
      ? r.fulfill({ path: "test.html", contentType: "text/html" })
      : r.fulfill({ status: 204 }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text) => (window.copied = text) },
    });
  });
  await page.goto("https://game.test/?manual#classic");
  await page.evaluate(() => document.fonts.ready);
  const shot = async (name) => {
    await page.evaluate(() => game.frame(0.016));
    await page.screenshot({ path: dir + "/" + name + ".jpg", quality: 92 });
  };
  await shot("menu");
  await page.click("#gear");
  await page.click("#kit-next");
  assert.equal(await page.isDisabled("#wear"), true);
  await shot("locked");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => game.state.state), "menu");
  await page.evaluate(() => localStorage.setItem("pr-coins", "1024"));
  await page.reload();
  await page.click("#gear");
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => game.frame(0.06));
    await shot("kit" + i);
    if (i < 4) await page.click("#kit-prev");
  }
  await page.click("#kit-next");
  await page.click("#wear");
  assert.equal(await page.evaluate(() => localStorage.getItem("pr-kit")), "1");
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(220);
  await shot("phone");
  await page.click("#gear");
  await shot("outfits");
  assert.equal(await page.textContent("#kit-name"), "Mango Ice");
  await page.tap("#exit-kit");
  await page.tap("#play");
  await page.evaluate(() => {
    game.simulate(1.68);
    game.frame(0.016);
    game.simulate(2.39);
    game.frame(0.016);
  });
  await shot("launch");
  await page.evaluate(() => {
    window.fragile = true;
    for (let i = 0; i < 700 && game.state.state === "play"; i++) {
      const target = game
        .nearby()
        .find(
          (e) =>
            e.s > game.state.s - 0.5 &&
            ["barrier", "tractor", "chimney"].includes(e.type),
        );
      for (const code of ["ArrowLeft", "ArrowRight"]) {
        dispatchEvent(
          new KeyboardEvent(
            target && (code === "ArrowRight") === target.x > game.state.x
              ? "keydown"
              : "keyup",
            { code },
          ),
        );
      }
      game.simulate(0.035);
    }
    for (let n = 0; n < 2; n++) game.frame(0.5);
  });
  assert.equal(await page.evaluate(() => game.state.state), "over");
  await shot("end");
  const downloading = page.waitForEvent("download");
  await page.tap("#card");
  await (await downloading).saveAs(dir + "/card.png");
  await page.tap("#share");
  const link = await page.evaluate(() => window.copied);
  assert.match(link, /^https:\/\/game\.test\/#race=0-\d+-\d+$/);
  const original = await page.evaluate(() => game.state.s);
  await page.goto(link);
  await page.waitForFunction(
    () => !document.querySelector("#challenge").hidden,
  );
  assert.match(
    await page.textContent("#challenge"),
    new RegExp(Math.floor(original) + " m"),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Wardrobe lock, equipment persistence, keyboard, touch, jump, scorecard download and challenge passed.",
    link,
  );
} finally {
  await browser.close();
}