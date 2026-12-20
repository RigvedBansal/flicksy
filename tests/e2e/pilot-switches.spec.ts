import { expect, test } from "@playwright/test";

// The two pilot switches (DECISIONS.md D-024), FLICKSY_QUICK_PICK and FLICKSY_BATTLE. This file runs
// against a server with both off (as production), both on, and each one alone (playwright.config.ts).
// Turning a switch off must restore the existing homepage and keep room links working.

const flags = () => test.info().project.metadata as { quick: boolean; battle: boolean };

test("the homepage offers exactly what the switches allow", async ({ page }) => {
  const { quick, battle } = flags();
  await page.goto("/");
  const quickLink = page.getByRole("link", { name: /Show us 3 films/ });
  const battleLink = page.getByRole("link", { name: /Movie Battle/ });
  if (!quick && !battle) {
    await expect(page.getByRole("heading", { name: /Less scrolling/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start a movie night" })).toBeVisible();
    await expect(quickLink).toHaveCount(0);
    await expect(battleLink).toHaveCount(0);
    return;
  }
  // One version per mode that is on (D-026), plus private votes. Each leads with its own way in.
  const versions = [...(quick ? ["quick"] : []), ...(battle ? ["battle"] : []), "room"];
  await expect(page.locator("[data-home]")).toHaveAttribute(
    "data-home",
    new RegExp(`^(${versions.join("|")})$`),
  );
  for (const v of versions) {
    await page.goto(`/?v=${v}`);
    await expect(page.locator("[data-home]")).toHaveAttribute("data-home", v);
    await expect(page.getByRole("button", { name: /Vote privately|Start a movie night/ })).toBeVisible();
    await expect(quickLink).toHaveCount(quick ? 1 : 0);
    await expect(battleLink).toHaveCount(battle ? 1 : 0);
    const lead =
      v === "quick"
        ? quickLink
        : v === "battle"
          ? battleLink
          : page.getByRole("button", { name: /Start a movie night/ });
    await expect(lead).toHaveClass(/primary/);
  }
  // A version for a switched-off mode can't be forced.
  if (!battle) {
    await page.goto("/?v=battle");
    await expect(battleLink).toHaveCount(0);
  }
});

test("switched-off modes are not there", async ({ request }) => {
  const { quick, battle } = flags();
  expect((await request.get("/pick")).status()).toBe(quick ? 200 : 404);
  expect((await request.get("/battle")).status()).toBe(battle ? 200 : 404);
  const search = await request.post("/api/pilot/search", { data: { settings: {}, q: "chai" } });
  expect(search.status()).toBe(battle ? 200 : 404);
  const pick = await request.post("/api/pilot/pick", { data: { settings: {}, replace: "all", seed: "x" } });
  expect(pick.status()).toBe(quick ? 200 : 404);
  for (const path of ["/pick", "/battle"]) {
    const res = await request.get(path);
    if (res.status() === 200) expect(await res.text()).toContain('name="robots" content="noindex, nofollow"');
  }
});

test("a private room started from the homepage still reaches a result", async ({ browser }) => {
  const { quick, battle } = flags();
  test.skip(!quick && !battle, "two-devices.spec.ts covers the room flow with both switches off");
  const host = await (await browser.newContext()).newPage();
  const guest = await (await browser.newContext()).newPage();
  await host.goto("/");
  await host.getByRole("button", { name: /Vote privately|Start a movie night/ }).click();
  await expect(host.getByRole("heading", { name: "Who's watching?" })).toBeVisible();
  const invite = await host.getByLabel("Invite link").inputValue();
  // An invite opened directly goes to the room, with no mode chooser in the way.
  await guest.goto(invite);
  await expect(guest.getByRole("button", { name: "Join" })).toBeVisible();
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(host.getByText("2 of 6 here")).toBeVisible({ timeout: 10_000 });
  await host.getByRole("button", { name: "Start with 2" }).click();
  for (const p of [guest, host]) {
    await expect(p.getByText(/^1 of \d+/)).toBeVisible({ timeout: 10_000 });
    const total = Number((await p.getByText(/^1 of \d+/).textContent())!.match(/of (\d+)/)![1]);
    for (let i = 0; i < total; i++)
      await p.getByRole("button", { name: i === 1 ? "Want this" : "Fine by me", exact: true }).click();
    await p.getByRole("button", { name: "Finish voting" }).click();
  }
  await expect(host.getByText("Tonight's pick", { exact: true })).toBeVisible();
  const pick = (await host.locator(".reveal-hero .title").textContent())!;
  await expect(guest.locator(".reveal-hero .title")).toHaveText(pick, { timeout: 10_000 });
});
