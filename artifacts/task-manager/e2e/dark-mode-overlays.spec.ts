/**
 * Dark-mode visual regression suite – interactive overlays.
 *
 * These tests supplement the resting-state page screenshots in dark-mode.spec.ts
 * by opening every important overlay element (dialogs, alert dialogs, dropdown
 * menus, select dropdowns, tooltips, popovers) in dark mode and comparing the
 * visible result against a stored baseline.
 *
 * A white-on-dark element inside an overlay will produce a pixel diff that
 * exceeds the tolerance and will fail the test.
 *
 * IMPORTANT – route ordering (same rule as dark-mode.spec.ts):
 *   Playwright evaluates routes in LIFO order (last registered = first matched).
 *   Generic catch-all routes must be registered FIRST; specific overrides LAST.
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

/**
 * A single task whose due date differs from its closure due date.
 * This causes the amber "Changed after Master Closure" tooltip to render.
 */
const MOCK_TASK_WITH_CLOSURE_DIFF = {
  tasks: [
    {
      id: "task-closure-1",
      title: "Review Q3 budget proposal",
      description: "Review and approve Q3 budget",
      status: "todo",
      priority: "high",
      dueDate: "2026-09-15T00:00:00.000Z",
      // Different from dueDate — triggers the amber warning tooltip
      closureDueDate: "2026-09-01T00:00:00.000Z",
      departmentId: null,
      picUserId: null,
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-03T00:00:00.000Z",
      currentStatus: null,
      okrId: null,
      weightage: null,
      isDct: false,
      isParkingLot: false,
    },
  ],
  total: 1,
};

// ---------------------------------------------------------------------------
// Helper: block all external CDN requests (fonts, icons, etc.)
//
// Why: see the matching comment in dark-mode.spec.ts for the full rationale.
// Short version: if a CDN font request succeeds in some runs and fails in
// others, the browser uses different fallback glyphs and produces a pixel diff
// small enough to stay under maxDiffPixels: 200, causing silent false-passes.
// Aborting these requests forces every run to use the same CSS fallback stack.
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
// Helper: register all API mocks (same ordering convention as dark-mode.spec.ts)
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
  await page.route("**/api/tasks**", json(MOCK_TASKS));
  await page.route("**/api/users**", json(MOCK_USERS));
  await page.route("**/api/access-requests**", json(MOCK_ACCESS_REQUESTS));
  // Strategic data: must respond so StrategicManagement and MeetingTracker
  // don't wait forever on loadAllStrategicData().
  await page.route("**/api/strategic-data**", json({}));

  // ---- 2. Specific routes (registered last = highest priority) -------------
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
// Helper: seed localStorage dark theme, navigate, and settle
// ---------------------------------------------------------------------------

async function loadDark(page: Page, path: string) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("theme", "dark");
    } catch {}
  });

  await page.goto(path, { waitUntil: "networkidle" });

  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
  });

  // Let any CSS transitions triggered by class changes finish.
  await page.waitForTimeout(300);

  await page.waitForLoadState("networkidle");
}

// ---------------------------------------------------------------------------
// Helper: wait for an overlay to finish its open animation before snapping
// ---------------------------------------------------------------------------

async function waitForOverlay(
  page: Page,
  selector: string,
  extraMs = 150
) {
  await page.waitForSelector(selector, { state: "visible" });
  // Give Radix animations time to complete.
  await page.waitForTimeout(extraMs);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("Dark mode – overlay visual regression", () => {
  test.beforeEach(async ({ page }) => {
    await mockAllApis(page);
  });

  // ── Dialogs ──────────────────────────────────────────────────────────────

  test("Task list – Add New Task dialog", async ({ page }) => {
    await loadDark(page, "/tasks");
    await page.getByRole("button", { name: "Add New Task" }).click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-task-create-dialog.png");
  });

  test("Task list – Bulk Upload dialog", async ({ page }) => {
    await loadDark(page, "/tasks");
    // Button text is "Bulk-Upload" (hyphenated) with an Upload icon.
    await page.getByRole("button", { name: /Bulk-Upload/i }).click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-bulk-upload-dialog.png");
  });

  test("Parking Lot – Add to Parking Lot dialog", async ({ page }) => {
    await loadDark(page, "/parking-lot");
    await page.getByRole("button", { name: /Add to Parking Lot/i }).click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-parking-lot-create-dialog.png");
  });

  test("DCT – Add DCT dialog", async ({ page }) => {
    await loadDark(page, "/dct");
    // The "Add DCT" button in the toolbar triggers the creation dialog.
    // The first match is the toolbar trigger (not a form submit).
    await page.getByRole("button", { name: /^Add DCT$/i }).first().click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-dct-create-dialog.png");
  });

  test("Departments – New Department dialog", async ({ page }) => {
    await loadDark(page, "/parameters/departments");
    await page.click('[data-testid="button-create-dept"]');
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-new-dept-dialog.png");
  });

  // ── Alert Dialog ──────────────────────────────────────────────────────────

  test("Departments – Delete department alert dialog", async ({ page }) => {
    // Override with one department so the delete button is rendered.
    const dept = {
      id: "dept-1",
      name: "Engineering",
      parentId: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    await page.route("**/api/departments**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ departments: [dept] }),
      })
    );

    await loadDark(page, "/parameters/departments");
    // Wait for the department row to appear before clicking delete.
    await page.waitForSelector('[data-testid="button-delete-dept-dept-1"], button[aria-label*="delete" i], button:has([data-lucide="trash-2"])', {
      state: "visible",
      timeout: 5000,
    }).catch(() => {
      // Fallback: look for any Trash2 icon button in the page.
    });
    // Click the trash/delete button inside the department row.
    const deleteBtn = page
      .locator('button')
      .filter({ has: page.locator('[data-lucide="trash-2"], svg.lucide-trash-2') })
      .first();
    await deleteBtn.click();
    await waitForOverlay(page, '[role="alertdialog"]');
    await expect(page).toHaveScreenshot("overlay-delete-dept-alertdialog.png");
  });

  // ── Select dropdowns ──────────────────────────────────────────────────────

  test("Task list – Status filter select dropdown", async ({ page }) => {
    await loadDark(page, "/tasks");
    await page.click('[data-testid="select-filter-status"]');
    await waitForOverlay(page, '[role="listbox"]');
    await expect(page).toHaveScreenshot("overlay-status-select-open.png");
  });

  test("Task list – Priority filter select dropdown", async ({ page }) => {
    await loadDark(page, "/tasks");
    await page.click('[data-testid="select-filter-priority"]');
    await waitForOverlay(page, '[role="listbox"]');
    await expect(page).toHaveScreenshot("overlay-priority-select-open.png");
  });

  // ── Dropdown menus ────────────────────────────────────────────────────────

  test("Task list – View All / Switch dropdown menu", async ({ page }) => {
    await loadDark(page, "/tasks");
    // The DropdownMenu trigger shows "View All" or "Switch" depending on state.
    // It is always present in the toolbar regardless of data.
    const trigger = page
      .getByRole("button")
      .filter({ hasText: /^(View All|Switch)$/ })
      .first();
    await trigger.click();
    await waitForOverlay(page, '[role="menu"]');
    await expect(page).toHaveScreenshot("overlay-view-all-dropdown.png");
  });

  test("Parking Lot – View All / Switch dropdown menu", async ({ page }) => {
    await loadDark(page, "/parking-lot");
    const trigger = page
      .getByRole("button")
      .filter({ hasText: /^(View All|Switch)$/ })
      .first();
    await trigger.click();
    await waitForOverlay(page, '[role="menu"]');
    await expect(page).toHaveScreenshot("overlay-parking-lot-view-all-dropdown.png");
  });

  // ── Meeting Tracker overlays ──────────────────────────────────────────────

  test("Meeting Tracker – View All / Switch dropdown menu", async ({ page }) => {
    await loadDark(page, "/meeting-tracker");
    // The DropdownMenu trigger shows "View All" or "Switch" in the Attendance toolbar.
    const trigger = page
      .getByRole("button")
      .filter({ hasText: /^(View All|Switch)$/ })
      .first();
    await trigger.click();
    await waitForOverlay(page, '[role="menu"]');
    await expect(page).toHaveScreenshot("overlay-meeting-tracker-view-all-dropdown.png");
  });

  test("Meeting Tracker – Department select dropdown", async ({ page }) => {
    await loadDark(page, "/meeting-tracker");
    // The first Select with placeholder "Department" filters the attendance list.
    const trigger = page
      .locator('[role="combobox"]')
      .filter({ hasText: /Department|All Departments/i })
      .first();
    await trigger.click();
    await waitForOverlay(page, '[role="listbox"]');
    await expect(page).toHaveScreenshot("overlay-meeting-tracker-dept-select.png");
  });

  test("Meeting Tracker – Add to Parking Lot dialog", async ({ page }) => {
    await loadDark(page, "/meeting-tracker");
    // The "Add to Parking Lot" button in the Parking Lot section opens the task creation dialog.
    await page
      .getByRole("button", { name: /Add to Parking Lot/i })
      .first()
      .click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-meeting-tracker-add-parking-lot-dialog.png");
  });

  // ── Strategic Management (SG tab) overlays ────────────────────────────────

  test("Strategic Management – Add Strategic Goal dialog", async ({ page }) => {
    await loadDark(page, "/strategic-management");
    // Wait for hydration (the "Loading…" spinner to disappear).
    await page.waitForSelector('button:has-text("Add Strategic Goal")', {
      state: "visible",
      timeout: 10000,
    });
    await page.getByRole("button", { name: /Add Strategic Goal/i }).click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-strategic-goal-add-dialog.png");
  });

  test("Strategic Management – Add DSO dialog", async ({ page }) => {
    await loadDark(page, "/strategic-management");
    // Switch to the DSO tab.
    await page.waitForSelector('button:has-text("DSO")', {
      state: "visible",
      timeout: 10000,
    });
    await page.getByRole("button", { name: /^DSO$/ }).click();
    // Wait for the Add DSO button to appear.
    await page.waitForSelector('button:has-text("Add DSO")', {
      state: "visible",
      timeout: 5000,
    });
    await page.getByRole("button", { name: /Add DSO/i }).first().click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-dso-add-dialog.png");
  });

  test("Strategic Management – Add Action Plan dialog", async ({ page }) => {
    await loadDark(page, "/strategic-management");
    // Switch to the AP tab.
    await page.waitForSelector('button:has-text("AP")', {
      state: "visible",
      timeout: 10000,
    });
    await page.getByRole("button", { name: /^AP$/ }).click();
    // Wait for the Add Action Plan button to appear.
    await page.waitForSelector('button:has-text("Add Action Plan")', {
      state: "visible",
      timeout: 5000,
    });
    await page.getByRole("button", { name: /Add Action Plan/i }).first().click();
    await waitForOverlay(page, '[role="dialog"]');
    await expect(page).toHaveScreenshot("overlay-ap-add-dialog.png");
  });

  // ── Header overlays ──────────────────────────────────────────────────────

  test("Header – user profile dropdown", async ({ page }) => {
    await loadDark(page, "/tasks");
    // The avatar/name button lives in the desktop top header (hidden md:flex).
    // It shows the user's firstName and role but has no data-testid; filtering
    // by the firstName text ("Test") is the most reliable way to locate it.
    // The mobile header has no avatar button, so this locator is unambiguous.
    await page.locator("button").filter({ hasText: /Test/ }).first().click();
    // Wait for the dropdown to be visible — the "Account Details" link is always
    // rendered as the first menu item.
    await waitForOverlay(page, '[data-testid="nav-account-details"]');
    await expect(page).toHaveScreenshot("overlay-user-profile-dropdown.png");
  });

  test("Header – notification bell popover", async ({ page }) => {
    await loadDark(page, "/tasks");
    // Two bell buttons exist in the DOM (mobile + desktop header).
    // At 1280 px the mobile header is display:none so only the desktop
    // button (index 1, second in DOM order) is actionable.
    await page.locator('button[aria-label="Notifications"]').nth(1).click();
    // The NotificationChatBox renders a motion.div with an empty-state
    // paragraph when MOCK_NOTIFICATIONS is empty. Wait for that text as a
    // stable, CSS-independent signal that the popover is fully open.
    await waitForOverlay(page, "text=No notifications yet");
    await expect(page).toHaveScreenshot("overlay-notification-bell-popover.png");
  });

  // ── Tooltip ───────────────────────────────────────────────────────────────

  test("Task list – closure-date warning tooltip", async ({ page }) => {
    // Override the tasks API to return a task whose dueDate differs from its
    // closureDueDate so the amber warning dot is rendered.
    // This route is registered AFTER beforeEach's mockAllApis, so LIFO ordering
    // means it takes precedence over the generic "**/api/tasks**" catch-all.
    await page.route("**/api/tasks/stats", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ total: 1, todo: 1, in_progress: 0, done: 0, parking_lot: 0 }),
      })
    );
    await page.route("**/api/tasks**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_TASK_WITH_CLOSURE_DIFF),
      })
    );

    await loadDark(page, "/tasks");

    // The amber dot only renders when the task row is visible.
    const amberDot = page.locator(".bg-amber-400").first();
    await amberDot.waitFor({ state: "visible", timeout: 8000 });

    // Hover to trigger the tooltip.
    await amberDot.hover();
    await waitForOverlay(page, '[role="tooltip"]');

    await expect(page).toHaveScreenshot("overlay-closure-date-tooltip.png");
  });
});
