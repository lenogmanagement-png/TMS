import { test, expect, type Page } from "@playwright/test";

async function setup(page: Page, restricted = false, fail = false) {
  const writes: string[] = [];
  const user = {
    id: "owner",
    firstName: "Alex",
    lastName: "Morgan",
    email: "alex@example.test",
    role: "admin",
    parentDeptId: "ops",
    subDeptId: null,
  };
  const now = new Date();
  const past = new Date(now);
  past.setDate(now.getDate() - 7);
  const future = new Date(now);
  future.setDate(now.getDate() + 7);
  const tasks = [
    {
      id: "open-001",
      title: "Operations review",
      departmentId: "ops",
      picUserId: "owner",
      status: "todo",
      currentStatus: null,
      priority: "high",
      dueDate: future.toISOString(),
    },
    {
      id: "late-001",
      title: "Overdue finance action",
      departmentId: "finance",
      picUserId: null,
      status: "in_progress",
      currentStatus: "pending",
      priority: "medium",
      dueDate: past.toISOString(),
    },
    {
      id: "done-001",
      title: "Archived task",
      departmentId: "ops",
      picUserId: "owner",
      status: "done",
      currentStatus: null,
      priority: "low",
      dueDate: past.toISOString(),
      completedAt: now.toISOString(),
    },
    {
      id: "done-002",
      title: "Completed this period",
      departmentId: "ops",
      picUserId: "owner",
      status: "todo",
      currentStatus: "completed",
      priority: "high",
      dueDate: past.toISOString(),
    },
    {
      id: "meet-001",
      title: "Meeting follow up",
      departmentId: "ops",
      picUserId: "owner",
      status: "todo",
      currentStatus: null,
      priority: "high",
      dueDate: future.toISOString(),
      source: "meeting_tracker",
    },
    {
      id: "park-001",
      title: "Parking lot follow up",
      departmentId: "ops",
      picUserId: "owner",
      status: "parking_lot",
      currentStatus: null,
      priority: "medium",
      dueDate: past.toISOString(),
    },
  ].map((t) => ({
    ...t,
    userId: "owner",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    description: t.title,
  }));
  await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!["GET", "HEAD"].includes(request.method()))
      writes.push(`${request.method()} ${path}`);
    if (fail && path === "/api/tasks")
      return route.fulfill({ status: 500, json: { error: "Unavailable" } });
    const responses: Record<string, unknown> = {
      "/api/auth/user": { user },
      "/api/role-access": {
        admin: {
          dashboard: true,
          master_list: true,
          meeting_tracker: !restricted,
          parking_lot: !restricted,
          settings: false,
          management: false,
          archive: false,
          parameters: false,
        },
      },
      "/api/tasks": { tasks },
      "/api/departments": {
        departments: [
          { id: "ops", name: "Operations", parentId: null },
          { id: "finance", name: "Finance", parentId: null },
        ],
      },
      "/api/users": { users: [user] },
      "/api/notifications": { notifications: [] },
      "/api/users/impersonation-status": { isImpersonating: false },
      "/api/app-version": { version: "ui-test" },
      "/api/access-requests/mine": { request: null },
    };
    if (path === "/api/tasks/open-001")
      return route.fulfill({ json: tasks[0] });
    if (path === "/api/tasks/open-001/remarks")
      return route.fulfill({
        json: [
          {
            id: "comment-1",
            text: "Review ready for discussion",
            createdAt: now.toISOString(),
            userName: "Alex",
            userEmail: user.email,
          },
        ],
      });
    return route.fulfill({ json: responses[path] ?? {} });
  });
  return writes;
}
function kpi(page: Page, label: string) {
  return page
    .locator(".lenog-kpi")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("strong");
}

test("analytics use real responses, reconcile completion, and filters never write records", async ({
  page,
}, testInfo) => {
  const writes = await setup(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "TASK MANAGEMENT DASHBOARD" }),
  ).toBeVisible();
  await expect(kpi(page, "TOTAL TASKS")).toHaveText("5");
  await expect(kpi(page, "COMPLETED")).toHaveText("2");
  await expect(kpi(page, "OVERDUE")).toHaveText("1");
  await expect(kpi(page, "COMPLETION RATE")).toHaveText("40%");
  await page.getByLabel("Department", { exact: true }).selectOption("ops");
  await expect(kpi(page, "TOTAL TASKS")).toHaveText("4");
  await expect(kpi(page, "OVERDUE")).toHaveText("0");
  await page.getByLabel("Priority", { exact: true }).selectOption("high");
  await expect(kpi(page, "TOTAL TASKS")).toHaveText("3");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(kpi(page, "TOTAL TASKS")).toHaveText("5");
  await page.getByLabel("Status", { exact: true }).selectOption("Overdue");
  await expect(kpi(page, "TOTAL TASKS")).toHaveText("1");
  await expect(kpi(page, "COMPLETED")).toHaveText("0");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.locator(".lenog-table-toggle").first().click();
  await expect(
    page.getByRole("cell", { name: "Completed", exact: true }).first(),
  ).toBeVisible();
  await page.locator(".lenog-table-toggle").first().click();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  );
  expect(overflow).toBe(false);
  await page.locator("main").evaluate((el) => (el.scrollTop = 0));
  await page.screenshot({
    path: `/tmp/lenog-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("shell supports sidebar controls and portal home preserves session", async ({
  page,
}, testInfo) => {
  const writes = await setup(page);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  if (testInfo.project.name === "task-desktop") {
    await expect(page.getByTestId("link-lenog-home")).toHaveAttribute(
      "href",
      /lenog-operating-system.*\/app/,
    );
    await expect(
      page.getByRole("button", { name: "User profile menu" }),
    ).toContainText("Alex Morgan");
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.locator("aside.lenog-sidebar")).toBeHidden();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.locator("aside.lenog-sidebar")).toBeVisible();
  } else {
    await expect(page.getByTestId("link-lenog-home-mobile")).toHaveAttribute(
      "href",
      /\/app/,
    );
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(
      page
        .getByRole("dialog")
        .getByText("Task Management System", { exact: true }),
    ).toBeVisible();
  }
  expect(writes).toEqual([]);
});

test("open actions reuse source records and respect module visibility", async ({
  page,
}) => {
  const writes = await setup(page);
  await page.goto("/open-actions", { waitUntil: "domcontentloaded" });
  await expect(kpi(page, "OPEN ACTIONS")).toHaveText("2");
  await expect(
    page.getByRole("link", { name: "Meeting follow up", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Parking lot follow up", exact: true }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Search actions" }).fill("Meeting");
  await expect(
    page.getByRole("link", { name: "Parking lot follow up", exact: true }),
  ).toBeHidden();
  expect(writes).toEqual([]);
});

test("restricted roles do not see action modules or records", async ({
  page,
}) => {
  await setup(page, true);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("tab", { name: "Open Actions", exact: true }),
  ).toHaveCount(0);
  await page.goto("/open-actions", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByText("Action items are unavailable for your role"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Meeting follow up", exact: true }),
  ).toHaveCount(0);
});

test("detail shows recorded history and retains editing form", async ({
  page,
}) => {
  const writes = await setup(page);
  await page.goto("/tasks/open-001", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "TASK DETAILS" }),
  ).toBeVisible();
  await expect(
    page.getByText("Review ready for discussion", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Task created", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save Task" })).toBeVisible();
  expect(writes).toEqual([]);
});

test("failed task requests do not show misleading zero KPIs", async ({
  page,
}) => {
  await setup(page, false, true);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("alert")).toContainText(
    "Dashboard data could not be loaded",
    { timeout: 15000 },
  );
  await expect(kpi(page, "TOTAL TASKS")).toHaveCount(0);
});

test("My Tasks keeps subtask actions and PDF invokes printing", async ({
  page,
}) => {
  const writes = await setup(page);
  await page.goto("/dashboard?tab=my-tasks", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "My Tasks", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create Sub-Task", exact: true }).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Create Sub-Task", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Overview", exact: true }).click();
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printRequested = "true";
    };
  });
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-print-requested",
    "true",
  );
  expect(writes).toEqual([]);
});

test("dark theme remains readable at laptop width", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(kpi(page, "TOTAL TASKS")).toHaveText("5");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await page.screenshot({
    path: `/tmp/lenog-dark-laptop-${test.info().project.name}.png`,
  });
});
