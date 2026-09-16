/**
 * Dark-mode visual regression suite.
 *
 * Each test:
 *  1. Seeds localStorage with `theme=dark` via addInitScript so React's
 *     useTheme hook initialises in dark mode on the very first render
 *     (before any React effect can remove the class).
 *  2. Mocks all API calls so pages render without a live backend.
 *  3. Waits for the page to settle (no pending network, no CSS animations).
 *  4. Takes a full-viewport screenshot and compares it to the stored baseline.
 *
 * IMPORTANT – route ordering:
 *   Playwright evaluates routes in LIFO order (last registered = first matched).
 *   Generic wildcard handlers (e.g. "**\/api\/users**") must be registered
 *   FIRST so that specific routes registered afterwards take precedence and
 *   are matched before the catch-all.
 *
 * To regenerate baselines after intentional UI changes:
 *   pnpm --filter @workspace/task-manager run test:dark:update
 */

import { test, expect, type Page, type Route } from "@playwright/test";

// ---------------------------------------------------------------------------
// Shared mock data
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

/** An access matrix that allows everything for super_admin. */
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
// Must be a keyed object, not an array — app code indexes it as permissions[userId]
const MOCK_USERS_PERMISSIONS: { permissions: Record<string, unknown> } = {
  permissions: {},
};
const MOCK_ATTENDANCE: { records: unknown[] } = { records: [] };
const MOCK_PARKING_LOT_ARCHIVE: { records: unknown[] } = { records: [] };
const MOCK_NOTIFICATIONS: { notifications: unknown[] } = { notifications: [] };
const MOCK_ACCESS_REQUESTS: { requests: unknown[] } = { requests: [] };

// ---------------------------------------------------------------------------
// Helper: block all external CDN requests (fonts, icons, etc.)
//
// Why: The app loads web fonts from fonts.googleapis.com / fonts.gstatic.com.
// If those requests succeed during a test run, Chromium uses the real font
// glyphs; if they fail (network blip, CDN outage, offline CI), it falls back
// to a system font.  The pixel diff between the two is small enough to stay
// under maxDiffPixels: 200, so a broken font load would silently produce a
// stale baseline or a false-pass comparison.
//
// Aborting the requests forces every run to use the same CSS-defined fallback
// font stack, making baselines stable and environment-independent.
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
// Helper: register all API mocks for a page
//
// Registration order matters — Playwright LIFO means the last route registered
// wins. Register generic catch-alls FIRST, specific overrides LAST.
// ---------------------------------------------------------------------------

async function mockAllApis(page: Page) {
  // Block external CDN requests before any API mocks so font/icon loads never
  // reach the network and baselines stay deterministic.
  await blockExternalCdns(page);

  const json =
    (body: unknown) =>
    (route: Route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

  // ---- 1. Generic wildcards (registered first = lowest priority) -----------
  await page.route("**/api/notifications**", json(MOCK_NOTIFICATIONS));
  await page.route("**/api/attendance**", json(MOCK_ATTENDANCE));
  await page.route("**/api/parking-lot-archive**", json(MOCK_PARKING_LOT_ARCHIVE));
  await page.route("**/api/departments**", json(MOCK_DEPARTMENTS));
  // Generic tasks catch-all (will not fire for /tasks/stats or /tasks/master-closure
  // because those specific routes are registered later and therefore win)
  await page.route("**/api/tasks**", json(MOCK_TASKS));
  // Generic users catch-all (will not fire for /users/me, /users/permissions,
  // etc. because those specific routes are registered later and therefore win)
  await page.route("**/api/users**", json(MOCK_USERS));
  // Generic access-requests catch-all
  await page.route("**/api/access-requests**", json(MOCK_ACCESS_REQUESTS));

  // ---- 2. Specific routes (registered last = highest priority) -------------
  await page.route("**/api/healthz", json({ ok: true }));
  await page.route("**/api/app-version", json({ version: "test" }));

  // tasks sub-routes — must come after the generic tasks** handler
  await page.route("**/api/tasks/master-closure", json({ closed: false }));
  await page.route("**/api/tasks/stats", json(MOCK_TASK_STATS));

  // users sub-routes — must come after the generic users** handler
  await page.route("**/api/users/impersonation-stop", json({ ok: true }));
  await page.route("**/api/users/impersonation-status", json({ active: false }));
  await page.route("**/api/users/permissions", json(MOCK_USERS_PERMISSIONS));
  await page.route("**/api/users/me", json(MOCK_USER));

  // access-requests sub-routes — must come after the generic handler
  await page.route("**/api/access-requests/mine", json(MOCK_ACCESS_REQUESTS));

  // Top-level routes with no wildcard conflict
  await page.route("**/api/role-access", json(MOCK_ROLE_ACCESS));
  await page.route("**/api/auth/user", json({ user: MOCK_USER }));
}

// ---------------------------------------------------------------------------
// Helper: seed localStorage dark theme before page loads, navigate, settle
// ---------------------------------------------------------------------------

async function loadDark(page: Page, path: string) {
  // Inject localStorage BEFORE navigation so useTheme() reads "dark" on its
  // very first call — this prevents the React effect from ever removing the class.
  await page.addInitScript(() => {
    try {
      localStorage.setItem("theme", "dark");
    } catch {}
  });

  await page.goto(path, { waitUntil: "networkidle" });

  // Belt-and-suspenders: ensure the class is present even if addInitScript
  // ran after the initial synchronous render (shouldn't happen, but cheap).
  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
  });

  // Let any CSS transitions triggered by class changes finish.
  await page.waitForTimeout(300);

  // Final settle — wait for any deferred network requests to complete.
  await page.waitForLoadState("networkidle");
}

// ---------------------------------------------------------------------------
// Tests – one per major page
// ---------------------------------------------------------------------------

test.describe("Dark mode – visual regression", () => {
  test.beforeEach(async ({ page }) => {
    await mockAllApis(page);
  });

  test("Landing page", async ({ page }) => {
    await loadDark(page, "/");
    await expect(page).toHaveScreenshot("landing.png", { fullPage: true });
  });

  test("Dashboard", async ({ page }) => {
    await loadDark(page, "/dashboard");
    await expect(page).toHaveScreenshot("dashboard.png", { fullPage: true });
  });

  test("Task List", async ({ page }) => {
    await loadDark(page, "/tasks");
    await expect(page).toHaveScreenshot("task-list.png", { fullPage: true });
  });

  test("Parking Lot", async ({ page }) => {
    await loadDark(page, "/parking-lot");
    await expect(page).toHaveScreenshot("parking-lot.png", { fullPage: true });
  });

  test("Meeting Tracker", async ({ page }) => {
    await loadDark(page, "/meeting-tracker");
    await expect(page).toHaveScreenshot("meeting-tracker.png", { fullPage: true });
  });

  test("Strategic Management", async ({ page }) => {
    await loadDark(page, "/strategic-management");
    await expect(page).toHaveScreenshot("strategic-management.png", {
      fullPage: true,
    });
  });

  test("DCT", async ({ page }) => {
    await loadDark(page, "/dct");
    await expect(page).toHaveScreenshot("dct.png", { fullPage: true });
  });

  test("Archive", async ({ page }) => {
    await loadDark(page, "/archive");
    await expect(page).toHaveScreenshot("archive.png", { fullPage: true });
  });

  test("Archive – Attendance", async ({ page }) => {
    await loadDark(page, "/archive/attendance");
    await expect(page).toHaveScreenshot("archive-attendance.png", {
      fullPage: true,
    });
  });

  test("Archive – Parking Lot", async ({ page }) => {
    await loadDark(page, "/archive/parking-lot");
    await expect(page).toHaveScreenshot("archive-parking-lot.png", {
      fullPage: true,
    });
  });

  test("Archive – Master List", async ({ page }) => {
    await loadDark(page, "/archive/master-list");
    await expect(page).toHaveScreenshot("archive-master-list.png", {
      fullPage: true,
    });
  });

  test("Org Chart", async ({ page }) => {
    await loadDark(page, "/parameters/org-chart");
    await expect(page).toHaveScreenshot("org-chart.png", { fullPage: true });
  });

  test("Departments", async ({ page }) => {
    await loadDark(page, "/parameters/departments");
    await expect(page).toHaveScreenshot("departments.png", { fullPage: true });
  });

  test("Job Role", async ({ page }) => {
    await loadDark(page, "/parameters/job-role");
    await expect(page).toHaveScreenshot("job-role.png", { fullPage: true });
  });

  test("Parameters Management", async ({ page }) => {
    await loadDark(page, "/parameters/management");
    await expect(page).toHaveScreenshot("parameters-management.png", {
      fullPage: true,
    });
  });

  test("Users", async ({ page }) => {
    await loadDark(page, "/users");
    await expect(page).toHaveScreenshot("users.png", { fullPage: true });
  });

  test("Users – Permissions", async ({ page }) => {
    await loadDark(page, "/users/permissions");
    await expect(page).toHaveScreenshot("users-permissions.png", {
      fullPage: true,
    });
  });

  test("Role Access", async ({ page }) => {
    await loadDark(page, "/role-access");
    await expect(page).toHaveScreenshot("role-access.png", { fullPage: true });
  });

  test("Role Access – Super Admin", async ({ page }) => {
    await loadDark(page, "/role-access/super-admin");
    await expect(page).toHaveScreenshot("role-access-super-admin.png", {
      fullPage: true,
    });
  });

  test("Role Access – Admin", async ({ page }) => {
    await loadDark(page, "/role-access/admin");
    await expect(page).toHaveScreenshot("role-access-admin.png", {
      fullPage: true,
    });
  });

  test("Role Access – Users", async ({ page }) => {
    await loadDark(page, "/role-access/users");
    await expect(page).toHaveScreenshot("role-access-users.png", {
      fullPage: true,
    });
  });

  test("Account Profile", async ({ page }) => {
    await loadDark(page, "/settings/profile");
    await expect(page).toHaveScreenshot("account-profile.png", {
      fullPage: true,
    });
  });

  test("Account Settings", async ({ page }) => {
    await loadDark(page, "/settings/account");
    await expect(page).toHaveScreenshot("account-settings.png", {
      fullPage: true,
    });
  });

  // ---------------------------------------------------------------------------
  // Calendar date-picker dark-mode tests
  //
  // The fixture page (/test/calendar) renders the Calendar component in every
  // visual state so we can confirm each one looks correct in dark mode:
  //   • default (no selection)
  //   • single day selected
  //   • today highlighted
  //   • disabled days (weekends)
  //   • range selection (start / middle / end)
  //   • month/year dropdown controls
  // ---------------------------------------------------------------------------

  test("Calendar – all states", async ({ page }) => {
    await loadDark(page, "/test/calendar");
    // Wait for the calendar widgets to be visible before snapping.
    await page.waitForSelector("[data-slot=calendar]");
    await expect(page).toHaveScreenshot("calendar-all-states.png", {
      fullPage: true,
    });
  });

  test("Calendar – dropdown controls legible", async ({ page }) => {
    await loadDark(page, "/test/calendar");
    await page.waitForSelector("[data-slot=calendar]");
    // Scroll to the dropdown section (last calendar on the page).
    const dropdownSection = page.locator("section").last();
    await dropdownSection.scrollIntoViewIfNeeded();
    // Capture just the dropdown calendar to confirm legibility.
    await expect(dropdownSection).toHaveScreenshot(
      "calendar-dropdown-dark.png"
    );
  });
});
