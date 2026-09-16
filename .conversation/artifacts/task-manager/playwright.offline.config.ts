import { defineConfig, devices } from "@playwright/test";

/**
 * Offline-sync functional test config.
 *
 * Runs the offline-sync.spec.ts suite which verifies that strategic data
 * saved while the network was unavailable survives a tab close and is
 * re-synced to the server on the next page load.
 *
 * • Uses a dedicated port (6174) so it never conflicts with the live
 *   workflow or the dark-mode visual regression suite (6173).
 * • No screenshot comparison — these are pure functional/behavioral tests.
 * • `reuseExistingServer: true` in non-CI environments for faster iteration.
 *
 * Run:
 *   pnpm --filter @workspace/task-manager run test:offline
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/offline-sync.spec.ts",
  // No screenshot comparison settings needed
  retries: 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/report-offline" }]],
  use: {
    baseURL: "http://localhost:6174",
    // Disable animations for determinism
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "chromium-offline",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 900 },
      },
    },
  ],
  webServer: {
    command: "PORT=6174 BASE_PATH=/ pnpm --filter @workspace/task-manager run dev",
    port: 6174,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
    env: {
      PORT: "6174",
      BASE_PATH: "/",
      NODE_ENV: "development",
    },
  },
});
