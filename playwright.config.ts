import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const DB = process.env.E2E_DATABASE_URL || "postgres://localhost:5432/flicksy_e2e";
const LOCAL = !process.env.E2E_BASE_URL;
const SERVER_ENV = {
  DATABASE_URL: DB,
  DATABASE_URL_UNPOOLED: DB,
  FLICKSY_CATALOG: "demo",
  FLICKSY_PUBLIC_ORIGIN: "",
  // A throwaway passphrase for the local test server only; real keys live in Vercel.
  FLICKSY_ADMIN_KEY: "e2e-only-owner-passphrase-not-a-secret",
};

// The single-screen pilot (D-024) runs behind two switches. The main server keeps both off, as in
// production; three more servers on the same build and database cover both on and each one alone.
const PILOT = [
  { name: "pilot", port: PORT + 1, quick: true, battle: true },
  { name: "pilot-quick-only", port: PORT + 2, quick: true, battle: false },
  { name: "pilot-battle-only", port: PORT + 3, quick: false, battle: true },
];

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
  projects: [
    {
      name: "phone",
      use: { ...devices["Pixel 7"] },
      testIgnore: /pilot\.spec\.ts/,
      // Against a deployment, say which switches it has on: E2E_QUICK_PICK=on, E2E_BATTLE=on.
      metadata: {
        quick: !LOCAL && process.env.E2E_QUICK_PICK === "on",
        battle: !LOCAL && process.env.E2E_BATTLE === "on",
      },
    },
    ...(LOCAL
      ? PILOT.map((p) => ({
          name: p.name,
          use: { ...devices["Pixel 7"], baseURL: `http://127.0.0.1:${p.port}` },
          testMatch: p.quick && p.battle ? /pilot(-switches)?\.spec\.ts/ : /pilot-switches\.spec\.ts/,
          metadata: { quick: p.quick, battle: p.battle },
        }))
      : []),
  ],
  webServer: LOCAL
    ? [
        {
          command: `npx tsx scripts/migrate.ts --reset && npx next start -H 127.0.0.1 -p ${PORT}`,
          url: `http://127.0.0.1:${PORT}`,
          reuseExistingServer: false,
          timeout: 60_000,
          env: SERVER_ENV,
        },
        ...PILOT.map((p) => ({
          command: `npx next start -H 127.0.0.1 -p ${p.port}`,
          url: `http://127.0.0.1:${p.port}`,
          reuseExistingServer: false,
          timeout: 60_000,
          env: {
            ...SERVER_ENV,
            FLICKSY_QUICK_PICK: p.quick ? "on" : "off",
            FLICKSY_BATTLE: p.battle ? "on" : "off",
          },
        })),
      ]
    : undefined,
});
