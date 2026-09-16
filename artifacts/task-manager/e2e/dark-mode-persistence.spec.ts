/**
 * Dark-mode persistence tests.
 *
 * These tests exercise the user-facing toggle behaviour rather than the
 * visual appearance of the UI in dark mode (that is covered by dark-mode.spec.ts).
 *
 * Test 1 – navigation persistence:
 *   Enable dark mode via the in-app sidebar toggle, then perform full-page
 *   navigations to three different routes and confirm the `dark` class is
 *   still present on `<html>` after each one.  The `dark` class is re-applied
 *   on every page load because `useTheme` reads the `theme` key from
 *   localStorage on its initial render.
 *
 * Test 2 – reload persistence:
 *   Enable dark mode via the toggle, reload the tab, and confirm the preference
 *   was restored from localStorage (not reset to light mode).
 */

import { test, expect, type Page, type Route } from "@playwright/test";

// ---------------------------------------------------------------------------
// Shared mock data (mirrors dark-mode.spec.ts so tests are self-contained)
// ---------------------------------------------------------------------------

const MOCK_USER = {
  id: "user-test-1",
  email: "test@example.com",
  firstName: "Test",
  lastName: "Admin",
  profileImageUrl: null,
  role: "super_admin",
  parentDeptId: null,
  subDeptId: null,
};

const MOCK_ROLE_ACCESS = {
  super_admin: {
    dashboard: true,
    master_list: true,
    parking_lot: true,
    management: true,
    meeting_tracker: true,
    archive: true,
    settings: true,
    parameters: true,
  },
  admin: {
    dashboard: true,
    master_list: true,
    parking_lot: true,
    management: true,
    meeting_tracker: true,
    archive: true,
    settings: false,
    parameters: false,
  },
  user: {
    dashboard: true,
    master_list: true,
    parking_lot: false,
    management: false,
    meeting_tracker: false,
    archive: false,
    settings: false,
    parameters: false,
  },
};

const MOCK_TASKS = { tasks: [], total: 0 };
const MOCK_TASK_STATS = {
  total: 0,
  todo: 0,
  in_progress: 0,
  done: 0,
  parking_lot: 0,
};
const MOCK_DEPARTMENTS = { departments: [] };
const MOCK_USERS: { users: unknown[] } = { users: [] };
const MOCK_USERS_PERMISSIONS: { permissions: Record<string, unknown> } = {
  permissions: {},
};
const MOCK_ATTENDANCE: { records: unknown[] } = { records: [] };
const MOCK_PARKING_LOT_ARCHIVE: { records: unknown[] } = { records: [] };
const MOCK_NOTIFICATIONS: { notifications: unknown[] } = { notifications: [] };
const MOCK_ACCESS_REQUESTS: { requests: unknown[] } = { requests: [] };

// ---------------------------------------------------------------------------
// Helper: block all external CDN requests (fonts, icons, etc.)
// ---------------------------------------------------------------------------

async function blockExternalCdns(page: Page) {
  const CDN_PATTERNS = [
    "**/fonts.googleapis.com/**",
    "**/fonts.gstatic.com/**",
    "**/cdn.jsdelivr.net/**",
    "**/cdnjs.cloudflare.com/**",
    "**/unpkg.com/**",
  ];
  for (const pattern of CDN_PATTERNS) {
    await page.route(pattern, (route) => route.abort());
  }
}

// ---------------------------------------------------------------------------
// Helper: register all API mocks
// ---------------------------------------------------------------------------

async function mockAllApis(page: Page) {
  await blockExternalCdns(page);

  const json =
    (body: unknown) =>
    (route: Route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

  // Generic wildcards (registered first = lowest priority)
  await page.route("**/api/notifications**", json(MOCK_NOTIFICATIONS));
  await page.route("**/api/attendance**", json(MOCK_ATTENDANCE));
  await page.route("**/api/parking-lot-archive**", json(MOCK_PARKING_LOT_ARCHIVE));
  await page.route("**/api/departments**", json(MOCK_DEPARTMENTS));
  await page.route("**/api/tasks**", json(MOCK_TASKS));
  await page.route("**/api/users**", json(MOCK_USERS));
  await page.route("**/api/access-requests**", json(MOCK_ACCESS_REQUESTS));

  // Specific routes (registered last = highest priority)
  await page.route("**/api/healthz", json({ ok: true }));
  await page.route("**/api/app-version", json({ version: "test" }));
  await page.route("**/api/tasks/master-closure", json({ closed: false }));
  await page.route("**/api/tasks/stats", json(MOCK_TASK_STATS));
  await page.route("**/api/users/impersonation-stop", json({ ok: true }));
  await page.route("**/api/users/impersonation-status", json({ active: false }));
  await page.route("**/api/users/permissions", json(MOCK_USERS_PERMISSIONS));
  await page.route("**/api/users/me", json(MOCK_USER));
  await page.route("**/api/access-requests/mine", json(MOCK_ACCESS_REQUESTS));
  await page.route("**/api/role-access", json(MOCK_ROLE_ACCESS));
  await page.route("**/api/auth/user", json({ user: MOCK_USER }));
}

// ---------------------------------------------------------------------------
// Helper: navigate to a page and wait for it to settle
// ---------------------------------------------------------------------------

async function navigateTo(page: Page, path: string) {
  await page.goto(path, { waitUntil: "networkidle" });
  // Allow useTheme's useEffect to run and apply the class.
  await page.waitForTimeout(200);
}

// ---------------------------------------------------------------------------
// Helper: click the dark-mode toggle in the sidebar
// ---------------------------------------------------------------------------

async function enableDarkModeViaToggle(page: Page) {
  // The sidebar button reads "Dark mode" when the current theme is light.
  // Target the first visible match to avoid the hidden mobile-nav duplicate.
  const toggleBtn = page.getByRole("button", { name: /dark mode/i }).first();
  await toggleBtn.waitFor({ state: "visible" });
  await toggleBtn.click();
  // Wait for the useEffect that writes to localStorage and adds the class.
  await page.waitForTimeout(200);
}

async function disableDarkModeViaToggle(page: Page) {
  // The sidebar button reads "Light mode" when the current theme is dark.
  // Target the first visible match to avoid the hidden mobile-nav duplicate.
  const toggleBtn = page.getByRole("button", { name: /light mode/i }).first();
  await toggleBtn.waitFor({ state: "visible" });
  await toggleBtn.click();
  // Wait for the useEffect that writes to localStorage and removes the class.
  await page.waitForTimeout(200);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// System preference tests (OS dark mode, no localStorage)
// ---------------------------------------------------------------------------

test.describe("Dark mode – system preference", () => {
  // Emulate a device/OS that has dark mode enabled.
  test.use({ colorScheme: "dark" });

  test("dark class is applied on load from system preference when no localStorage key exists", async ({
    page,
  }) => {
    await mockAllApis(page);

    // No localStorage is seeded — the browser emulates prefers-color-scheme: dark.
    await navigateTo(page, "/dashboard");

    // useTheme must pick up the system preference without any toggle click.
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});

// ---------------------------------------------------------------------------
// Toggle persistence tests
// ---------------------------------------------------------------------------

test.describe("Dark mode – toggle persistence", () => {
  test.beforeEach(async ({ page }) => {
    // Register API mocks once; route handlers persist across same-page navigations.
    await mockAllApis(page);
  });

  test("dark class persists across page navigations after toggling on", async ({
    page,
  }) => {
    // Seed light mode only when no preference has been stored yet.  Using an
    // unconditional setItem would reset localStorage on every navigation (including
    // the ones after the user toggles to dark), breaking the persistence under test.
    // The test project emulates colorScheme: 'dark', so without this the hook
    // would initialise to dark even before the toggle.
    await page.addInitScript(() => {
      if (!localStorage.getItem("theme")) localStorage.setItem("theme", "light");
    });

    // Start from the dashboard in light mode.
    await navigateTo(page, "/dashboard");

    // Confirm we start in light mode.
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Enable dark mode through the in-app toggle.
    await enableDarkModeViaToggle(page);

    // The dark class must be present on the current page immediately.
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Navigate to the Task List and confirm the dark class was restored from
    // localStorage on page initialisation.
    await navigateTo(page, "/tasks");
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Navigate to Parking Lot.
    await navigateTo(page, "/parking-lot");
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Navigate back to Dashboard.
    await navigateTo(page, "/dashboard");
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("dark class is restored from localStorage after a tab reload", async ({
    page,
  }) => {
    // Seed light mode only when no preference has been stored yet (same
    // reasoning as the navigation-persistence test above).
    await page.addInitScript(() => {
      if (!localStorage.getItem("theme")) localStorage.setItem("theme", "light");
    });

    // Start from the dashboard in light mode.
    await navigateTo(page, "/dashboard");
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Enable dark mode through the in-app toggle.
    await enableDarkModeViaToggle(page);
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Verify localStorage was actually written before we reload.
    const stored = await page.evaluate(() =>
      localStorage.getItem("theme")
    );
    expect(stored).toBe("dark");

    // Reload the tab — simulates the user closing and reopening the page.
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(200);

    // The dark class must be re-applied from localStorage without any toggle click.
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("light mode persists across page navigations after toggling dark mode off", async ({
    page,
  }) => {
    // Navigate to the dashboard first, then seed dark mode via evaluate so the
    // value is NOT replayed on subsequent navigations (unlike addInitScript).
    await navigateTo(page, "/dashboard");
    await page.evaluate(() => localStorage.setItem("theme", "dark"));

    // Reload so useTheme picks up the dark preference from localStorage.
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(200);
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Disable dark mode through the in-app toggle (button reads "Light mode").
    await disableDarkModeViaToggle(page);

    // The dark class must be gone immediately.
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Navigate to the Task List — useTheme must restore the "light" preference.
    await navigateTo(page, "/tasks");
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Navigate to Parking Lot.
    await navigateTo(page, "/parking-lot");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });

  test("light preference is restored from localStorage after a tab reload when dark mode was disabled", async ({
    page,
  }) => {
    // Navigate to the dashboard first, then seed dark mode via evaluate so the
    // value is NOT replayed on subsequent navigations (unlike addInitScript).
    await navigateTo(page, "/dashboard");
    await page.evaluate(() => localStorage.setItem("theme", "dark"));

    // Reload so useTheme picks up the dark preference from localStorage.
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(200);
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Disable dark mode through the in-app toggle.
    await disableDarkModeViaToggle(page);
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Verify localStorage was updated to "light" before we reload.
    const stored = await page.evaluate(() =>
      localStorage.getItem("theme")
    );
    expect(stored).toBe("light");

    // Reload the tab — simulates the user closing and reopening the page.
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(200);

    // localStorage key must still be "light" and the dark class must not appear.
    const storedAfterReload = await page.evaluate(() =>
      localStorage.getItem("theme")
    );
    expect(storedAfterReload).toBe("light");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });
});
