import base from "/home/user/DeepARAM/web/playwright.config";
import { defineConfig } from "@playwright/test";
export default defineConfig({ ...base, testDir: "/home/user/DeepARAM/web/tests/e2e", webServer: undefined, use: { ...base.use, launchOptions: { executablePath: "/opt/pw-browsers/chromium" } }, projects: base.projects?.map(p => ({ ...p, use: { ...p.use, launchOptions: { executablePath: "/opt/pw-browsers/chromium" } } })) });
