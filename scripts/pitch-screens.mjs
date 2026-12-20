// Phone screenshots for the friends pitch (pitch/pitch.html) on the SHOWCASE catalogue: ten famous
// real films typed by hand with our own blurbs and no posters, so the app shows its title cards and
// no TMDB posters or synopses end up in the PDF or in front of Claude (D-014).
// Usage: start a server with FLICKSY_CATALOG=pitch/showcase-catalog.json, FLICKSY_QUICK_PICK=on and
// FLICKSY_BATTLE=on, then
//   node scripts/pitch-screens.mjs [baseURL]      → pitch/screens/*.jpg
import { chromium } from "@playwright/test";
import fs from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:3200";
const out = process.env.PITCH_SCREENS_OUT ?? "pitch/screens";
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
  await page
    .waitForFunction(
      () => [...document.images].filter((i) => i.loading !== "lazy").every((i) => i.complete),
      null,
      { timeout: 10_000 },
    )
    .catch(() => console.log(`${name}: some images still loading`));
  // Counts only, so poster loading can be checked without anyone looking at the images (D-014).
  const loaded = await page.$$eval("img.poster-img", (imgs) => imgs.filter((i) => i.naturalWidth > 0).length);
  // Where-to-watch buttons (D-025), counted, not read.
  const watch = await page.$$eval(".watch a.btn", (a) => a.length);
  console.log(`${name}: ${loaded} poster image(s) loaded, ${watch} streaming button(s)`);
  await page.screenshot({ path: `${out}/${name}.jpg`, quality: 86 });
};

async function host() {
  const ctx = await phone();
  const page = await ctx.newPage();
  // ?v=room: the homepage version that leads with the private vote (D-026), so the button is predictable.
  await page.goto(base + "/?v=room");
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
const VOTE = { W: "Want this", F: "Fine by me", N: "No", S: "Seen it, skip" };
// Host, Aman, Priya, Kabir. Zindagi Na Milegi Dobara wins: three want it, one is happy with it.
const PLAN = {
  "Zindagi Na Milegi Dobara": "WWWF",
  "3 Idiots": "WFWS",
  Inception: "WFFW",
  Andhadhun: "FFFF",
  Interstellar: "FWNF",
  Dangal: "FSFW",
  "La La Land": "NFWF",
  "Yeh Jawaani Hai Deewani": "FWFN",
  "The Dark Knight": "FFWF",
  "Spider-Man: Into the Spider-Verse": "FNFF",
};
const SHOT_AT = "Zindagi Na Milegi Dobara";

async function vote(page, who, shoot = false) {
  const first = page.getByText(/^1 of \d+/);
  await first.waitFor({ timeout: 15_000 });
  const total = Number((await first.textContent()).match(/of (\d+)/)[1]);
  for (let i = 0; i < total; i++) {
    const group = page.getByRole("group", { name: /^Your vote for / });
    const title = (await group.getAttribute("aria-label")).replace("Your vote for ", "");
    if (shoot && title === SHOT_AT) await shot(page, "ballot");
    const choice = PLAN[title]?.[who] ?? "F";
    await page.getByRole("button", { name: VOTE[choice], exact: true }).click();
    await page.waitForTimeout(150);
  }
  await page.getByRole("button", { name: "Finish voting" }).click();
}

// Quick Pick: three films on one screen (D-024).
{
  const page = await (await phone()).newPage();
  await page.goto(base + "/pick");
  await page.getByRole("heading", { name: "Three to talk about" }).waitFor();
  await shot(page, "quick");
}
// Movie Battle: two nominations, wildcards to eight, the first match.
{
  const page = await (await phone()).newPage();
  await page.goto(base + "/battle");
  for (const q of ["Zindagi", "Inception"]) {
    await page.getByLabel("Add a film").fill(q);
    await page.getByRole("button", { name: /^Add / }).first().click();
  }
  await page.getByRole("button", { name: /^Fill remaining spots/ }).click();
  await page.getByRole("button", { name: "Start the battle" }).click();
  await page.getByRole("heading", { name: "Quarter-final 1 of 4" }).waitFor();
  await shot(page, "battle");
}

// Four friends reach a pick.
const h = await host();
const guests = [];
for (const n of ["Aman", "Priya", "Kabir"]) guests.push(await join(h.invite, n));
await h.page.waitForTimeout(2500);
await shot(h.page, "lobby");
await h.page.getByRole("button", { name: /^Start with/ }).click();
await vote(h.page, 0, true);
await shot(h.page, "waiting");
for (const [k, g] of guests.entries()) await vote(g, k + 1);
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
await browser.close();
console.log("wrote", fs.readdirSync(out).join(", "));
