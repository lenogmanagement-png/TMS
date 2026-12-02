import assert from "node:assert/strict";
import { after, beforeEach, test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { pool } from "@workspace/db";
import usersRouter from "../src/routes/users";
import roleAccessRouter from "../src/routes/roleAccess";

// Accounts: two Super Admins, an Admin, a second Admin, a User, an account
// with a row but no role, and a brand new account with no row at all.
beforeEach(async () => {
  await pool.query("DELETE FROM sessions; DELETE FROM user_permissions; DELETE FROM role_access_config; DELETE FROM users");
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
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return (path: string, method: string, body: unknown) =>
    fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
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
