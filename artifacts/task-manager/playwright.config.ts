import { defineConfig, devices } from "@playwright/test";

/**
 * Dark-mode visual regression config.
 *
 * • Starts its own Vite dev server on port 6173 so it never conflicts
 *   with the live workflow (18810).
 * • `reuseExistingServer: true` in non-CI environments so a warm server
 *   makes the suite faster.
 * • Screenshots live in e2e/snapshots/ and are committed to source control
 *   as the baseline.  Run `pnpm test:dark:update` to regenerate them after
 *   intentional UI changes.
 */
export default defineConfig({
  testDir: "./e2e",
  snapshotDir: "./e2e/snapshots",
  // Each screenshot must match the baseline within a tight pixel budget.
  // maxDiffPixels is intentionally low to catch even small regressions.
  expect: {
    toHaveScreenshot: {
      maxDiffPixels: 200,
      threshold: 0.05,
    },
  },
  // Never retry – a diff means there is a real regression.
  retries: 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/report" }]],
  use: {
    baseURL: "http://localhost:6173",
    // Disable animations so screenshots are deterministic.
    reducedMotion: "reduce",
    // Full-page screenshots for every test.
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium-dark",
      use: {
        ...devices["Desktop Chrome"],
        colorScheme: "dark",
        viewport: { width: 1280, height: 900 },
      },
    },
  ],
  webServer: {
    command: "PORT=6173 BASE_PATH=/ pnpm --filter @workspace/task-manager run dev",
    port: 6173,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
    env: {
      PORT: "6173",
      BASE_PATH: "/",
      NODE_ENV: "development",
    },
  },
});
