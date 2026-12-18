// Captures the main screens at several widths with independent browser contexts.
// Usage: node scripts/screens.mjs <outDir> [baseURL]   (run against a server using the DEMO catalogue)
import { chromium } from "@playwright/test";
import fs from "node:fs";

const out = process.argv[2] ?? "docs/redesign/shots";
const base = process.argv[3] ?? "http://127.0.0.1:3200";
const widths = [375, 390, 430, 768, 1440];
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const H = { "x-flicksy-test": "1" };

async function ctx(w) {
  const mobile = w < 768;
  return browser.newContext({
    viewport: { width: w, height: mobile ? 812 : w === 768 ? 1024 : 900 },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    extraHTTPHeaders: H,
    reducedMotion: "reduce",
  });
}
const shot = (p, name, w) => p.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: false });
const settle = (p) => p.waitForTimeout(600);

async function createRoom(page) {
  await page.goto(base + "/");
  await settle(page);
  const name = page.getByLabel(/name/i).first();
  if (await name.isVisible().catch(() => false)) await name.fill("Rigved");
  await page
    .getByRole("button", { name: /start a movie night|let's pick|find our movie/i })
    .first()
    .click();
  await page.waitForURL(/\/r\//);
  await settle(page);
  return page.url();
}
async function join(page, url, label) {
  await page.goto(url);
  await settle(page);
  await page
    .getByLabel(/name/i)
    .first()
    .fill(label)
    .catch(() => {});
  await page.getByRole("button", { name: /^join/i }).first().click();
  await settle(page);
}
async function voteAll(page, label) {
  for (let i = 0; i < 20; i++) {
    const finish = page.getByRole("button", { name: /finish voting|lock in|i'm done/i });
    if (await finish.isVisible().catch(() => false)) {
      await finish.click();
      return;
    }
    await page.getByRole("button", { name: label, exact: true }).first().click();
    await page.waitForTimeout(120);
  }
}

for (const w of widths) {
  const hc = await ctx(w);
  const host = await hc.newPage();
  await host.goto(base + "/");
  await settle(host);
  await shot(host, "01-home", w);
  const url = await createRoom(host);
  await shot(host, "02-lobby-host-alone", w);
  const gc = await ctx(w);
  const guest = await gc.newPage();
  await guest.goto(url);
  await settle(guest);
  await shot(guest, "03-join", w);
  await join(guest, url, "Aman");
  await host.waitForTimeout(2500);
  await shot(host, "04-lobby-two", w);
  await shot(guest, "05-lobby-guest", w);
  await host.getByRole("button", { name: /start voting/i }).click();
  await settle(host);
  await shot(host, "06-ballot", w);
  await voteAll(host, process.env.WANT ?? "Want this");
  await settle(host);
  await shot(host, "07-waiting", w);
  await guest.waitForTimeout(2500);
  await voteAll(guest, process.env.FINE ?? "Fine by me");
  await host.waitForTimeout(2500);
  await shot(host, "08-reveal-host", w);
  await shot(guest, "09-reveal-guest", w);
  await host
    .getByRole("button", { name: /watching this/i })
    .first()
    .click();
  await settle(host);
  await shot(host, "10-decided", w);
  await hc.close();
  await gc.close();
  console.log("done", w);
}

// No-match path at 390.
{
  const hc = await ctx(390);
  const host = await hc.newPage();
  const url = await createRoom(host);
  const gc = await ctx(390);
  const guest = await gc.newPage();
  await join(guest, url, "Aman");
  await host.waitForTimeout(2500);
  await host.getByRole("button", { name: /start voting/i }).click();
  await settle(host);
  await voteAll(host, process.env.NO ?? "No");
  await guest.waitForTimeout(2500);
  await voteAll(guest, process.env.NO ?? "No");
  await host.waitForTimeout(2500);
  await shot(host, "11-no-match", 390);
  await hc.close();
  await gc.close();
}
await browser.close();
