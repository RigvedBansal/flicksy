import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL || "postgres://localhost:5432/flicksy_test",
      FLICKSY_CATALOG: "demo",
    },
    globalSetup: ["tests/unit/global-setup.ts"],
    testTimeout: 20000,
  },
});
