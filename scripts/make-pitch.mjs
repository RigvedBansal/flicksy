// Renders pitch/pitch.html (five 9:16 pages, sized for a phone screen) with Playwright's Chromium.
//
// Title-card edition (committed):
//   node scripts/make-pitch.mjs             → pitch/Flicksy-vision.pdf
//   node scripts/make-pitch.mjs --preview   → also pitch/preview-N.png (git-ignored, for checking)
//   node scripts/make-pitch.mjs --stories   → also pitch/stories/flicksy-N.png at 1080 × 1920 (Stories / status)
//
// Poster edition (Rigved's request, 19 Dec 2026): every title card is replaced by the film's real
// poster from the catalogue, downloaded from TMDB into pitch/.cache/. Output goes to pitch/out/, which
// is git-ignored. TMDB images may be cached for six months at most, so they never enter git history.
// Claude never opens this edition (D-014). It checks the layout with --blind, which swaps every
// poster for a grey box and writes pitch/out/blind-N.png.
//   node scripts/make-pitch.mjs --posters [--stories] [--blind]
// Phone screens with posters come from pitch/.cache/screens/ when present (see scripts/pitch-screens.mjs).
//
// The PDF is built from high-resolution renders of each page, not Chrome's vector output. The cover's
// tilted wall, translucent shading and grain came out with visible tile seams in some PDF viewers
// (seen in macOS Quick Look), and friends open this in whatever their phone has. Images look identical
// everywhere. Links are laid back on top, so "Open Flicksy" stays tappable.
import { chromium } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const W = 108; // mm
const H = 192; // mm
const CSS_W = (W / 25.4) * 96; // page width in CSS px
const CSS_H = (H / 25.4) * 96;
const html = path.resolve("pitch/pitch.html");
const arg = (flag) => process.argv.includes(flag);
const POSTERS = arg("--posters");
const BLIND = POSTERS && arg("--blind");
const OUT = POSTERS ? "pitch/out" : "pitch";

/** title|year → local poster file, for every film shown in the PDF. Prints counts only (D-014). */
async function posterMap() {
  const films = await (async () => {
    const page = await browser.newPage();
    await page.goto("file://" + html);
    const list = await page.$$eval(".tc[data-title]", (els) => [
      ...new Set(els.map((e) => `${e.dataset.title}|${e.dataset.year}`)),
    ]);
    await page.close();
    return list;
  })();
  const grey =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' width='2' height='3'><rect width='2' height='3' fill='#777'/></svg>",
    );
  if (BLIND)
    return {
      map: Object.fromEntries(films.map((k) => [k, grey])),
      films: films.length,
      missing: 0,
      fetched: 0,
    };

  const movies = JSON.parse(fs.readFileSync("catalog/real/catalog.json", "utf8")).movies;
  const norm = (t) =>
    t
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const cache = "pitch/.cache/posters";
  fs.mkdirSync(cache, { recursive: true });
  const map = {};
  let missing = 0;
  let fetched = 0;
  for (const key of films) {
    const [title, year] = key.split("|");
    const m = movies.find(
      (x) =>
        String(x.year) === year &&
        x.poster &&
        (norm(x.title) === norm(title) || norm(x.title).startsWith(norm(title) + " ")),
    );
    if (!m) {
      missing++;
      continue;
    }
    const url = m.poster.replace(/\/t\/p\/w\d+\//, "/t/p/w500/");
    const file = path.resolve(cache, crypto.createHash("sha1").update(url).digest("hex") + ".jpg");
    if (!fs.existsSync(file)) {
      const res = await fetch(url);
      if (!res.ok) {
        missing++;
        continue;
      }
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      fetched++;
    }
    map[key] = "file://" + file;
  }
  return { map, films: films.length, missing, fetched };
}

const browser = await chromium.launch();
const posters = POSTERS ? await posterMap() : null;
if (posters)
  console.log(
    `posters: ${posters.films} films, ${posters.films - posters.missing} placed, ${posters.missing} without a poster, ${posters.fetched} downloaded${BLIND ? " (blind: grey boxes)" : ""}`,
  );

let checked = false;
async function open(scale) {
  const page = await browser.newPage({
    deviceScaleFactor: scale,
    viewport: { width: Math.ceil(CSS_W), height: Math.ceil(CSS_H) },
  });
  await page.goto("file://" + html);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  if (posters) {
    const screens = path.resolve("pitch/.cache/screens");
    await page.evaluate(
      ({ map, screens, blind }) => {
        document.body.classList.add("posters");
        for (const el of document.querySelectorAll(".tc[data-title]")) {
          const src = map[`${el.dataset.title}|${el.dataset.year}`];
          if (!src) continue;
          const img = document.createElement("img");
          img.className = "pimg";
          img.alt = "";
          img.src = src;
          el.prepend(img);
          el.classList.add("has-poster");
        }
        // Phone screens captured with posters, when they exist. Blind mode keeps the title-card ones.
        if (screens && !blind)
          for (const img of document.querySelectorAll(".phone img"))
            img.src = "file://" + screens + "/" + img.getAttribute("src").split("/").pop();
      },
      {
        map: posters.map,
        screens: fs.existsSync(path.join(screens, "ballot.jpg")) ? screens : null,
        blind: BLIND,
      },
    );
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    // Counts only: proves every poster and phone screen loaded without anyone looking at them.
    if (!checked) {
      checked = true;
      const c = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll(".tc img.pimg, .phone img")];
        return { total: imgs.length, broken: imgs.filter((i) => i.naturalWidth === 0).length };
      });
      console.log(`images: ${c.total} placed, ${c.broken} failed to load`);
      if (c.broken) process.exitCode = 1;
    }
  }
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

const pdfPath = POSTERS
  ? BLIND
    ? "pitch/out/blind.pdf"
    : "pitch/out/Flicksy-vision-posters.pdf"
  : "pitch/Flicksy-vision.pdf";
fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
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
await pdf.pdf({ path: pdfPath, width: `${W}mm`, height: `${H}mm`, preferCSSPageSize: true });
fs.rmSync(tmp, { recursive: true, force: true });
console.log("wrote", pdfPath);

// Previews are for checking by eye, so the real poster edition never gets them; blind mode does.
if (arg("--preview") && !POSTERS) await render("pitch", "preview-", 720);
if (BLIND) await render(OUT, "blind-", 720);
if (arg("--stories") && !BLIND) {
  await render(path.join(OUT, "stories"), "flicksy-", 1080);
  console.log("wrote", path.join(OUT, "stories"));
}
await browser.close();
