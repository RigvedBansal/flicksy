import { expect, test } from "@playwright/test";

// Flicksy-Recs-Today.md stage 2 and 4: the one new control, on a small phone, plus a host and a
// guest in separate browser contexts getting the same deck with no scores or votes in it.

test("'Skip the obvious ones' is one reversible tap on a 360 px phone, and both phones get the same deck", async ({
  browser,
}) => {
  const hostCtx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const host = await hostCtx.newPage();
  await host.goto("/");
  await host.getByRole("button", { name: "Start a movie night" }).click();
  await expect(host.getByRole("heading", { name: "Who's watching?" })).toBeVisible();
  const invite = await host.getByLabel("Invite link").inputValue();
  const token = new URL(invite).pathname.split("/").pop()!;

  await host.getByRole("button", { name: /Tonight's deck/ }).click();
  const sheet = host.getByRole("dialog", { name: "Tonight's deck" });
  const toggle = sheet.getByRole("button", { name: "Skip the obvious ones" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  const box = (await toggle.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(360);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.locator("#obvious-hint")).toContainText(/Fewer of the films|little room to vary/);
  // Reversible: a second tap undoes it, and nothing was saved in between.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await sheet.getByRole("button", { name: "Save filters" }).click();
  await expect(sheet).toBeHidden();
  await expect(host.getByRole("button", { name: /Tonight's deck/ })).toContainText("Fewer obvious picks");

  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto(invite);
  await guest.getByLabel("Your name (optional)").fill("Guest");
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(guest.getByText(/Waiting for .* to start/)).toBeVisible();

  await host.getByRole("button", { name: "Start with 2" }).click({ timeout: 10_000 });
  await expect(host.getByText(/^1 of \d+/)).toBeVisible({ timeout: 10_000 });
  await expect(guest.getByText(/^1 of \d+/)).toBeVisible({ timeout: 10_000 });

  const deckOf = async (page: typeof host) => {
    const r = await page.request.get(`/api/rooms/${token}`);
    expect(r.ok()).toBe(true);
    const body = await r.text();
    // Scores, exposure, near-miss seeds and anyone else's votes never leave the server.
    expect(body).not.toMatch(/"(exposure|quality|risk|seedBonus|parts|seeds|nearMiss)"/);
    return (JSON.parse(body).round.movies as { id: string }[]).map((m) => m.id);
  };
  const hostDeck = await deckOf(host);
  expect(hostDeck.length).toBeGreaterThanOrEqual(5);
  expect(await deckOf(guest)).toEqual(hostDeck);
  // Reload keeps the same order.
  await guest.reload();
  await expect(guest.getByText(/^1 of \d+/)).toBeVisible({ timeout: 10_000 });
  expect(await deckOf(guest)).toEqual(hostDeck);
  await hostCtx.close();
  await guestCtx.close();
});
