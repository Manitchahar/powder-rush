import { chromium } from "playwright";
import assert from "node:assert/strict";
const url = process.argv[2], out = process.argv[3];
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
async function run(name, opts) {
  const p = await (await browser.newContext(opts)).newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) errors.push(m.text().slice(0, 150));
  });
  const t = Date.now();
  await p.goto(url);
  await p.waitForSelector("#loading", { state: "hidden" });
  const load = Date.now() - t;
  await p.click("#play");
  await p.waitForFunction(() => parseInt(document.querySelector("#distance").textContent) > 6);
  await p.screenshot({ path: `${out}/live-${name}.png` });
  assert.deepEqual(errors, []);
  console.log(name, "ready in", load, "ms, playing at", await p.textContent("#distance"));
}
try {
  await Promise.all([
    run("desktop", { viewport: { width: 1024, height: 640 } }),
    run("phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
  ]);
} finally { await browser.close(); }
