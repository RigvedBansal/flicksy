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

const centreOf = (lineup: (string | undefined)[]) => lineup[2];

test("people can flip through the fan with buttons, keys and taps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const live = page.locator(".live-fan [aria-live]");
  await expect(live).toHaveText("");
  const first = await shown(page);

  await page.getByRole("button", { name: "Next film" }).click();
  await expect.poll(() => shown(page)).toEqual([...first.slice(1), expect.any(String)]);
  await expect(live).not.toHaveText(""); // the new centre film is announced

  await page.getByRole("button", { name: "Previous film" }).click();
  await expect.poll(() => shown(page)).toEqual(first);

  // Arrow keys work once a control in the fan has focus.
  await page.getByRole("button", { name: "Previous film" }).press("ArrowRight");
  await expect.poll(() => shown(page)).toEqual([...first.slice(1), expect.any(String)]);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => shown(page)).toEqual(first);

  // Tapping the poster right of centre brings it to the centre; tapping the centre moves on by one.
  const right = page.locator(`.fan.live .p[data-film="${first[3]}"]`);
  const box = (await right.boundingBox())!;
  await page.mouse.click(box.x + box.width - 10, box.y + box.height * 0.4);
  await expect.poll(async () => centreOf(await shown(page))).toBe(first[3]);
  const centre = (await page.locator(`.fan.live .p[data-film="${first[3]}"]`).boundingBox())!;
  await page.mouse.click(centre.x + centre.width / 2, centre.y + centre.height / 2);
  await expect.poll(async () => centreOf(await shown(page))).toBe(first[4]);
});

test("a sideways swipe flips the fan; an up-and-down swipe leaves it for the page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const first = await shown(page);
  const forward = [...first.slice(1), expect.any(String)];
  // Real touch input through Chrome, so the page's touch-action rules apply as on a phone.
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (dx: number, dy: number, msBetween: number) => {
    const box = (await page.locator(".fan.live").boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) {
      if (msBetween) await page.waitForTimeout(msBetween);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  // A slow drag of just over one poster's width moves exactly one place, either way.
  await swipe(-72, 2, 40);
  await expect.poll(() => shown(page)).toEqual(forward);
  await swipe(72, 2, 40);
  await expect.poll(() => shown(page)).toEqual(first);

  // Quick flicks are unit-tested (settle in tests/unit/fan.test.ts): Chrome paces synthetic touches
  // about 33 ms apart, too slow to make one here.

  const before = await shown(page);
  await swipe(0, -120, 0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0); // the page scrolled
  expect(await shown(page)).toEqual(before);
});

test("sideways trackpad scrolling flips the fan; vertical scrolling does not", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const first = await shown(page);
  const overFan = async () => {
    const box = (await page.locator(".fan.live").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  };
  await overFan();
  await page.mouse.wheel(100, 0);
  await expect.poll(() => shown(page)).toEqual([...first.slice(1), expect.any(String)]);
  await page.mouse.wheel(-100, 0);
  await expect.poll(() => shown(page)).toEqual(first);
  await page.waitForTimeout(300);
  await overFan();
  await page.mouse.wheel(0, 150);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await shown(page)).toEqual(first);
});

test("after someone flips the fan it waits a full 10 seconds before turning on its own", async ({ page }) => {
  test.setTimeout(40_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const first = await shown(page);
  await page.waitForTimeout(6_000);
  await page.getByRole("button", { name: "Next film" }).click();
  await page.mouse.move(0, 0); // not hovering, so only the wait holds it
  await page.locator("h1").click(); // move focus out of the fan
  const touched = await shown(page);
  expect(touched.slice(0, 4)).toEqual(first.slice(1));
  // Without the reset it would have turned 10 s after load, about 4 s from now.
  await page.waitForTimeout(7_000);
  expect(await shown(page)).toEqual(touched);
  await expect.poll(() => shown(page), { timeout: 6_000 }).not.toEqual(touched);
});

test("with reduced motion the fan stays put but can still be flipped by hand", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const first = await shown(page);
  await page.getByRole("button", { name: "Next film" }).click();
  await expect.poll(() => shown(page)).toEqual([...first.slice(1), expect.any(String)]);
});
