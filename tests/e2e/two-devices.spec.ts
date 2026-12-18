import { expect, test, type Page } from "@playwright/test";

async function vote(page: Page, choice: string, count: number) {
  for (let i = 0; i < count; i++) {
    await expect(page.getByText(new RegExp(`^${i + 1} of \\d+`))).toBeVisible();
    await page.getByRole("button", { name: choice, exact: true }).click();
  }
}

test("host and guest in separate browsers reach the same confirmed film", async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();

  await host.goto("/");
  await expect(host.getByRole("heading", { name: /Less scrolling/ })).toBeVisible();
  await host.getByRole("button", { name: "Start a movie night" }).click();
  await expect(host.getByRole("heading", { name: "Who's watching?" })).toBeVisible();
  // Name is optional and set in the lobby, not before the first tap.
  await host.getByRole("button", { name: "Add your name" }).click();
  await host.getByLabel("Your name").fill("Rigved");
  await host.getByRole("button", { name: "Save" }).click();
  await expect(host.getByText("Change name")).toBeVisible();
  const invite = await host.getByLabel("Invite link").inputValue();
  expect(invite).toMatch(/\/r\/[A-Za-z0-9_-]+$/);

  // Opening the link alone must not take a seat (link previews, crawlers).
  await guest.goto(invite);
  await expect(guest.getByRole("heading", { name: "Rigved's movie night" })).toBeVisible();
  await expect(host.getByText("Invite one friend to start · up to 6 people")).toBeVisible();
  await guest.getByLabel("Your name (optional)").fill("Aman");
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(guest.getByText("Waiting for Rigved to start.")).toBeVisible();

  // Host sees the guest arrive through polling.
  await expect(host.getByText("2 of 6 here")).toBeVisible({ timeout: 10_000 });
  await host.getByRole("button", { name: "Start with 2" }).click();

  const total = Number((await host.getByText(/^1 of \d+/).textContent())!.match(/of (\d+)/)![1]);
  // Guest refreshes mid-ballot and resumes where they were.
  await expect(guest.getByText(/^1 of \d+/)).toBeVisible({ timeout: 10_000 });
  await vote(guest, "Fine by me", 4);
  await guest.reload();
  await expect(guest.getByText(new RegExp(`^5 of ${total}`))).toBeVisible();
  for (let i = 4; i < total; i++) {
    await guest.getByRole("button", { name: i === 6 ? "Want this" : "Fine by me", exact: true }).click();
  }
  await guest.getByRole("button", { name: "Finish voting" }).click();
  await expect(guest.getByText(`1 of 2 finished`)).toBeVisible();

  await vote(host, "Fine by me", 6);
  await host.getByRole("button", { name: "Want this", exact: true }).click();
  for (let i = 7; i < total; i++) await host.getByRole("button", { name: "Fine by me", exact: true }).click();
  await host.getByRole("button", { name: "Finish voting" }).click();

  // Both want card 7, so it must lead for both people.
  await expect(host.getByText("Tonight's pick", { exact: true })).toBeVisible();
  const pick = (await host.locator(".reveal-hero .title").textContent())!;
  await expect(host.getByText("Both of you want this.")).toBeVisible();
  await expect(host.getByRole("heading", { level: 1 })).toHaveText("Everyone's in.");
  await expect(guest.locator(".reveal-hero .title")).toHaveText(pick, { timeout: 10_000 });
  await expect(guest.getByText("Waiting for the host to confirm.")).toBeVisible();
  await expect(guest.getByRole("button", { name: "We're watching this" })).toHaveCount(0);

  await host.getByRole("button", { name: "We're watching this" }).first().click();
  await expect(host.getByText("You're watching")).toBeVisible();
  await expect(guest.getByText("You're watching")).toBeVisible({ timeout: 10_000 });
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText(pick);

  // Refresh-safe on both sides.
  await host.reload();
  await guest.reload();
  await expect(host.getByRole("heading", { level: 1 })).toHaveText(pick);
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText(pick);

  // A third person arriving late is turned away politely.
  const late = await (await browser.newContext()).newPage();
  await late.goto(invite);
  await expect(late.getByRole("heading", { name: "This room already finished" })).toBeVisible();
});

test("room pages are not indexable and bad links explain themselves", async ({ page, request }) => {
  const res = await request.get("/r/notarealroom123");
  expect(res.headers()["x-robots-tag"]).toContain("noindex");
  expect(res.headers()["referrer-policy"]).toBe("no-referrer");
  await page.goto("/r/notarealroom123");
  await expect(page.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
});

test("guests cannot call host actions through the API", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  await host.goto("/");
  await host.getByRole("button", { name: "Start a movie night" }).click();
  const invite = await host.getByLabel("Invite link").inputValue();
  const token = invite.split("/r/")[1];
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto(invite);
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(guest.getByText(/Waiting for/)).toBeVisible();
  const r = await guestCtx.request.post(`/api/rooms/${token}/start`, { data: {} });
  expect(r.status()).toBe(403);
  const cross = await guestCtx.request.post(`/api/rooms/${token}/start`, {
    data: {},
    headers: { origin: "https://evil.example" },
  });
  expect(cross.status()).toBe(403);
});
