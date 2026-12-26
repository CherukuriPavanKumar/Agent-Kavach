import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true, // each test has its own browser, port and key folder
  workers: 3,
});
