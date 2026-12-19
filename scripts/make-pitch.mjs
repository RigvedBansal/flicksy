// Renders pitch/pitch.html to pitch/Flicksy-vision.pdf (and PNG previews) with Playwright's Chromium.
import { chromium } from "@playwright/test";
import path from "node:path";

const html = path.resolve("pitch/pitch.html");
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });
await page.goto("file://" + html);
await page.waitForLoadState("networkidle");
await page.evaluate(() => document.fonts.ready);
await page.pdf({
  path: "pitch/Flicksy-vision.pdf",
  width: "148mm",
  height: "210mm",
  printBackground: true,
  preferCSSPageSize: true,
});
if (process.argv.includes("--preview")) {
  await page.setViewportSize({ width: 560, height: 794 });
  const pages = await page.$$(".page");
  for (const [i, el] of pages.entries()) await el.screenshot({ path: `pitch/preview-${i + 1}.png` });
}
await browser.close();
console.log("wrote pitch/Flicksy-vision.pdf");
