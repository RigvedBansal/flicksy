import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const DB = process.env.E2E_DATABASE_URL || "postgres://localhost:5432/flicksy_e2e";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    // Lets tests reach protected Vercel preview deployments.
    extraHTTPHeaders: {
      // Marks rooms created by tests so they never count as pilot traffic.
      "x-flicksy-test": "1",
      ...(process.env.VERCEL_AUTOMATION_BYPASS
        ? {
            "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS,
            "x-vercel-set-bypass-cookie": "true",
          }
        : {}),
    },
  },
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx tsx scripts/migrate.ts --reset && npx next start -H 127.0.0.1 -p ${PORT}`,
        url: `http://127.0.0.1:${PORT}`,
        reuseExistingServer: false,
        timeout: 60_000,
        env: {
          DATABASE_URL: DB,
          DATABASE_URL_UNPOOLED: DB,
          FLICKSY_CATALOG: "demo",
          FLICKSY_PUBLIC_ORIGIN: "",
          // A throwaway passphrase for the local test server only; real keys live in Vercel.
          FLICKSY_ADMIN_KEY: "e2e-only-owner-passphrase-not-a-secret",
        },
      },
});
