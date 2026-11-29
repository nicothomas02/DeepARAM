import { defineConfig, devices } from "@playwright/test";

// Checks the deployed site after each deploy (workflows/deploy-watch.yml): LIVE_URL is the production
// Worker's address. Screenshots of every page go to test-results/ and are kept as a run artifact.
export default defineConfig({
  testDir: "tests/live",
  timeout: 90_000,
  retries: 1,
  reporter: [["github"], ["list"]],
  use: { baseURL: process.env.LIVE_URL || "https://deeparam.com" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
});
