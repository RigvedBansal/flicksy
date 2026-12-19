import { expect, test } from "@playwright/test";

// The demo catalogue's fictional posters stand in for the real ones here (D-014).
const shown = (page: import("@playwright/test").Page) =>
  page
    .locator(".fan.live .p:not(.out)")
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.film));

test("the home page fan deals in a new poster every 10 seconds", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const first = await shown(page);
  expect(first).toHaveLength(5);
  await expect.poll(() => shown(page), { timeout: 14_000 }).not.toEqual(first);
  const second = await shown(page);
  // Everything slid one place left and one new poster came in on the right.
  expect(second.slice(0, 4)).toEqual(first.slice(1));
});

test("the fan holds still for people who prefer reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const first = await shown(page);
  await page.waitForTimeout(4_500);
  expect(await shown(page)).toEqual(first);
});

test("each visit gets its own line-up", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const lineups = new Set<string>();
  for (let i = 0; i < 4; i++) {
    await page.goto("/");
    lineups.add((await shown(page)).join());
  }
  expect(lineups.size).toBeGreaterThan(1);
});
