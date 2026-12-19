// Screenshots of the single-screen pilot (D-024) for the handover, from a running local demo.
// Demo catalogue only: never point this at a server with real films (D-014).
// Usage: npx tsx scripts/pilot-screens.ts [origin]   (default http://127.0.0.1:3400, launch config flicksy-pilot-demo)
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";

const ORIGIN = process.argv[2] || "http://127.0.0.1:3400";
const OUT = "docs/pilot/screens";

async function settle(page: Page) {
  // The dev server's corner badge isn't part of the product.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
  await page.waitForTimeout(300);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    const demo = await (await browser.newContext()).newPage();
    await demo.goto(ORIGIN);
    if (!(await demo.getByText("Demo films", { exact: true }).count()))
      throw new Error("Not a demo-catalogue server");
    await demo.context().close();

    // 1. Quick Pick on a laptop, where the three films sit side by side.
    const laptop = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1.5,
    });
    const qp = await laptop.newPage();
    await qp.goto(`${ORIGIN}/pick`);
    await qp.getByRole("heading", { name: "Three to talk about" }).waitFor();
    await settle(qp);
    await qp.screenshot({ path: `${OUT}/1-quick-pick-laptop.png` });
    await laptop.close();

    // 2 and 3. Movie Battle on a phone: a quarter-final, then the champion.
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const bt = await phone.newPage();
    await bt.goto(`${ORIGIN}/battle`);
    const search = bt.getByLabel("Add a film");
    await search.fill("chai");
    await bt.getByRole("button", { name: /^Add / }).first().click();
    await bt.getByRole("button", { name: /^Fill remaining spots/ }).click();
    await bt.getByRole("button", { name: "Start the battle" }).click();
    await bt.getByRole("heading", { name: "Quarter-final 1 of 4" }).waitFor();
    await settle(bt);
    await bt.screenshot({ path: `${OUT}/2-battle-match-phone.png` });
    for (let i = 0; i < 7; i++) {
      await bt
        .locator(".bout .corner")
        .first()
        .getByRole("button", { name: / wins$/ })
        .click();
      await bt.waitForTimeout(700);
    }
    await bt.getByText("Tonight's champion").waitFor();
    await settle(bt);
    await bt.screenshot({ path: `${OUT}/3-battle-champion-phone.png` });
    await phone.close();
  } finally {
    await browser.close();
  }
  console.log(`3 screenshots in ${OUT}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
