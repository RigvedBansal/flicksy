import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { replay } from "../../src/lib/bracket";

// The single-screen pilot (DECISIONS.md D-024) with both switches on, on fictional demo films.
// These run in simulated browsers (Chromium with phone and laptop viewports), not on physical phones.

const DB = process.env.E2E_DATABASE_URL || "postgres://localhost:5432/flicksy_e2e";
const sql = postgres(DB, { max: 1, prepare: false, onnotice: () => {} });
test.afterAll(() => sql.end());

const PHONE = { width: 360, height: 740 };
const sessionRef = (id: string) =>
  createHash("sha256").update(`flicksy-solo:${id}`).digest("hex").slice(0, 24);
const marks = async (session: string) =>
  (await sql`SELECT marks FROM app.solo_sessions WHERE ref = ${sessionRef(session)}`)[0]?.marks ?? null;

interface Snap {
  session: string;
  seen?: string[];
  cards?: { id: string; title: string }[];
  game?: { seed: string; field: { id: string; title: string; origin: string }[]; log: unknown[] } | null;
}
const snapOf = (page: Page, mode: "quick" | "battle") =>
  page.evaluate((k) => JSON.parse(sessionStorage.getItem(k) ?? "null"), `fk_pilot_${mode}`) as Promise<Snap>;

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Waits for entrance animations to finish, so positions are measured where things come to rest. */
const settled = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));

/**
 * Whether the element sits fully inside the viewport once it has come to rest. On a slow machine a
 * Battle corner can start its slide-in after `settled` returns, so this looks again for up to 3 s
 * before deciding. CI caught the right corner at the start of its 32 px slide (`corner-r`).
 */
async function inView(page: Page, locator: ReturnType<Page["locator"]>) {
  const vp = page.viewportSize()!;
  const deadline = Date.now() + 3000;
  for (;;) {
    await settled(page);
    const box = await locator.boundingBox();
    const ok =
      !!box && box.y >= 0 && box.y + box.height <= vp.height && box.x >= 0 && box.x + box.width <= vp.width;
    if (ok) return true;
    if (Date.now() > deadline) {
      console.log("out of view", vp, box, await locator.getAttribute("aria-label"));
      return false;
    }
    await page.waitForTimeout(150);
  }
}

/* ------------------------------------------------------------------------------------------------ */

// Homepage versions (D-026): each leads with one way to pick and offers the other two beside it.
const VERSIONS = [
  { v: "quick", title: "Still deciding what to watch?", lead: /Show us 3 films/ },
  { v: "battle", title: "Let the films fight it out.", lead: /Start a Movie Battle/ },
  { v: "room", title: "Less scrolling. More watching.", lead: /Start a movie night/ },
] as const;

test("home: every version shows all three ways in on the first phone screen, its own first", async ({
  page,
}) => {
  for (const vp of [PHONE, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    for (const { v, title, lead } of VERSIONS) {
      await page.goto(`/?v=${v}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      const quick = page.getByRole("link", { name: /Show us 3 films/ });
      const battle = page.getByRole("link", { name: /Movie Battle/ });
      const room = page.getByRole("button", { name: /Vote privately|Start a movie night/ });
      for (const l of [quick, battle, room]) expect(await inView(page, l), `${v} ${vp.width}`).toBe(true);
      const first = v === "quick" ? quick : v === "battle" ? battle : room;
      await expect(first).toHaveAccessibleName(lead);
      await expect(first).toHaveClass(/primary/);
      for (const other of [quick, battle, room].filter((l) => l !== first)) {
        await expect(other).toHaveClass(/ghost/);
        expect((await first.boundingBox())!.y).toBeLessThan((await other.boundingBox())!.y);
      }
      // A forced version isn't part of the comparison, so its links carry no version.
      await expect(quick).toHaveAttribute("href", "/pick");
      await expect(battle).toHaveAttribute("href", "/battle");
      expect(await noSideScroll(page)).toBe(true);
    }
  }
});

test("home: a plain visit gets a random version, and its links say which one", async ({ page }) => {
  const seen = new Set<string>();
  for (let i = 0; i < 15 && seen.size < 3; i++) {
    await page.goto("/");
    const v = (await page.locator("[data-home]").getAttribute("data-home"))!;
    seen.add(v);
    await expect(page.getByRole("link", { name: /Show us 3 films/ })).toHaveAttribute(
      "href",
      `/pick?home=${v}`,
    );
    await expect(page.getByRole("link", { name: /Movie Battle/ })).toHaveAttribute(
      "href",
      `/battle?home=${v}`,
    );
  }
  expect([...seen].sort()).toEqual(["battle", "quick", "room"]);
  // Following one into a mode drops the version from the address once it has been read.
  await page.getByRole("link", { name: /Show us 3 films/ }).click();
  await expect(page.getByRole("heading", { name: "Three to talk about" })).toBeVisible();
  await expect(page).toHaveURL(/\/pick$/);
});

test("Quick Pick: swap, undo, three more, reload, settings, confirm", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await page.getByRole("link", { name: /Show us 3 films/ }).click();
  await expect(page.getByRole("heading", { name: "Three to talk about" })).toBeVisible();
  const first = (await snapOf(page, "quick")).cards!.map((c) => c.title);
  expect(first).toHaveLength(3);

  await page.getByRole("button", { name: `Seen it · swap ${first[1]}` }).click();
  await expect(page.getByText(/^Swapped in /)).toBeVisible();
  const swapped = (await snapOf(page, "quick")).cards!.map((c) => c.title);
  expect(swapped[0]).toBe(first[0]);
  expect(swapped[2]).toBe(first[2]);
  expect(swapped[1]).not.toBe(first[1]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await snapOf(page, "quick")).cards!.map((c) => c.title)).toEqual(first);

  // A double tap on "Three more" moves on once.
  const seenBefore = (await snapOf(page, "quick")).seen!.length;
  await page.getByRole("button", { name: "Three more" }).dblclick();
  await expect.poll(async () => (await snapOf(page, "quick")).seen!.length).toBe(seenBefore + 3);
  await page.waitForTimeout(600);
  expect((await snapOf(page, "quick")).seen!.length).toBe(seenBefore + 3);
  const third = (await snapOf(page, "quick")).cards!.map((c) => c.title);
  for (const t of third) expect([...first, ...swapped]).not.toContain(t);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Three to talk about" })).toBeVisible();
  expect((await snapOf(page, "quick")).cards!.map((c) => c.title)).toEqual(third);

  // Details never choose anything.
  await page.getByRole("button", { name: `Details for ${third[0]}` }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Three to talk about" })).toBeVisible();

  await page.getByRole("button", { name: /Film settings/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Hindi" }).click();
  await sheet.getByRole("button", { name: "Use these settings" }).click();
  await expect(page.getByRole("button", { name: /Film settings: Hindi/ })).toBeVisible();
  await expect
    .poll(async () => (await snapOf(page, "quick")).cards!.every((c) => !third.includes(c.title)))
    .toBe(true);
  for (const meta of await page.locator(".qp-body .meta").allTextContents()) expect(meta).toContain("Hindi");

  const pick = (await snapOf(page, "quick")).cards![0];
  await page.getByRole("button", { name: `We're watching this: ${pick.title}` }).click();
  await expect(page.getByText("You're watching")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(pick.title);
  // Where to watch (D-025): the service's own search for the title, on a known host, opened in a new tab.
  const open = page.getByRole("link", { name: /^Open / });
  await expect(open).toBeVisible();
  const href = (await open.getAttribute("href"))!;
  expect(new URL(href).protocol).toBe("https:");
  expect(href).toContain(encodeURIComponent(pick.title));
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("rel", /noreferrer/);
  await expect(page.getByText("Demo films are fictional, so these searches find nothing.")).toBeVisible();
  await page.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(pick.title);

  const session = (await snapOf(page, "quick")).session;
  await expect.poll(() => marks(session)).toMatchObject({ start: true, confirm: true, playback: "yes" });
  expect(await noSideScroll(page)).toBe(true);
});

test("Quick Pick on a laptop: three side by side, every choice above the pinned bar", async ({ page }) => {
  for (const vp of [
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto("/pick");
    await expect(page.getByRole("heading", { name: "Three to talk about" })).toBeVisible();
    await expect(page.locator(".qp-card")).toHaveCount(3);
    const watch = page.getByRole("button", { name: /^We're watching this: / });
    const barTop = (await page.locator(".qp-bar").boundingBox())!.y;
    const tops = new Set<number>();
    for (let i = 0; i < 3; i++) {
      expect(await inView(page, watch.nth(i))).toBe(true);
      const box = (await watch.nth(i).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(barTop);
      tops.add(Math.round(box.y));
    }
    expect(tops.size).toBe(1); // one row
    expect(await inView(page, page.getByRole("button", { name: "Three more" }))).toBe(true);
    expect(await noSideScroll(page)).toBe(true);
  }
});

test("Quick Pick: a small pool shows what exists and says when it runs out", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/pick");
  await expect(page.getByRole("heading", { name: "Three to talk about" })).toBeVisible();
  await page.getByRole("button", { name: /Film settings/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Hindi" }).click();
  await sheet.getByRole("button", { name: "Up to 1 h 40" }).click();
  await expect(sheet.locator(".match-count")).toHaveText("3 films fit.");
  await sheet.getByRole("button", { name: "Use these settings" }).click();
  // Fewer than three new ones if the first deal already showed some of these three.
  await expect(page.getByRole("button", { name: /Film settings: Hindi · Up to 1 h 40/ })).toBeVisible();
  // The three demo films that fit: Hindi, 100 minutes or less.
  const fits = ["d03", "d30", "d32"];
  await expect
    .poll(async () => (await snapOf(page, "quick")).cards!.every((c) => fits.includes(c.id)))
    .toBe(true);
  const before = (await snapOf(page, "quick")).cards!.map((c) => c.id);
  if (await page.getByRole("button", { name: "Three more" }).isEnabled())
    await page.getByRole("button", { name: "Three more" }).click();
  await expect(page.getByText(/every film that fits these settings/)).toBeVisible();
  // The cards stay, nothing is silently widened.
  expect((await snapOf(page, "quick")).cards!.map((c) => c.id)).toEqual(before);
  await expect(page.getByRole("button", { name: "Three more" })).toBeDisabled();
});

/* ------------------------------------------------------------------------------------------------ */

async function startBattle(page: Page) {
  await page.getByRole("button", { name: /^(Deal all 8|Fill remaining spots)/ }).click();
  await page.getByRole("button", { name: "Start the battle" }).click();
  await expect(page.getByRole("heading", { name: "Quarter-final 1 of 4" })).toBeVisible();
}
const corner = (page: Page, side: 0 | 1) => page.locator(".bout .corner").nth(side);
const win = (page: Page, side: 0 | 1) =>
  corner(page, side)
    .getByRole("button", { name: / wins$/ })
    .click();

test("Movie Battle: the brief's fixed A–H draw, reloads, seven decisions, champion H, no confirmation", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await page.getByRole("link", { name: /Movie Battle/ }).click();
  await expect(page.getByRole("heading", { name: "What's everyone backing?" })).toBeVisible();
  await startBattle(page);
  await expect(page.getByText("Everyone make your case. Vote out loud, then tap the winner.")).toBeVisible();
  const s = await snapOf(page, "battle");
  const T = s.game!.field.map((f) => f.title); // A..H in bracket order

  const round = (name: string) => expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  const sides = async () => [
    await corner(page, 0).locator("h2").textContent(),
    await corner(page, 1).locator("h2").textContent(),
  ];

  await round("Quarter-final 1 of 4");
  expect(await sides()).toEqual([T[0], T[1]]);
  await win(page, 0); // A > B
  await round("Quarter-final 2 of 4");
  await win(page, 1); // D > C
  await round("Quarter-final 3 of 4");
  await win(page, 0); // E > F
  await round("Quarter-final 4 of 4");
  await win(page, 1); // H > G
  await round("Semi-final 1 of 2");
  await page.reload(); // reload at the semi-final
  await round("Semi-final 1 of 2");
  expect(await sides()).toEqual([T[0], T[3]]);
  await win(page, 1); // D > A
  await round("Semi-final 2 of 2");
  expect(await sides()).toEqual([T[4], T[7]]);
  await win(page, 1); // H > E
  await round("The final");
  expect(await sides()).toEqual([T[3], T[7]]);
  await win(page, 1); // H > D

  await expect(page.getByText("Tonight's champion")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(T[7]);
  await expect(page.getByRole("list", { name: "Path to the title" }).getByRole("listitem")).toHaveText([
    `Quarter-finalBeat ${T[6]}`,
    `Semi-finalBeat ${T[4]}`,
    `FinalBeat ${T[3]}`,
  ]);
  await page.waitForTimeout(2200); // the reveal settles
  expect(await inView(page, page.getByRole("button", { name: "We're watching this" }))).toBe(true);

  await page.reload(); // reload after the reveal
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(T[7]);
  const after = await snapOf(page, "battle");
  const b = replay(
    after.game!.field.map((f) => f.id),
    after.game!.seed,
    after.game!.log as never,
  ).bracket;
  expect(b.decisions).toBe(7);
  expect(b.champion).toBe(after.game!.field[7].id);
  await expect.poll(() => marks(after.session)).toEqual({ start: true, first_match: true, champion: true });

  // The whole bracket, with the champion's path.
  await page.getByRole("button", { name: "See the whole bracket" }).click();
  await expect(page.locator(".bm-film.path")).toHaveCount(3);
});

test("Movie Battle: rule-outs, a lone film, a coin flip, undo, double taps", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/battle");
  await startBattle(page);
  const T = (await snapOf(page, "battle")).game!.field.map((f) => f.title);

  // A double tap picks once.
  await corner(page, 0)
    .getByRole("button", { name: / wins$/ })
    .dblclick();
  await expect(page.getByRole("heading", { name: "Quarter-final 2 of 4" })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByRole("heading", { name: "Quarter-final 2 of 4" })).toBeVisible();
  expect((await snapOf(page, "battle")).game!.log).toHaveLength(1);

  // Rule one side out: the other waits for the group.
  await corner(page, 0)
    .getByRole("button", { name: `Rule out ${T[2]}` })
    .click();
  await expect(corner(page, 0).getByText("Ruled out")).toBeVisible();
  await expect(page.getByText(`Send ${T[3]} through, or rule it out too?`)).toBeVisible();
  await page.getByRole("button", { name: `Send ${T[3]} through` }).click();
  await expect(page.getByRole("heading", { name: "Quarter-final 3 of 4" })).toBeVisible();
  await expect(page.getByText(`${T[3]} goes through unopposed.`)).toBeVisible();

  // A coin flip: shown plainly, and Undo can't reroll it.
  await page.getByRole("button", { name: "Flip a coin" }).click();
  const coin = page.getByText(/^The coin picked /);
  await expect(coin).toBeVisible({ timeout: 4000 });
  const result = await coin.textContent();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "Quarter-final 3 of 4" })).toBeVisible();
  await page.getByRole("button", { name: "Flip a coin" }).click();
  await expect(page.getByText(/^The coin picked /)).toHaveText(result!, { timeout: 4000 });

  // Both sides ruled out: the branch is empty and the next semi-final waits for a yes.
  await corner(page, 0)
    .getByRole("button", { name: /^Rule out / })
    .click();
  await page
    .locator(".lone-ask")
    .getByRole("button", { name: /^Rule out / })
    .click(); // "Rule it out too"
  await expect(page.getByRole("heading", { name: "Semi-final 1 of 2" })).toBeVisible();
  await win(page, 0);
  await expect(page.getByRole("heading", { name: "Semi-final 2 of 2" })).toBeVisible();
  await expect(page.getByText(/has no opponent here. Send it through\?/)).toBeVisible();
  await page.getByRole("button", { name: /^Send .* through$/ }).click();
  await expect(page.getByRole("heading", { name: "The final" })).toBeVisible();

  // Undo goes back exactly one step, all the way.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "Semi-final 2 of 2" })).toBeVisible();
  await expect(page.getByText(/has no opponent here/)).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("Movie Battle: ruling everything out ends with nothing landed, never a fake champion", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await page.goto("/battle");
  await startBattle(page);
  for (let i = 1; i <= 4; i++) {
    await expect(page.getByRole("heading", { name: `Quarter-final ${i} of 4` })).toBeVisible();
    await corner(page, 0)
      .getByRole("button", { name: /^Rule out / })
      .click();
    await page
      .locator(".lone-ask")
      .getByRole("button", { name: /^Rule out / })
      .click(); // "Rule it out too"
  }
  await expect(page.getByRole("heading", { name: "Nothing landed this time" })).toBeVisible();
  await expect(page.getByText("Tonight's champion")).toHaveCount(0);
  const s = await snapOf(page, "battle");
  await expect.poll(() => marks(s.session)).toEqual({ start: true, first_match: true, empty: true });
  await page.getByRole("button", { name: "Play again" }).click();
  await expect(page.getByRole("heading", { name: "What's everyone backing?" })).toBeVisible();
});

test("Movie Battle: nominations, same-name films, settings clashes, small pools", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/battle");
  const search = page.getByLabel("Add a film");
  await search.fill("second innings");
  await expect(page.getByRole("button", { name: /^Add Second Innings/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Add Second Innings, 2009 · 2 h 18 min · Hindi" }).click();
  await search.fill("second innings");
  await page.getByRole("button", { name: "Add Second Innings, 2022 · 1 h 44 min · English" }).click();
  await expect(page.getByText("2 of 8")).toBeVisible();
  await expect(page.getByRole("button", { name: "Fill remaining spots (6)" })).toBeVisible();
  // The same film twice is refused.
  await search.fill("second innings 2022");
  await expect(page.getByRole("button", { name: "Second Innings, already in the lineup" })).toBeDisabled();

  // A settings change flags the clash; it never removes the film.
  await page.getByRole("button", { name: /Film settings/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Up to 2 h" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Use these settings" }).click();
  await expect(page.getByText("Doesn't fit: Longer than 2 hours")).toBeVisible();
  await page.getByRole("button", { name: "Fill remaining spots (6)" }).click();
  await expect(page.getByRole("button", { name: "Start the battle" })).toBeDisabled();
  await expect(page.getByText("Keep or remove the film that doesn't fit.")).toBeVisible();
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByRole("button", { name: "Start the battle" })).toBeEnabled();
  const s = await snapOf(page, "battle");
  expect(s.game).toBeNull();

  // A pool smaller than eight keeps the lineup, shows the count and offers a way out. No 4-film bracket.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/battle");
  await expect(page.getByText("0 of 8")).toBeVisible();
  await page.getByRole("button", { name: /Film settings/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Up to 1 h 40" }).click();
  await sheet.getByRole("button", { name: "Hindi" }).click();
  await sheet.getByRole("button", { name: "Use these settings" }).click();
  await page.getByRole("button", { name: "Deal all 8" }).click();
  await expect(page.getByText(/spots are still open\. A battle needs 8\./)).toBeVisible();
  await expect(page.getByText("3 of 8")).toBeVisible();
  await expect(page.getByRole("link", { name: "Show us 3 films" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start the battle" })).toHaveCount(0);
});

test("Movie Battle: long titles and missing art stay readable at every size", async ({ page }) => {
  for (const vp of [PHONE, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(vp);
    await page.goto("/battle");
    await page.evaluate(() => sessionStorage.clear());
    await page.goto("/battle");
    const search = page.getByLabel("Add a film");
    await search.fill("ek lambi");
    await page.getByRole("button", { name: /^Add Ek Lambi Raat/ }).click();
    await search.fill("missing poster");
    await page.getByRole("button", { name: /^Add Missing Poster Mystery/ }).click();
    expect(await noSideScroll(page)).toBe(true);
    await startBattle(page);
    const favourites = ["Ek Lambi Raat, Do Pagal Dost Aur Ek Bilkul Galat Baraat", "Missing Poster Mystery"];
    for (let i = 0; i < 7; i++) {
      const titles = await page.locator(".bout .corner h2").allTextContents();
      if (!titles.length) {
        await page.getByRole("button", { name: /^Send .* through$/ }).click();
        continue;
      }
      expect(await noSideScroll(page)).toBe(true);
      const wins = page.locator(".bout .corner").getByRole("button", { name: / wins$/ });
      for (let k = 0; k < (await wins.count()); k++) expect(await inView(page, wins.nth(k))).toBe(true);
      if (titles.includes("Missing Poster Mystery")) {
        const c = corner(page, titles.indexOf("Missing Poster Mystery") as 0 | 1);
        await expect(c.locator(".textcard")).toBeVisible();
      }
      const fav = titles.findIndex((t) => favourites.includes(t));
      await win(page, (fav < 0 ? 0 : fav) as 0 | 1);
      // Read the next match only once it is on screen (CI once read the old pair).
      await expect.poll(() => page.locator(".bout .corner h2").allTextContents()).not.toEqual(titles);
    }
    await expect(page.getByText("Tonight's champion")).toBeVisible();
    await page.waitForTimeout(2200);
    expect(await noSideScroll(page)).toBe(true);
    expect(await inView(page, page.getByRole("button", { name: "We're watching this" }))).toBe(true);
  }
});

test("Movie Battle: confirm once, share without any room details, then play again", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: undefined }));
  await page.setViewportSize(PHONE);
  await page.goto("/battle");
  await startBattle(page);
  for (let i = 0; i < 7; i++) await win(page, 0);
  await expect(page.getByText("Tonight's champion")).toBeVisible();
  const champ = (await page.getByRole("heading", { level: 1 }).textContent())!;

  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("Copied. Paste it anywhere")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  const origin = new URL(page.url()).origin;
  expect(text).toBe(`Our movie night champion was ${champ}. What wins yours? ${origin}/?from=share`);

  await page.getByRole("button", { name: "We're watching this" }).click();
  await expect(page.getByText("You're watching tonight's champion")).toBeVisible();
  await page.reload();
  await expect(page.getByText("You're watching tonight's champion")).toBeVisible();
  await expect(page.getByRole("button", { name: "We're watching this" })).toHaveCount(0); // locked
  const s = await snapOf(page, "battle");
  await expect.poll(() => marks(s.session)).toMatchObject({ champion: true, confirm: true });

  await page.getByRole("button", { name: "Play again" }).click();
  await expect(page.getByRole("heading", { name: "What's everyone backing?" })).toBeVisible();
  const next = await snapOf(page, "battle");
  expect(next.session).not.toBe(s.session);
  await expect
    .poll(
      async () =>
        (await sql`SELECT replay FROM app.solo_sessions WHERE ref = ${sessionRef(next.session)}`)[0]?.replay,
    )
    .toBe(true);
});

test("keyboard only, visible focus, and reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const quick = page.getByRole("link", { name: /Show us 3 films/ });
  for (let i = 0; i < 25 && !(await quick.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("Tab");
  await expect(quick).toBeFocused();
  expect(await quick.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  await page.goto("/battle");
  await page.getByRole("button", { name: "Deal all 8" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Start the battle" })).toBeVisible();
  await page.getByRole("button", { name: "Start the battle" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Quarter-final 1 of 4" })).toBeVisible();
  for (const side of [0, 1] as const)
    expect(await corner(page, side).evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  const pickBtn = corner(page, 0).getByRole("button", { name: / wins$/ });
  for (let i = 0; i < 25 && !(await pickBtn.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("Tab");
  await expect(pickBtn).toBeFocused();
  await page.keyboard.press("Enter");
  // No win flash with reduced motion: the next match is there at once.
  await expect(page.getByRole("heading", { name: "Quarter-final 2 of 4" })).toBeVisible({ timeout: 300 });
});

test("a private room still works with both switches on", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const guest = await (await browser.newContext()).newPage();
  await host.goto("/");
  await host.getByRole("button", { name: /Vote privately|Start a movie night/ }).click();
  await expect(host.getByRole("heading", { name: "Who's watching?" })).toBeVisible();
  const invite = await host.getByLabel("Invite link").inputValue();
  await guest.goto(invite);
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(host.getByText("2 of 6 here")).toBeVisible({ timeout: 10_000 });
  await host.getByRole("button", { name: "Start with 2" }).click();
  for (const p of [guest, host]) {
    await expect(p.getByText(/^1 of \d+/)).toBeVisible({ timeout: 10_000 });
    const total = Number((await p.getByText(/^1 of \d+/).textContent())!.match(/of (\d+)/)![1]);
    for (let i = 0; i < total; i++)
      await p.getByRole("button", { name: i === 0 ? "Want this" : "Fine by me", exact: true }).click();
    await p.getByRole("button", { name: "Finish voting" }).click();
  }
  await expect(host.getByText("Tonight's pick", { exact: true })).toBeVisible();
  const pick = (await host.locator(".reveal-hero .title").textContent())!;
  await expect(guest.locator(".reveal-hero .title")).toHaveText(pick, { timeout: 10_000 });
  await expect(guest.getByRole("button", { name: "We're watching this" })).toHaveCount(0);
});
