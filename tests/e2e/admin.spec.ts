import { expect, test } from "@playwright/test";

/** Founder dashboard access (D-020). The local test server uses a throwaway passphrase. */
const PASS = "e2e-only-owner-passphrase-not-a-secret";

test("the dashboard, its export and its login are private", async ({ page, request }) => {
  // No session: the page sends you to sign in, the export doesn't exist.
  await page.goto("/admin/analytics");
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await request.get("/api/admin/export")).status()).toBe(404);
  // A forged cookie gets nothing either.
  const forged = await request.get("/api/admin/export", {
    headers: { cookie: "fk_owner=9999999999999.abc" },
  });
  expect(forged.status()).toBe(404);
  // Never cached, never indexed.
  const res = await request.get("/admin/login");
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(res.headers()["x-robots-tag"]).toContain("noindex");
  // Wrong passphrase.
  const bad = await request.post("/api/admin/session", { data: { passphrase: "nope" } });
  expect(bad.status()).toBe(401);
});

test("the owner signs in with the keyboard on a phone and sees an honest empty dashboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/login");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Owner passphrase")).toBeFocused();
  await page.keyboard.type("wrong passphrase");
  await page.keyboard.press("Enter");
  await expect(page.locator("p[role=alert]")).toHaveText("That passphrase isn't right.");
  await page.getByLabel("Owner passphrase").fill(PASS);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  await expect(page.getByText("Confirmed movie nights", { exact: true })).toBeVisible();
  // Test rooms never reach the live view, so a fresh test database has nothing to show.
  await expect(page.getByText(/No rooms were created in this period/)).toBeVisible();
  await expect(page.getByText("Sample data")).toHaveCount(0);
  // Sections open from the keyboard.
  const acq = page.locator("summary", { hasText: "Acquisition" });
  await acq.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("table", { name: /Rooms by homepage link/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Export: counts only.
  const csv = await page.request.get("/api/admin/export?range=all");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["cache-control"]).toContain("no-store");
  expect(await csv.text()).toMatch(/^section,metric,key,numerator,denominator\n/);
  // The home page says owner mode is on; signing out ends it.
  await page.goto("/");
  await expect(page.getByText(/Owner mode/)).toBeVisible();
  await page.goto("/admin/analytics");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/admin/analytics");
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test("the sample view is clearly fictional and fits a 320 px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/admin/analytics/demo");
  await expect(page.getByText("Fictional sample data.")).toBeVisible();
  await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
  for (const s of ["Acquisition", "Recommendations", "Timing", "Playback and repeat use", "Data quality"]) {
    await page.locator("summary", { hasText: s }).click();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole("link", { name: "Last 30 days" }).click();
  await expect(page).toHaveURL(/range=30d/);
  await expect(page.getByRole("link", { name: "Last 30 days" })).toHaveAttribute("aria-current", "page");
});
