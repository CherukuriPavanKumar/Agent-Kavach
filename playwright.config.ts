import { defineConfig } from "@playwright/test";

// GitHub's Windows computers are slow: with three browsers at once, a test there could use up its 30 seconds.
const isSlow = process.env.CI !== undefined && process.platform === "win32";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true, // each test has its own browser, port and key folder
  workers: isSlow ? 1 : 3,
});
