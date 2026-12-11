import { defineConfig, devices } from "@playwright/test";

// The desktop app's pages against the LIVE site (tests/app-live, workflow app-live-check.yml). Tests run side by side;
// each fails on what it found. LIVE_SITE=<origin> tests another deploy.
export default defineConfig({
  testDir: "tests/app-live",
  timeout: 600_000,
  workers: process.env.CI ? 4 : 3,
  fullyParallel: true,
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { trace: "off", screenshot: "only-on-failure", launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {} },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
