import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e", testMatch: "tutorial.spec.ts", workers: 1, timeout: 15 * 60_000, reporter: "list",
  use: { launchOptions: { executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE }, reducedMotion: "reduce", screenshot: "only-on-failure", acceptDownloads: true, actionTimeout: 10_000 },
  projects: [
    { name: "task-manager", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.TUTORIAL_SHOTS ? 2 : 1, baseURL: "http://localhost:6375" } },
    { name: "lenog-task-manager", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.TUTORIAL_SHOTS ? 2 : 1, baseURL: "http://localhost:6376" } },
  ],
  webServer: [
    { command: "PORT=6375 BASE_PATH=/ pnpm --filter @workspace/task-manager run dev", port: 6375, reuseExistingServer: true, timeout: 120_000 },
    { command: "PORT=6376 BASE_PATH=/ pnpm --filter @workspace/lenog-task-manager run dev", port: 6376, reuseExistingServer: true, timeout: 120_000 },
  ],
});
