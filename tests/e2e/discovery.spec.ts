import { expect, test, type Browser, type Page } from "@playwright/test";

// Flicksy-Next.md §1, §5 and §7. Separate browser contexts stand in for separate phones.
const SHOTS = process.env.SHOTS_DIR;
// Exact counts below come from the fictional demo catalogue the local server uses.
const demoCatalog = !process.env.E2E_BASE_URL;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};

async function hostRoom(browser: Browser, viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "Start a movie night" }).click();
  await expect(page.getByRole("heading", { name: "Who's watching?" })).toBeVisible();
  return { ctx, page, invite: await page.getByLabel("Invite link").inputValue() };
}

async function joinAs(browser: Browser, invite: string, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(invite);
  await page.getByLabel("Your name (optional)").fill(name);
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page.getByText(/Waiting for .* to start/)).toBeVisible();
  return page;
}

async function voteAll(page: Page, choice: string) {
  await expect(page.getByText(/^1 of \d+/)).toBeVisible({ timeout: 10_000 });
  const total = Number((await page.getByText(/^1 of \d+/).textContent())!.match(/of (\d+)/)![1]);
  for (let i = 0; i < total; i++) await page.getByRole("button", { name: choice, exact: true }).click();
  await page.getByRole("button", { name: "Finish voting" }).click();
  return total;
}

for (const size of [
  { width: 1363, height: 936 },
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`deck control keeps a small icon and readable summary at ${size.width}px`, async ({ browser }) => {
    const { page } = await hostRoom(browser, size);
    const button = page.getByRole("button", { name: /Tonight's deck/ });
    const box = (await button.boundingBox())!;
    const icon = (await button.locator("svg").boundingBox())!;
    const edit = (await button.locator(".edit").boundingBox())!;
    const text = (await button.locator(".what").boundingBox())!;
    expect(icon.width).toBeLessThanOrEqual(24);
    expect(icon.height).toBeLessThanOrEqual(24);
    if (size.width >= 1000) expect(box.height).toBeLessThan(100);
    // Edit never overlaps the summary.
    expect(text.x + text.width).toBeLessThanOrEqual(edit.x + 1);
    // Enlarged text still wraps instead of clipping.
    await page.addStyleTag({ content: "html { font-size: 150% !important; }" });
    const big = (await button.locator(".what").boundingBox())!;
    expect(big.width).toBeGreaterThan(80);
    if (size.width === 1363) await shot(page, "deck-control-1363");
  });
}

test("nine films: counts agree everywhere and the invite promises 'up to 10'", async ({ browser }) => {
  test.skip(!demoCatalog, "exact counts depend on the demo catalogue");
  const { page } = await hostRoom(browser);
  await page.getByRole("button", { name: /Tonight's deck/ }).click();
  const sheet = page.getByRole("dialog", { name: "Tonight's deck" });
  await sheet.getByRole("button", { name: "Up to 1 h 40", exact: true }).click();
  await expect(sheet.locator(".match-count")).toHaveText("9films fit. A round would deal all 9.");
  await shot(page, "nine-films-sheet");
  await sheet.getByRole("button", { name: "Save filters" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Any language · Up to 1 h 40 · Surprise us")).toBeVisible();
  const wa = await page.getByRole("link", { name: /Invite on WhatsApp/ }).getAttribute("href");
  expect(decodeURIComponent(wa!)).toContain("Up to 10 quick votes, no signup.");
});

test("too few films: no dead-end save, one-tap preview of the smallest change", async ({ browser }) => {
  test.skip(!demoCatalog, "exact counts depend on the demo catalogue");
  const { page } = await hostRoom(browser);
  await page.getByRole("button", { name: /Tonight's deck/ }).click();
  const sheet = page.getByRole("dialog", { name: "Tonight's deck" });
  await sheet.getByRole("button", { name: "Hindi" }).click();
  await sheet.getByRole("button", { name: "Up to 1 h 40", exact: true }).click();
  await expect(
    sheet.getByText("Only 3 films match. A round needs at least 5.", { exact: false }),
  ).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Needs 5 films" })).toBeDisabled();
  await shot(page, "too-few-suggestion");
  await sheet.getByRole("button", { name: /Try Up to 2 h · 8 choices/ }).click();
  await expect(sheet.getByRole("button", { name: "Up to 2 h", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(sheet.locator(".match-count")).toHaveText(/8films fit/);
  await sheet.getByRole("button", { name: "Save filters" }).click();
  await expect(page.getByText("Hindi · Up to 2 h · Surprise us")).toBeVisible();
});

test("lobby: one clear next action, then Start with N", async ({ browser }) => {
  const { page, invite } = await hostRoom(browser);
  await expect(page.getByText("Invite one friend to start · up to 6 people")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Start with/ })).toHaveCount(0);
  await joinAs(browser, invite, "Asha");
  await expect(page.getByRole("button", { name: "Start with 2" })).toBeVisible({ timeout: 10_000 });
  // Invitation tools stay reachable for late arrivals.
  await expect(page.getByRole("link", { name: /Invite on WhatsApp/ })).toBeVisible();
});

test("return to room from a fresh home tab in the same browser", async ({ browser }) => {
  const { ctx, invite } = await hostRoom(browser);
  const tab = await ctx.newPage();
  await tab.goto("/");
  await tab.getByRole("link", { name: "Return to your room" }).click();
  await expect(tab.getByRole("heading", { name: "Who's watching?" })).toBeVisible();
  expect(tab.url()).toContain(`/r/${invite.split("/r/")[1]}`);
  // A different browser has no room and sees no link.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await expect(other.getByRole("link", { name: "Return to your room" })).toHaveCount(0);
});

test("all Seen: host gets 'less obvious picks', guest waits, both get five fresh films", async ({
  browser,
}) => {
  const { page: host, invite } = await hostRoom(browser);
  const guest = await joinAs(browser, invite, "Asha");
  await host.getByRole("button", { name: "Start with 2" }).click({ timeout: 10_000 });
  const first = await voteAll(host, "Want this");
  await voteAll(guest, "Seen it, skip");
  await expect(host.getByRole("heading", { name: "Seen it all?" })).toBeVisible({ timeout: 10_000 });
  await expect(host.getByText(`All ${first} films had already been seen by someone`)).toBeVisible();
  await expect(guest.getByText(/Waiting for the host to deal again/)).toBeVisible({ timeout: 10_000 });
  await expect(guest.getByRole("button", { name: "Same mood, less obvious picks" })).toHaveCount(0);
  await shot(host, "rescue-host");
  await host.getByRole("button", { name: "Same mood, less obvious picks" }).click();
  await expect(host.getByText(/^1 of 5/)).toBeVisible({ timeout: 10_000 });
  await expect(guest.getByText(/^1 of 5/)).toBeVisible({ timeout: 10_000 });
});

test("all No: recovery offers a fresh deck, not the Seen rescue", async ({ browser }) => {
  const { page: host, invite } = await hostRoom(browser);
  const guest = await joinAs(browser, invite, "Asha");
  await host.getByRole("button", { name: "Start with 2" }).click({ timeout: 10_000 });
  await voteAll(host, "No");
  await voteAll(guest, "Fine by me");
  await expect(host.getByRole("heading", { name: "Tough crowd." })).toBeVisible({ timeout: 10_000 });
  await expect(host.getByRole("button", { name: /Deal .* new films/ })).toBeVisible();
  await expect(host.getByRole("button", { name: "Same mood, less obvious picks" })).toHaveCount(0);
});

test("five people reach one decision, and only the host can confirm", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page: host, invite } = await hostRoom(browser);
  const guests = [];
  for (const name of ["Asha", "Bunty", "Chitra", "Dev"]) guests.push(await joinAs(browser, invite, name));
  await expect(host.getByRole("button", { name: "Start with 5" })).toBeVisible({ timeout: 10_000 });
  await host.getByRole("button", { name: "Start with 5" }).click();
  await Promise.all([voteAll(host, "Want this"), ...guests.map((g) => voteAll(g, "Fine by me"))]);
  for (const p of [host, ...guests]) {
    await expect(p.getByText("Tonight's pick", { exact: true })).toBeVisible({ timeout: 15_000 });
  }
  const pick = await host.locator(".reveal-hero .title").textContent();
  for (const g of guests) {
    await expect(g.locator(".reveal-hero .title")).toHaveText(pick!);
    await expect(g.getByRole("button", { name: "We're watching this" })).toHaveCount(0);
  }
  await host.getByRole("button", { name: "We're watching this" }).first().click();
  for (const g of guests) await expect(g.getByText("You're watching")).toBeVisible({ timeout: 10_000 });
});
