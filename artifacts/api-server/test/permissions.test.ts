import assert from "node:assert/strict";
import { after, beforeEach, test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { pool } from "@workspace/db";
import usersRouter from "../src/routes/users";
import roleAccessRouter from "../src/routes/roleAccess";
import tasksRouter from "../src/routes/tasks";

// Accounts: two Super Admins, an Admin, a second Admin, a User, an account
// with a row but no role, and a brand new account with no row at all.
beforeEach(async () => {
  await pool.query("DROP TRIGGER IF EXISTS fail_closure ON tasks; DELETE FROM deleted_tasks; DELETE FROM notifications; DELETE FROM task_remarks; DELETE FROM tasks; DELETE FROM departments; DELETE FROM sessions; DELETE FROM user_permissions; DELETE FROM role_access_config; DELETE FROM users");
  await pool.query(`INSERT INTO users(id, first_name) VALUES
    ('super', 'Super'), ('super2', 'Super Two'), ('admin', 'Admin'), ('admin2', 'Admin Two'),
    ('user', 'User'), ('norole', 'No Role'), ('newcomer', 'New')`);
  await pool.query(`INSERT INTO user_permissions(user_id, role) VALUES
    ('super', 'super_admin'), ('super2', 'super_admin'), ('admin', 'admin'), ('admin2', 'admin'),
    ('user', 'user'), ('norole', NULL)`);
});
after(() => pool.end());

async function as(t: TestContext, userId: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: userId, role: "super_admin", parentDeptId: null, subDeptId: null, email: null, firstName: null, lastName: null, profileImageUrl: null };
    req.isAuthenticated = (() => true) as typeof req.isAuthenticated;
    next();
  });
  app.use(usersRouter);
  app.use(roleAccessRouter);
  app.use(tasksRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return (path: string, method: string, body: unknown) =>
    fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function roleOf(userId: string) {
  const { rows } = await pool.query("SELECT role FROM user_permissions WHERE user_id = $1", [userId]);
  return rows[0]?.role ?? null;
}

const perm = (role: string | null, extra: Record<string, unknown> = {}) => ({
  canCreate: false, parentDeptId: null, subDeptId: null, role, isMasterDepartment: false, secondaryDeptId: null, ...extra,
});

test("a brand new account cannot make itself Super Admin", async (t) => {
  const call = await as(t, "newcomer");
  const res = await call("/users/newcomer/permissions", "PUT", perm("super_admin"));
  assert.equal(res.status, 403);
  assert.equal(await roleOf("newcomer"), null);
});

test("an account with no role is treated as a User", async (t) => {
  const call = await as(t, "norole");
  assert.equal((await call("/users/user/permissions", "PUT", perm("admin"))).status, 403);
  assert.equal((await call("/users/user/disable", "PUT", { isDisabled: true })).status, 403);
  assert.equal(await roleOf("user"), "user");
});

test("a User cannot promote themselves or anyone else", async (t) => {
  const call = await as(t, "user");
  assert.equal((await call("/users/user/permissions", "PUT", perm("super_admin"))).status, 403);
  assert.equal((await call("/users/norole/permissions", "PUT", perm("admin"))).status, 403);
  assert.equal(await roleOf("user"), "user");
});

test("an Admin can manage Users and Admins but cannot grant Super Admin", async (t) => {
  const call = await as(t, "admin");
  assert.equal((await call("/users/user/permissions", "PUT", perm("admin"))).status, 200);
  assert.equal(await roleOf("user"), "admin");
  assert.equal((await call("/users/norole/permissions", "PUT", perm("super_admin"))).status, 403);
  assert.equal((await call("/users/super/permissions", "PUT", perm("user"))).status, 403);
  assert.equal(await roleOf("super"), "super_admin");
});

test("nobody can change their own role or Master Department flag", async (t) => {
  const call = await as(t, "admin");
  assert.equal((await call("/users/admin/permissions", "PUT", perm("admin", { isMasterDepartment: true }))).status, 403);
  // Changing only their own department is still fine.
  assert.equal((await call("/users/admin/permissions", "PUT", perm("admin", { canCreate: true }))).status, 200);
  const superCall = await as(t, "super");
  assert.equal((await superCall("/users/super/permissions", "PUT", perm("user"))).status, 403);
});

test("a Super Admin can grant Super Admin", async (t) => {
  const call = await as(t, "super");
  assert.equal((await call("/users/admin/permissions", "PUT", perm("super_admin"))).status, 200);
  assert.equal(await roleOf("admin"), "super_admin");
});

test("fields left out keep their current value", async (t) => {
  await pool.query("UPDATE user_permissions SET can_create = true WHERE user_id = 'admin2'");
  const call = await as(t, "super");
  assert.equal((await call("/users/admin2/permissions", "PUT", { parentDeptId: null })).status, 200);
  const { rows } = await pool.query("SELECT role, can_create FROM user_permissions WHERE user_id = 'admin2'");
  assert.deepEqual(rows[0], { role: "admin", can_create: true });
});

test("unknown roles are rejected", async (t) => {
  const call = await as(t, "super");
  assert.equal((await call("/users/user/permissions", "PUT", perm("owner"))).status, 400);
});

test("disabling an account signs it out everywhere", async (t) => {
  await pool.query(`INSERT INTO sessions(sid, sess, expire) VALUES
    ('s-user', '{"user":{"id":"user"}}', now() + interval '1 day'),
    ('s-user-2', '{"user":{"id":"user"}}', now() + interval '1 day'),
    ('s-super-viewing-user', '{"user":{"id":"user"},"originalUser":{"id":"super"}}', now() + interval '1 day'),
    ('s-admin', '{"user":{"id":"admin"}}', now() + interval '1 day')`);
  const call = await as(t, "admin");
  assert.equal((await call("/users/user/disable", "PUT", { isDisabled: true })).status, 200);
  const { rows } = await pool.query("SELECT sid FROM sessions ORDER BY sid");
  assert.deepEqual(rows.map((r) => r.sid), ["s-admin", "s-super-viewing-user"]);
});

test("an Admin cannot disable a Super Admin; a User cannot disable anyone", async (t) => {
  const adminCall = await as(t, "admin");
  assert.equal((await adminCall("/users/super/disable", "PUT", { isDisabled: true })).status, 403);
  const userCall = await as(t, "user");
  assert.equal((await userCall("/users/norole/disable", "PUT", { isDisabled: true })).status, 403);
});

test("role access: Users cannot edit it, Admins only the User row", async (t) => {
  const userCall = await as(t, "user");
  assert.equal((await userCall("/role-access", "PATCH", { role: "user", section: "settings", enabled: true })).status, 403);
  const adminCall = await as(t, "admin");
  assert.equal((await adminCall("/role-access", "PATCH", { role: "admin", section: "settings", enabled: true })).status, 403);
  assert.equal((await adminCall("/role-access", "PATCH", { role: "user", section: "dct", enabled: false })).status, 200);
  const superCall = await as(t, "super");
  assert.equal((await superCall("/role-access", "PATCH", { role: "admin", section: "settings", enabled: true })).status, 200);
});

test("a disabled Super Admin has no admin powers", async (t) => {
  await pool.query("UPDATE user_permissions SET is_disabled = true WHERE user_id = 'super2'");
  const call = await as(t, "super2");
  assert.equal((await call("/users/user/permissions", "PUT", perm("admin"))).status, 403);
});

async function seedClosureTasks() {
  await pool.query(`INSERT INTO tasks(id, user_id, title, status, current_status, due_date) VALUES
    ('finished', 'admin', 'Finished', 'in_progress', 'completed', '2026-12-01'),
    ('ongoing', 'admin', 'Ongoing', 'in_progress', 'in_progress', '2026-12-05')`);
}

async function taskState() {
  const { rows } = await pool.query(
    "SELECT id, status, previous_status, current_status, closure_due_date IS NOT NULL AS has_baseline FROM tasks ORDER BY id",
  );
  return rows;
}

test("Master Closure: Users get 403 and nothing changes", async (t) => {
  await seedClosureTasks();
  const before = await taskState();
  const call = await as(t, "user");
  assert.equal((await call("/tasks/master-closure", "POST", {})).status, 403);
  assert.deepEqual(await taskState(), before);
});

test("Master Closure: an Admin archives completed tasks and rolls the rest", async (t) => {
  await seedClosureTasks();
  const call = await as(t, "admin");
  const res = await call("/tasks/master-closure", "POST", {});
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { archived: 1 });
  assert.deepEqual(await taskState(), [
    { id: "finished", status: "done", previous_status: null, current_status: "completed", has_baseline: false },
    { id: "ongoing", status: "in_progress", previous_status: "in_progress", current_status: null, has_baseline: true },
  ]);
});

test("Master Closure: a failure in the last step rolls back the earlier steps", async (t) => {
  await seedClosureTasks();
  const before = await taskState();
  await pool.query(`CREATE OR REPLACE FUNCTION fail_closure_fn() RETURNS trigger AS $$
    BEGIN
      IF NEW.closure_due_date IS DISTINCT FROM OLD.closure_due_date THEN
        RAISE EXCEPTION 'simulated failure';
      END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`);
  await pool.query("CREATE TRIGGER fail_closure BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION fail_closure_fn()");
  const call = await as(t, "admin");
  const res = await call("/tasks/master-closure", "POST", {});
  assert.equal(res.status, 500);
  assert.deepEqual(await taskState(), before);
});

test("expired sessions and abandoned sign in attempts are purged", async () => {
  const { purgeExpiredSessions } = await import("../src/lib/auth");
  await pool.query(`INSERT INTO sessions(sid, sess, expire) VALUES
    ('live', '{"user":{"id":"user"}}', now() + interval '1 day'),
    ('old', '{"user":{"id":"user"}}', now() - interval '1 day'),
    ('oidc:abandoned', '{}', now() - interval '1 hour')`);
  assert.equal(await purgeExpiredSessions(), 2);
  const { rows } = await pool.query("SELECT sid FROM sessions");
  assert.deepEqual(rows.map((r) => r.sid), ["live"]);
});

async function seedTaskTree() {
  await pool.query("INSERT INTO departments(id, user_id, name) VALUES ('ops', 'admin', 'Operations')");
  await pool.query(`INSERT INTO tasks(id, user_id, title, department_id, pic_user_id, parent_task_id, status, due_date) VALUES
    ('root', 'admin', 'Quarterly report', 'ops', 'user', NULL, 'todo', '2026-12-20T00:00:00Z'),
    ('child', 'admin', 'Collect figures', 'ops', 'user', 'root', 'in_progress', NULL),
    ('grandchild', 'admin', 'Ask finance', NULL, 'norole', 'child', 'todo', NULL),
    ('other', 'admin', 'Unrelated', NULL, NULL, NULL, 'todo', NULL)`);
  await pool.query(`INSERT INTO task_remarks(id, task_id, user_id, text) VALUES
    ('r1', 'root', 'user', 'Started'), ('r2', 'grandchild', 'admin', 'Waiting')`);
  await pool.query(`INSERT INTO notifications(id, user_id, task_id, message) VALUES ('n1', 'user', 'child', 'Assigned to you')`);
}

async function snapshotOfTables() {
  const tasks = await pool.query("SELECT * FROM tasks ORDER BY id");
  const remarks = await pool.query("SELECT * FROM task_remarks ORDER BY id");
  const notifications = await pool.query("SELECT * FROM notifications ORDER BY id");
  return { tasks: tasks.rows, remarks: remarks.rows, notifications: notifications.rows };
}

test("deleting a task keeps a restorable snapshot, and restore brings everything back exactly", async (t) => {
  await seedTaskTree();
  const before = await snapshotOfTables();

  const userCall = await as(t, "user");
  assert.equal((await userCall("/tasks/root", "DELETE", {})).status, 200);
  const after = await snapshotOfTables();
  assert.deepEqual(after.tasks.map((r) => r.id), ["other"]);
  assert.equal(after.remarks.length, 0);
  assert.equal(after.notifications.length, 0);

  // Users cannot see or restore deleted tasks.
  assert.equal((await userCall("/deleted-tasks", "GET", undefined)).status, 403);

  const adminCall = await as(t, "admin");
  const list = await (await adminCall("/deleted-tasks", "GET", undefined)).json();
  assert.equal(list.deletedTasks.length, 1);
  assert.equal(list.deletedTasks[0].title, "Quarterly report");
  assert.equal(list.deletedTasks[0].subtaskCount, 2);
  assert.equal(list.deletedTasks[0].deletedByName, "User");

  const restore = await adminCall(`/deleted-tasks/${list.deletedTasks[0].id}/restore`, "POST", {});
  assert.equal(restore.status, 200);
  assert.deepEqual(await snapshotOfTables(), before);

  // Restored entries leave the list and cannot be restored twice.
  const again = await (await adminCall("/deleted-tasks", "GET", undefined)).json();
  assert.equal(again.deletedTasks.length, 0);
  assert.equal((await adminCall(`/deleted-tasks/${list.deletedTasks[0].id}/restore`, "POST", {})).status, 404);
});

test("restore clears references that no longer exist", async (t) => {
  await seedTaskTree();
  const userCall = await as(t, "user");
  assert.equal((await userCall("/tasks/child", "DELETE", {})).status, 200);
  // Meanwhile the parent task and the department are deleted too.
  await pool.query("DELETE FROM tasks WHERE id = 'root'");
  await pool.query("DELETE FROM departments WHERE id = 'ops'");

  const adminCall = await as(t, "admin");
  const [entry] = (await (await adminCall("/deleted-tasks", "GET", undefined)).json()).deletedTasks;
  assert.equal((await adminCall(`/deleted-tasks/${entry.id}/restore`, "POST", {})).status, 200);
  const { rows } = await pool.query("SELECT id, parent_task_id, department_id FROM tasks WHERE id IN ('child','grandchild') ORDER BY id");
  assert.deepEqual(rows, [
    { id: "child", parent_task_id: null, department_id: null },
    { id: "grandchild", parent_task_id: "child", department_id: null },
  ]);
});

test("deleting a missing task is still a 404 and keeps no snapshot", async (t) => {
  const call = await as(t, "user");
  assert.equal((await call("/tasks/nope", "DELETE", {})).status, 404);
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM deleted_tasks");
  assert.equal(rows[0].n, 0);
});

test("snapshots older than 30 days are purged and cannot be restored", async (t) => {
  await seedTaskTree();
  const call = await as(t, "user");
  await call("/tasks/other", "DELETE", {});
  await pool.query("UPDATE deleted_tasks SET deleted_at = now() - interval '31 days'");
  const { purgeOldDeletedTasks } = await import("../src/lib/task-recycle");
  const { rows: [entry] } = await pool.query("SELECT id FROM deleted_tasks");
  const adminCall = await as(t, "admin");
  assert.equal((await adminCall(`/deleted-tasks/${entry.id}/restore`, "POST", {})).status, 404);
  assert.equal(await purgeOldDeletedTasks(), 1);
});
