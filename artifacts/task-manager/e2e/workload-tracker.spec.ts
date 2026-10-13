import { test, expect, type Page } from "@playwright/test";
import { taskDailyHours, type WorkloadData, type WorkloadTask } from "../src/lib/workload-tracker";

async function mockWorkload(page: Page, management = true) {
  const user = {
    id: "alex",
    firstName: "Alexandra",
    lastName: "Morgan",
    role: management ? "admin" : "user",
    parentDeptId: "operations",
    subDeptId: null,
  };
  const data: WorkloadData = {
    currentDepartmentId: "operations",
    manageableDepartmentIds: management ? ["operations", "support"] : [],
    departments: [
      { id: "operations", name: "Operations", parentId: null },
      { id: "support", name: "Customer Support", parentId: "operations" },
      { id: "finance", name: "Finance", parentId: null },
    ],
    staff: [
      {
        id: "alex",
        firstName: "Alexandra",
        lastName: "Morgan",
        parentDeptId: "operations",
        subDeptId: null,
        secondaryDeptId: null,
      },
      {
        id: "jamie",
        firstName: "Jamie",
        lastName: "Richardson",
        parentDeptId: "operations",
        subDeptId: "support",
        secondaryDeptId: null,
      },
      {
        id: "sam",
        firstName: "Samuel",
        lastName: "Taylor",
        parentDeptId: "finance",
        subDeptId: null,
        secondaryDeptId: null,
      },
    ],
    tasks: [
      {
        id: "task-1",
        createdAt: "2026-10-10T23:50:00Z",
        estimatedHours: 7.5,
        title: "Submit operations report",
        description: null,
        departmentId: "operations",
        picUserId: "alex",
        dueDate: "2026-10-15T12:00:00Z",
        status: "todo",
        currentStatus: null,
        parentTaskId: null,
      },
      {
        id: "task-2",
        createdAt: "2026-10-10T12:00:00Z",
        estimatedHours: 4.5,
        title: "Prepare report figures",
        description: null,
        departmentId: null,
        picUserId: null,
        dueDate: "2026-10-15T12:00:00Z",
        status: "in_progress",
        currentStatus: null,
        parentTaskId: "task-1",
      },
      {
        id: "task-3",
        createdAt: "2026-10-10T12:00:00Z",
        estimatedHours: 100,
        title: "Completed report",
        description: null,
        departmentId: "operations",
        picUserId: "alex",
        dueDate: "2026-10-16T12:00:00Z",
        status: "todo",
        currentStatus: "completed",
        parentTaskId: null,
      },
      {
        id: "task-4",
        createdAt: "2026-10-10T12:00:00Z",
        estimatedHours: 6,
        title: "Customer follow-up",
        description: null,
        departmentId: "support",
        picUserId: "jamie",
        dueDate: "2026-10-15T12:00:00Z",
        status: "todo",
        currentStatus: null,
        parentTaskId: null,
      },
      {
        id: "task-5",
        createdAt: "2026-10-10T12:00:00Z",
        estimatedHours: 18,
        title: "Finance review",
        description: null,
        departmentId: "finance",
        picUserId: "sam",
        dueDate: "2026-10-15T12:00:00Z",
        status: "todo",
        currentStatus: null,
        parentTaskId: null,
      },
      {
        id: "task-6",
        createdAt: "2026-10-10T12:00:00Z",
        estimatedHours: null,
        title: "Unassigned job",
        description: null,
        departmentId: "operations",
        picUserId: null,
        dueDate: null,
        status: "todo",
        currentStatus: null,
        parentTaskId: null,
      },
    ],
    routines: [
      {
        id: "routine-1",
        departmentId: "operations",
        staffUserId: "alex",
        title: "Daily administration",
        hoursPerDay: 2.5,
        weekdays: [1, 2, 3, 4, 5],
      },
      {
        id: "routine-2",
        departmentId: "support",
        staffUserId: "jamie",
        title: "Support desk",
        hoursPerDay: 3,
        weekdays: [1, 2, 3, 4, 5],
      },
    ],
  };
  const writes: { method: string; body: unknown }[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path.startsWith("/api/tasks/")) {
      const task = data.tasks.find((item) => item.id === path.split("/").at(-1));
      if (!task) return route.fulfill({ status: 404, json: { error: "Not found" } });
      if (method === "PATCH") {
        const body = route.request().postDataJSON();
        writes.push({ method, body });
        Object.assign(task, body);
      }
      return route.fulfill({ json: { ...task, priority: "medium", updatedAt: task.createdAt, userId: "alex" } });
    }
    if (path.startsWith("/api/workload-tracker/routine-work")) {
      if (method === "DELETE") {
        data.routines = data.routines.filter(
          (routine) => routine.id !== path.split("/").at(-1),
        );
        writes.push({ method, body: null });
        return route.fulfill({ status: 204 });
      }
      const body = route.request().postDataJSON();
      writes.push({ method, body });
      const id = method === "PUT" ? path.split("/").at(-1)! : "created-routine";
      const routine = { ...body, id };
      data.routines = [
        ...data.routines.filter((existing) => existing.id !== id),
        routine,
      ];
      return route.fulfill({
        status: method === "POST" ? 201 : 200,
        json: routine,
      });
    }
    const responses: Record<string, unknown> = {
      "/api/auth/user": { user },
      "/api/role-access": {
        admin: { master_list: true },
        user: { master_list: true },
      },
      "/api/workload-tracker": data,
      "/api/tasks": { tasks: data.tasks },
      "/api/departments": { departments: data.departments },
      "/api/users": { users: data.staff },
      "/api/users/permissions": { permissions: {} },
      "/api/notifications": { notifications: [] },
      "/api/users/impersonation-status": {
        isImpersonating: false,
        originalUser: null,
      },
      "/api/access-requests/mine": { request: null },
      "/api/app-version": { version: "test" },
    };
    return route.fulfill({ json: responses[path] ?? {} });
  });
  return { data, writes };
}

test("task hours use inclusive calendar dates and preserve fractional hours", () => {
  const task: WorkloadTask = {
    id: "estimate", title: "Estimated work", description: null,
    departmentId: "operations", picUserId: "alex", parentTaskId: null,
    status: "todo", currentStatus: null, estimatedHours: 12.75,
    createdAt: "2026-10-13T23:59:00Z", dueDate: "2026-10-15T00:00:00Z",
  };
  for (const day of ["2026-10-13", "2026-10-14", "2026-10-15"]) {
    expect(taskDailyHours(task, day)).toBe(4.25);
  }
  expect(taskDailyHours(task, "2026-10-12")).toBe(0);
  expect(taskDailyHours(task, "2026-10-16")).toBe(0);
  expect(taskDailyHours({ ...task, dueDate: task.createdAt }, "2026-10-13")).toBe(12.75);
  expect(taskDailyHours({ ...task, estimatedHours: 0.01 }, "2026-10-13")! * 3).toBeCloseTo(0.01, 10);
  expect(taskDailyHours({ ...task, dueDate: "2026-10-18T00:00:00Z" }, "2026-10-17")).toBe(2.125);

  expect(taskDailyHours({ ...task, createdAt: "2026-03-07T23:00:00Z", dueDate: "2026-03-09T00:00:00Z", estimatedHours: 9 }, "2026-03-08")).toBe(3);
  expect(taskDailyHours({ ...task, createdAt: "2024-02-28T23:00:00Z", dueDate: "2024-03-01T00:00:00Z", estimatedHours: 24 }, "2024-02-29")).toBe(8);
  for (const change of [{ estimatedHours: null }, { estimatedHours: 0 }, { estimatedHours: Number.NaN }, { dueDate: null }, { dueDate: "invalid" }, { createdAt: "invalid" }, { dueDate: "2026-10-12T00:00:00Z" }]) {
    expect(taskDailyHours({ ...task, ...change }, "2026-10-13")).toBeNull();
  }
  for (const change of [{ status: "done" }, { status: "parking_lot" }, { currentStatus: "completed" }]) {
    expect(taskDailyHours({ ...task, ...change }, "2026-10-13")).toBe(0);
  }
});

test("task estimate edits and clearing update daily workload in both frontends", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { writes } = await mockWorkload(page);
  await page.goto("/tasks/task-1");
  const estimate = page.getByTestId("input-estimated-hours");
  await expect(estimate).toHaveValue("7.5");
  await estimate.fill("18");
  await page.getByRole("button", { name: "Save Task", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  expect(writes[0]).toMatchObject({ method: "PATCH", body: { estimatedHours: 18 } });
  await page.goto("/workload-tracker");
  await page.getByLabel("Workload day").fill("2026-10-13");
  await expect(page.getByRole("img", { name: "Alexandra Morgan: 6.25 hours per day, 2.5 routine hours and 3.75 task hours", exact: true })).toBeVisible();

  await page.goto("/tasks/task-1");
  await page.getByTestId("input-estimated-hours").fill("");
  await page.getByRole("button", { name: "Save Task", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  expect(writes[1]).toMatchObject({ method: "PATCH", body: { estimatedHours: null } });
  await page.goto("/workload-tracker");
  await page.getByLabel("Workload day").fill("2026-10-13");
  await expect(page.getByRole("img", { name: "Alexandra Morgan: 3.25 hours per day, 2.5 routine hours and 0.75 task hours", exact: true })).toBeVisible();
  await expect(page.getByText(/2 open tasks need total estimated hours/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("dashboard defaults to the current department and combines daily hours with full names", async ({
  page,
}) => {
  await mockWorkload(page);
  await page.goto("/workload-tracker");
  await expect(
    page.getByRole("heading", { name: "Workload Dashboard", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Department", { exact: true })).toContainText(
    "Operations",
  );
  await page.getByLabel("Workload day").fill("2026-10-13");
  await expect(
    page.getByRole("img", {
      name: "Alexandra Morgan: 4.5 hours per day, 2.5 routine hours and 2 task hours",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", {
      name: "Jamie Richardson: 4 hours per day, 3 routine hours and 1 task hours",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByTestId("workload-staff-sam")).toHaveCount(0);
  await expect(
    page.getByText(/1 open task has no active staff assignment/),
  ).toBeVisible();
  await expect(page.getByText(/1 open task needs total estimated hours/)).toBeVisible();
  await page.getByLabel("Workload day").fill("2026-10-09");
  await expect(page.getByRole("img", { name: "Alexandra Morgan: 2.5 hours per day, 2.5 routine hours and 0 task hours", exact: true })).toBeVisible();
  await page.getByLabel("Workload day").fill("2026-10-10");
  await expect(page.getByRole("img", { name: "Alexandra Morgan: 2 hours per day, 0 routine hours and 2 task hours", exact: true })).toBeVisible();
  await page.getByLabel("Workload day").fill("2026-10-15");
  await expect(page.getByRole("img", { name: "Alexandra Morgan: 4.5 hours per day, 2.5 routine hours and 2 task hours", exact: true })).toBeVisible();
  await page.getByLabel("Workload day").fill("2026-10-18");
  await expect(
    page.getByRole("img", {
      name: "Alexandra Morgan: 0 hours per day, 0 routine hours and 0 task hours",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel("Department", { exact: true }).click();
  await page.getByRole("option", { name: "Finance", exact: true }).click();
  await expect(page.getByTestId("workload-staff-sam")).toContainText(
    "Samuel Taylor",
  );
  await expect(page.getByTestId("workload-staff-alex")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Department", { exact: true })).toContainText(
    "Finance",
  );
});

test("management can create, edit, and delete routines and see the dashboard update", async ({
  page,
}) => {
  const { writes } = await mockWorkload(page);
  await page.goto("/workload-tracker/routine-work");
  await page
    .getByRole("button", { name: "Add routine work", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Staff full name").click();
  await page
    .getByRole("option", { name: "Alexandra Morgan", exact: true })
    .click();
  await dialog.getByLabel("Routine work name").fill("Morning quality review");
  await dialog.getByLabel("Hours per day").fill("1.25");
  await dialog
    .getByRole("button", { name: "Save routine work", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("cell", { name: "Morning quality review", exact: true }),
  ).toBeVisible();
  expect(writes[0]).toEqual({
    method: "POST",
    body: {
      departmentId: "operations",
      staffUserId: "alex",
      title: "Morning quality review",
      hoursPerDay: 1.25,
      weekdays: [1, 2, 3, 4, 5],
    },
  });
  await page
    .getByRole("navigation", { name: "Workload Tracker submodules" })
    .getByRole("link", { name: "Workload Dashboard" })
    .click();
  await page.getByLabel("Workload day").fill("2026-10-13");
  await expect(
    page.getByRole("img", {
      name: "Alexandra Morgan: 5.75 hours per day, 3.75 routine hours and 2 task hours",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Workload Tracker submodules" })
    .getByRole("link", { name: "Routine work update" })
    .click();
  await page
    .getByRole("button", { name: "Edit Morning quality review", exact: true })
    .click();
  await page.getByRole("dialog").getByLabel("Hours per day").fill("2");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save routine work", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes[1].method).toBe("PUT");
  await page
    .getByRole("button", { name: "Delete Morning quality review", exact: true })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Morning quality review", exact: true }),
  ).toHaveCount(0);
  expect(writes[2].method).toBe("DELETE");
});

test("ordinary staff can view routines without management controls", async ({
  page,
}) => {
  await mockWorkload(page, false);
  await page.goto("/workload-tracker/routine-work");
  await expect(
    page.getByRole("cell", { name: "Daily administration", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add routine work", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Delete / })).toHaveCount(0);
});

test("calendar shows department master list dates, inherited subtask assignments, and full names", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-10-13T12:00:00Z"));
  await mockWorkload(page);
  await page.goto("/workload-tracker/activity-calendar");
  await expect(
    page.getByRole("heading", { name: "October 2026", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Thursday, 15 October 2026, 3 tasks due",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("link", {
      name: /Submit operations report Alexandra Morgan Operations Open/,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", {
      name: /Prepare report figures Alexandra Morgan Operations Open/,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", {
      name: /Customer follow-up Jamie Richardson Customer Support Open/,
    }),
  ).toBeVisible();
  await expect(page.getByText("Finance review", { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel("Department", { exact: true }).click();
  await page.getByRole("option", { name: "Finance", exact: true }).click();
  await expect(
    page.getByRole("link", {
      name: /Finance review Samuel Taylor Finance Open/,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next month", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "November 2026", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "October 2026", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("navigation nests all three submodules under Task Management", async ({
  page,
  isMobile,
}) => {
  await mockWorkload(page);
  await page.goto("/workload-tracker");
  if (isMobile)
    await page
      .getByRole("button", { name: "Open navigation menu", exact: true })
      .click();
  const group = page.getByRole("group", {
    name: "Task Management",
    exact: true,
  });
  await expect(group.getByTestId("nav-workload-tracker")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  for (const name of [
    "Workload Dashboard",
    "Routine work update",
    "Activity Calendar",
  ]) {
    await expect(group.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await group
    .getByRole("link", { name: "Activity Calendar", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Activity Calendar", exact: true }),
  ).toBeVisible();
});

test("loading failures show a retry action", async ({ page }) => {
  await mockWorkload(page);
  await page.route("**/api/workload-tracker", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Workload service unavailable" },
    }),
  );
  await page.goto("/workload-tracker");
  await expect(page.getByRole("alert")).toContainText(
    "Workload service unavailable",
    { timeout: 15000 },
  );
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toBeVisible();
});
