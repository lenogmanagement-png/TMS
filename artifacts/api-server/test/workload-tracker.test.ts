import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { pool } from "@workspace/db";
import workloadRouter from "../src/routes/workload-tracker";
import tasksRouter from "../src/routes/tasks";

before(async () => {
  await pool.query(`INSERT INTO users(id, first_name, last_name, approval_status) VALUES
    ('manager', 'Morgan', 'Manager', 'approved'), ('staff', 'Alexandra', 'Morgan', 'approved'),
    ('other-staff', 'Samuel', 'Taylor', 'approved'), ('super', 'Super', 'Admin', 'approved'),
    ('disabled', 'Disabled', 'Staff', 'approved'), ('pending', 'Pending', 'Staff', 'pending')`);
  await pool.query(`INSERT INTO departments(id, user_id, name, parent_id) VALUES
    ('operations', 'manager', 'Operations', NULL), ('finance', 'manager', 'Finance', NULL),
    ('support', 'manager', 'Support', 'operations')`);
  await pool.query(`INSERT INTO user_permissions(user_id, parent_dept_id, sub_dept_id, role, is_disabled) VALUES
    ('manager', 'operations', NULL, 'admin', false), ('staff', 'operations', 'support', 'user', false),
    ('other-staff', 'finance', NULL, 'user', false), ('super', NULL, NULL, 'super_admin', false),
    ('disabled', 'operations', NULL, 'admin', true)`);
  await pool.query(`INSERT INTO tasks(id, user_id, department_id, title, pic_user_id, status, due_date) VALUES
    ('active-task', 'manager', 'support', 'Prepare report', 'staff', 'todo', '2026-10-15T12:00:00Z'),
    ('archived-task', 'manager', 'support', 'Archived report', 'staff', 'done', '2026-10-15T12:00:00Z'),
    ('parking-task', 'manager', 'support', 'Parking lot job', 'staff', 'parking_lot', NULL)`);
  await pool.query("UPDATE tasks SET estimated_hours = 7.5, created_at = '2026-10-10T12:00:00Z' WHERE id = 'active-task'");
});
after(() => pool.end());

async function startApp(
  t: TestContext,
  userId?: string,
  sessionRole = "admin",
  resource = "/workload-tracker",
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (userId)
      req.user = {
        id: userId,
        role: sessionRole,
        parentDeptId: null,
        subDeptId: null,
        email: null,
        firstName: null,
        lastName: null,
        profileImageUrl: null,
      };
    req.isAuthenticated = (() => !!req.user) as typeof req.isAuthenticated;
    next();
  });
  app.use(workloadRouter);
  app.use(tasksRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return (path = "", method = "GET", body?: unknown) =>
    fetch(`http://127.0.0.1:${address.port}${resource}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
}

const routine = {
  departmentId: "support",
  staffUserId: "staff",
  title: " Daily reporting ",
  hoursPerDay: 1.25,
  weekdays: [1, 2, 3, 4, 5],
};

test("authentication is required for reads and routine writes", async (t) => {
  const request = await startApp(t);
  for (const [path, method] of [
    ["", "GET"],
    ["/routine-work", "POST"],
    ["/routine-work/missing", "PUT"],
    ["/routine-work/missing", "DELETE"],
  ]) {
    assert.equal(
      (
        await request(
          path,
          method,
          method === "POST" || method === "PUT" ? routine : undefined,
        )
      ).status,
      401,
    );
  }
});

test("directory uses current database departments and excludes archived and parking lot tasks", async (t) => {
  const request = await startApp(t, "staff", "super_admin");
  const response = await request();
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.currentDepartmentId, "support");
  assert.deepEqual(data.manageableDepartmentIds, []);
  assert.deepEqual(
    data.tasks.map((task: { id: string }) => task.id),
    ["active-task"],
  );
  assert.equal(data.tasks[0].estimatedHours, 7.5);
  assert.equal(data.tasks[0].createdAt, "2026-10-10T12:00:00.000Z");
  assert.ok(
    data.staff.some(
      (staff: { firstName: string; lastName: string }) =>
        staff.firstName === "Alexandra" && staff.lastName === "Morgan",
    ),
  );
  assert.ok(
    !data.staff.some((staff: { id: string }) => staff.id === "pending"),
  );
});

test("task estimates persist through creation, updates, and clearing without changing registration", async (t) => {
  const request = await startApp(t, "staff", "user", "/tasks");
  const created = await request("", "POST", {
    title: "Estimated task", departmentId: "support", picUserId: "staff",
    dueDate: "2026-10-20T00:00:00Z", estimatedHours: 12.75,
  });
  assert.equal(created.status, 201);
  const task = await created.json();
  assert.equal(task.estimatedHours, 12.75);

  const updated = await request(`/${task.id}`, "PATCH", { estimatedHours: 18.5 });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).estimatedHours, 18.5);
  const retained = await request(`/${task.id}`, "PATCH", { title: "Updated title" });
  assert.equal(retained.status, 200);
  const retainedTask = await retained.json();
  assert.equal(retainedTask.estimatedHours, 18.5);
  assert.equal(retainedTask.createdAt, task.createdAt);

  const workload = await startApp(t, "staff");
  const data = await (await workload()).json();
  assert.equal(data.tasks.find((item: { id: string }) => item.id === task.id).estimatedHours, 18.5);

  const cleared = await request(`/${task.id}`, "PATCH", { estimatedHours: null });
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).estimatedHours, null);
  const [stored] = (await pool.query("SELECT estimated_hours FROM tasks WHERE id = $1", [task.id])).rows;
  assert.equal(stored.estimated_hours, null);
});

test("task estimates reject nonpositive, overly precise, and oversized values", async (t) => {
  const request = await startApp(t, "staff", "user", "/tasks");
  for (const estimatedHours of [0, -1, 1.234, 1000000, "2"]) {
    assert.equal((await request("", "POST", { title: "Invalid estimate", estimatedHours })).status, 400);
    assert.equal((await request("/active-task", "PATCH", { estimatedHours })).status, 400);
  }
  const response = await request("", "POST", { title: "Unestimated task" });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).estimatedHours, null);
});

test("department management can save decimal hours, edit them, and delete a routine", async (t) => {
  const request = await startApp(t, "manager");
  const response = await request("/routine-work", "POST", routine);
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(saved.hoursPerDay, 1.25);
  assert.equal(saved.title, "Daily reporting");
  assert.equal(saved.createdByUserId, "manager");
  const updated = await request(`/routine-work/${saved.id}`, "PUT", {
    ...routine,
    hoursPerDay: 2.5,
    weekdays: [2, 4],
  });
  assert.equal(updated.status, 200);
  assert.deepEqual((await updated.json()).weekdays, [2, 4]);
  const data = await (await request()).json();
  assert.equal(
    data.routines.find((entry: { id: string }) => entry.id === saved.id)
      .hoursPerDay,
    2.5,
  );
  assert.equal(
    (await request(`/routine-work/${saved.id}`, "DELETE")).status,
    204,
  );
  assert.equal(
    (await request(`/routine-work/${saved.id}`, "DELETE")).status,
    404,
  );
});

test("ordinary, disabled, and unrelated-department accounts cannot write routine hours", async (t) => {
  for (const userId of ["staff", "disabled", "other-staff"]) {
    const request = await startApp(t, userId, "super_admin");
    assert.equal((await request("/routine-work", "POST", routine)).status, 403);
  }
  const request = await startApp(t, "manager");
  assert.equal(
    (
      await request("/routine-work", "POST", {
        ...routine,
        departmentId: "finance",
        staffUserId: "other-staff",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/routine-work", "POST", {
        ...routine,
        staffUserId: "other-staff",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("/routine-work", "POST", {
        ...routine,
        staffUserId: "disabled",
      })
    ).status,
    400,
  );
});

test("invalid hours, names, and recurring weekdays are rejected", async (t) => {
  const request = await startApp(t, "manager");
  for (const invalid of [
    { hoursPerDay: 0 },
    { hoursPerDay: -1 },
    { hoursPerDay: 25 },
    { hoursPerDay: 1.234 },
    { hoursPerDay: "2" },
    { weekdays: [] },
    { weekdays: [7] },
    { weekdays: [1, 1] },
    { weekdays: [1.5] },
    { title: " " },
    { title: "x".repeat(501) },
    { staffUserId: "" },
  ]) {
    assert.equal(
      (await request("/routine-work", "POST", { ...routine, ...invalid }))
        .status,
      400,
      JSON.stringify(invalid),
    );
  }
});

test("updates and deletion enforce the saved department as well as the requested department", async (t) => {
  const superRequest = await startApp(t, "super");
  const savedResponse = await superRequest("/routine-work", "POST", {
    ...routine,
    departmentId: "finance",
    staffUserId: "other-staff",
  });
  assert.equal(savedResponse.status, 201);
  const saved = await savedResponse.json();
  const managerRequest = await startApp(t, "manager");
  assert.equal(
    (await managerRequest(`/routine-work/${saved.id}`, "PUT", routine)).status,
    403,
  );
  assert.equal(
    (await managerRequest(`/routine-work/${saved.id}`, "DELETE")).status,
    403,
  );
  assert.equal(
    (await superRequest(`/routine-work/${saved.id}`, "DELETE")).status,
    204,
  );
});
