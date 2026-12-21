import { chromium } from "playwright";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    offline: true,
  });
  p.on("pageerror", console.error);
  await p.goto(new URL("index.html", import.meta.url).href);
  await p.waitForSelector("#loading", { state: "hidden" });
  await p.waitForTimeout(550);
  await p.screenshot({ path: "portrait.jpg" });
  await p.tap("#next");
  await p.tap("#next");
  await p.tap("#play");
  await p.waitForFunction(
    () => parseInt(document.querySelector("#distance").textContent) > 14,
  );
  await p.screenshot({ path: "ride.jpg" });
} finally {
  await b.close();
}
