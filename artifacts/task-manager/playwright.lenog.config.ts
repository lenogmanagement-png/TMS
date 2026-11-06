import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["lenog-ui.spec.ts", "workload-tracker.spec.ts"],
  workers: 1,
  timeout: 60000,
  reporter: "list",
  use: {
    launchOptions: {
      executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "task-desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
        baseURL: "http://localhost:6373",
      },
    },
    {
      name: "lenog-mobile",
      use: { ...devices["Pixel 7"], baseURL: "http://localhost:6374" },
    },
  ],
  webServer: [
    {
      command:
        "PORT=6373 BASE_PATH=/ pnpm --filter @workspace/task-manager run dev",
      port: 6373,
      reuseExistingServer: true,
    },
    {
      command:
        "PORT=6374 BASE_PATH=/ pnpm --filter @workspace/lenog-task-manager run dev",
      port: 6374,
      reuseExistingServer: true,
    },
  ],
});
