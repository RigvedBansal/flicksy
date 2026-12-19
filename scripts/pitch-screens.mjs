// Phone screenshots for the friends pitch (pitch/pitch.html), always on the DEMO catalogue:
// fictional films, so no TMDB posters or synopses end up in the PDF or in front of Claude (D-014).
// Usage: start a server with FLICKSY_CATALOG=demo, then
//   node scripts/pitch-screens.mjs [baseURL]      → pitch/screens/*.png
import { chromium } from "@playwright/test";
import fs from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:3200";
const out = "pitch/screens";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();

const phone = () =>
  browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    extraHTTPHeaders: { "x-flicksy-test": "1" },
  });
const shot = async (page, name) => {
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/${name}.jpg`, quality: 82 });
};

async function host() {
  const ctx = await phone();
  const page = await ctx.newPage();
  await page.goto(base + "/");
  await shot(page, "home");
  await page.getByRole("button", { name: "Start a movie night" }).click();
  await page.getByRole("heading", { name: "Who's watching?" }).waitFor();
  return { page, invite: await page.getByLabel("Invite link").inputValue() };
}
async function join(invite, name) {
  const ctx = await phone();
  const page = await ctx.newPage();
  await page.goto(invite);
  await page.getByLabel("Your name (optional)").fill(name);
  await page.getByRole("button", { name: "Join" }).click();
  await page.getByText(/Waiting for .* to start/).waitFor();
  return page;
}
async function vote(page, pick, shotAt) {
  const first = page.getByText(/^1 of \d+/);
  await first.waitFor({ timeout: 15_000 });
  const total = Number((await first.textContent()).match(/of (\d+)/)[1]);
  for (let i = 0; i < total; i++) {
    if (shotAt !== undefined && i === shotAt) await shot(page, "ballot");
    await page.getByRole("button", { name: pick(i), exact: true }).click();
    await page.waitForTimeout(150);
  }
  await page.getByRole("button", { name: "Finish voting" }).click();
}

// Room 1: four friends reach a pick.
{
  const h = await host();
  const guests = [];
  for (const n of ["Aman", "Priya", "Kabir"]) guests.push(await join(h.invite, n));
  await h.page.waitForTimeout(2500);
  await shot(h.page, "lobby");
  await h.page.getByRole("button", { name: /^Start with/ }).click();
  // Card 3 is the favourite: three want it, one is fine with it.
  await vote(h.page, (i) => (i === 2 ? "Want this" : i % 3 === 0 ? "No" : "Fine by me"), 2);
  await shot(h.page, "waiting");
  for (const [k, g] of guests.entries())
    await vote(g, (i) =>
      i === 2 ? (k === 2 ? "Fine by me" : "Want this") : i % 4 === 1 ? "No" : "Fine by me",
    );
  await h.page
    .getByRole("button", { name: /watching this/i })
    .first()
    .waitFor({ timeout: 15_000 });
  await shot(h.page, "reveal");
  await h.page
    .getByRole("button", { name: /watching this/i })
    .first()
    .click();
  await shot(h.page, "decided");
}

// Room 2: everyone has seen everything → the rescue round.
{
  const h = await host();
  const g = await join(h.invite, "Aman");
  await h.page.waitForTimeout(2500);
  await h.page.getByRole("button", { name: /^Start with/ }).click();
  await vote(h.page, () => "Seen it, skip");
  await vote(g, () => "Seen it, skip");
  await h.page.getByRole("heading", { name: "Seen it all?" }).waitFor({ timeout: 15_000 });
  await shot(h.page, "rescue");
}
await browser.close();
console.log("wrote", fs.readdirSync(out).join(", "));
