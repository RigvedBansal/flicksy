// Renders pitch/pitch.html (four 9:16 pages, sized for a phone screen) with Playwright's Chromium.
//   node scripts/make-pitch.mjs             → pitch/Flicksy-vision.pdf
//   node scripts/make-pitch.mjs --preview   → also pitch/preview-N.png (git-ignored, for checking)
//   node scripts/make-pitch.mjs --stories   → also pitch/stories/flicksy-N.png at 1080 × 1920 (Stories / status)
//
// The PDF is built from high-resolution renders of each page, not Chrome's vector output. The cover's
// tilted poster wall, translucent shading and grain came out with visible tile seams in some PDF viewers
// (seen in macOS Quick Look), and friends open this in whatever their phone has. Images look identical
// everywhere. Links are laid back on top, so "Open Flicksy" stays tappable.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const W = 108; // mm
const H = 192; // mm
const CSS_W = (W / 25.4) * 96; // page width in CSS px
const CSS_H = (H / 25.4) * 96;
const html = path.resolve("pitch/pitch.html");
const browser = await chromium.launch();

async function open(scale) {
  const page = await browser.newPage({
    deviceScaleFactor: scale,
    viewport: { width: Math.ceil(CSS_W), height: Math.ceil(CSS_H) },
  });
  await page.goto("file://" + html);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  // Space the pages apart so a rounded edge never picks up a sliver of the next page.
  await page.addStyleTag({ content: ".page { margin-bottom: 40px }" });
  await page.waitForTimeout(300);
  return page;
}

// Renders every page at pxWide × (pxWide · H/W) and returns the files plus each page's links (in mm).
async function render(dir, name, pxWide, type = "png") {
  const scale = pxWide / CSS_W;
  const page = await open(scale);
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  for (const [i, el] of (await page.$$(".page")).entries()) {
    const box = await el.boundingBox();
    const file = path.join(dir, `${name}${i + 1}.${type}`);
    await page.screenshot({
      path: file,
      type,
      ...(type === "jpeg" ? { quality: 90 } : {}),
      fullPage: true,
      clip: { x: box.x, y: box.y, width: pxWide / scale, height: Math.round((pxWide * H) / W) / scale },
    });
    const links = await el.$$eval(
      "a[href]",
      (as, origin) =>
        as.map((a) => {
          const r = a.getBoundingClientRect();
          const mm = 25.4 / 96;
          return {
            href: a.href,
            x: (r.left - origin.x) * mm,
            y: (r.top - origin.y) * mm,
            w: r.width * mm,
            h: r.height * mm,
          };
        }),
      { x: box.x, y: box.y },
    );
    out.push({ file, links });
  }
  await page.close();
  return out;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flicksy-pitch-"));
const pages = await render(tmp, "page-", 1620, "jpeg"); // 381 dpi at 108 mm wide
const sheet = `<!doctype html><html><head><style>
  @page { size: ${W}mm ${H}mm; margin: 0 }
  * { margin: 0; padding: 0 }
  .p { width: ${W}mm; height: ${H}mm; position: relative; page-break-after: always; overflow: hidden }
  .p:last-child { page-break-after: auto }
  .p img { width: 100%; height: 100%; display: block }
  .p a { position: absolute; display: block }
</style></head><body>${pages
  .map(
    (p) =>
      `<div class="p"><img src="file://${p.file}" />${p.links
        .map(
          (l) => `<a href="${l.href}" style="left:${l.x}mm;top:${l.y}mm;width:${l.w}mm;height:${l.h}mm"></a>`,
        )
        .join("")}</div>`,
  )
  .join("")}</body></html>`;
fs.writeFileSync(path.join(tmp, "sheet.html"), sheet);
const pdf = await browser.newPage();
await pdf.goto("file://" + path.join(tmp, "sheet.html"));
await pdf.waitForLoadState("networkidle");
await pdf.pdf({
  path: "pitch/Flicksy-vision.pdf",
  width: `${W}mm`,
  height: `${H}mm`,
  preferCSSPageSize: true,
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log("wrote pitch/Flicksy-vision.pdf");

if (process.argv.includes("--preview")) await render("pitch", "preview-", 720);
if (process.argv.includes("--stories")) await render("pitch/stories", "flicksy-", 1080);
console.log(process.argv.includes("--stories") ? "wrote pitch/stories" : "");
await browser.close();
