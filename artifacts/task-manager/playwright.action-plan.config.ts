import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "action-plan-status.spec.ts",
  workers: 1,
  reporter: "list",
  use: {
    launchOptions: {
      executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "task-manager-desktop",
      use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:6273" },
    },
    {
      name: "lenog-mobile-dark",
      use: {
        ...devices["Pixel 7"],
        colorScheme: "dark",
        baseURL: "http://localhost:6274",
      },
    },
  ],
  webServer: [
    {
      command:
        "PORT=6273 BASE_PATH=/ pnpm --filter @workspace/task-manager run dev",
      port: 6273,
      reuseExistingServer: !process.env.CI,
    },
    {
      command:
        "PORT=6274 BASE_PATH=/ pnpm --filter @workspace/lenog-task-manager run dev",
      port: 6274,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
