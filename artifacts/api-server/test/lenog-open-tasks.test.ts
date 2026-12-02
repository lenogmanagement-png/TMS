import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { pool } from "@workspace/db";
import { openTasks, OPEN_TASKS_LIMIT } from "../src/routes/lenog-open-tasks";

// Runs in an isolated schema (see run-lenog-open-tasks.mjs); auth is covered in lenog-integration.test.ts.

before(async () => {
  await pool.query(`INSERT INTO users(id, email, first_name, last_name, lenog_sub, approval_status) VALUES
    ('alice', 'alice@example.com', 'Alice', 'Tan', 'sub-alice', 'approved'),
    ('bob', 'Bob@Example.com', 'Bob', NULL, NULL, 'approved'),
    ('carol', 'carol@example.com', 'Carol', NULL, 'sub-carol', 'approved'),
    ('dave', 'dave@example.com', 'Dave', NULL, 'sub-dave', 'approved'),
    ('erin', 'erin@example.com', 'Erin', NULL, 'sub-erin', 'approved')`);
  await pool.query(`INSERT INTO departments(id, user_id, name, parent_id) VALUES ('ops', 'alice', 'Operations', NULL)`);
  await pool.query(`INSERT INTO user_permissions(user_id, role, is_disabled) VALUES
    ('alice', 'user', false), ('bob', 'user', false), ('carol', 'user', false), ('dave', 'user', true)`);
  await pool.query(`INSERT INTO tasks(id, user_id, department_id, title, description, remarks, pic_user_id, status, current_status,
      priority, due_date, parent_task_id) VALUES
    ('a-late',   'carol', 'ops', 'Overdue survey', 'secret description', 'secret remark', 'alice', 'todo', NULL, 'low', '2026-01-05T00:00:00Z', NULL),
    ('a-soon',   'carol', NULL,  'Upcoming report', NULL, NULL, 'alice', 'in_progress', 'in_progress', 'medium', '2026-06-01T00:00:00Z', NULL),
    ('a-soon-h', 'carol', NULL,  'Upcoming urgent', NULL, NULL, 'alice', 'todo', NULL, 'high', '2026-06-01T00:00:00Z', NULL),
    ('a-nodate', 'carol', NULL,  'Someday', NULL, NULL, 'alice', 'todo', NULL, 'medium', NULL, NULL),
    ('a-child',  'carol', NULL,  'Inherited subtask', NULL, NULL, NULL, 'todo', NULL, 'medium', '2026-03-01T00:00:00Z', 'a-late'),
    ('a-done',   'carol', NULL,  'Done task', NULL, NULL, 'alice', 'done', NULL, 'low', '2026-01-01T00:00:00Z', NULL),
    ('a-compl',  'carol', NULL,  'Marked completed', NULL, NULL, 'alice', 'todo', 'completed', 'low', '2026-01-01T00:00:00Z', NULL),
    ('a-park',   'carol', NULL,  'Parked', NULL, NULL, 'alice', 'parking_lot', NULL, 'low', '2026-01-01T00:00:00Z', NULL),
    ('a-created','alice', NULL,  'Alice created, Carol PIC', NULL, NULL, 'carol', 'todo', NULL, 'low', '2026-01-01T00:00:00Z', NULL),
    ('c-child',  'carol', NULL,  'Own PIC wins', NULL, NULL, 'carol', 'todo', NULL, 'low', '2026-01-01T00:00:00Z', 'a-late'),
    ('b-task',   'carol', NULL,  'Bob task', NULL, NULL, 'bob', 'todo', NULL, 'low', NULL, NULL),
    ('d-task',   'carol', NULL,  'Disabled person task', NULL, NULL, 'dave', 'todo', NULL, 'low', NULL, NULL)`);
  const many = Array.from({ length: OPEN_TASKS_LIMIT + 5 }, (_, i) =>
    `('e-${String(i).padStart(3, "0")}', 'carol', 'Erin ${i}', 'erin', 'todo')`).join(",");
  await pool.query(`INSERT INTO tasks(id, user_id, title, pic_user_id, status) VALUES ${many}`);
});
after(() => pool.end());

async function startApp(t: TestContext) {
  const app = express();
  app.get("/people/:lenogSub/open-tasks", openTasks);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return async (path: string) => {
    const res = await fetch(`http://127.0.0.1:${address.port}${path}`);
    return { status: res.status, body: (await res.json()) as any };
  };
}

test("PIC tasks and inherited subtasks only; done, completed, parking lot and created-only excluded; ordered", async (t) => {
  const get = await startApp(t);
  const { status, body } = await get("/people/sub-alice/open-tasks");
  assert.equal(status, 200);
  assert.equal(body.linked, true);
  assert.deepEqual(body.items.map((i: any) => i.id), ["a-late", "a-child", "a-soon-h", "a-soon", "a-nodate"]);
  assert.equal(body.total, 5);
});

test("explicit field allowlist: no description, remarks or people", async (t) => {
  const get = await startApp(t);
  const { body } = await get("/people/sub-alice/open-tasks");
  const late = body.items[0];
  assert.deepEqual(Object.keys(late).sort(), [
    "currentStatus", "department", "dueDate", "id", "parentTitle", "priority", "status", "title", "updatedAt",
  ]);
  assert.equal(late.department, "Operations");
  assert.equal(late.dueDate, "2026-01-05T00:00:00.000Z");
  assert.equal(body.items[1].parentTitle, "Overdue survey");
  assert.doesNotMatch(JSON.stringify(body), /secret|carol|Carol|@example/);
});

test("email fallback only for TMS users not yet linked to a Lenog account, case-insensitive", async (t) => {
  const get = await startApp(t);
  const bob = await get("/people/sub-bob-new/open-tasks?email=bob%40example.com");
  assert.equal(bob.body.linked, true);
  assert.deepEqual(bob.body.items.map((i: any) => i.id), ["b-task"]);
  // Carol's email is linked to sub-carol: another Lenog ID must not read her tasks.
  const stolen = await get("/people/sub-other/open-tasks?email=carol%40example.com");
  assert.deepEqual(stolen.body, { linked: false, total: 0, items: [] });
});

test("unknown and disabled people get linked:false with nothing else", async (t) => {
  const get = await startApp(t);
  assert.deepEqual((await get("/people/sub-nobody/open-tasks")).body, { linked: false, total: 0, items: [] });
  assert.deepEqual((await get("/people/sub-dave/open-tasks")).body, { linked: false, total: 0, items: [] });
});

test(`returns at most ${OPEN_TASKS_LIMIT} items with the true total`, async (t) => {
  const get = await startApp(t);
  const { body } = await get("/people/sub-erin/open-tasks");
  assert.equal(body.items.length, OPEN_TASKS_LIMIT);
  assert.equal(body.total, OPEN_TASKS_LIMIT + 5);
});

test("bad parameters answer 400", async (t) => {
  const get = await startApp(t);
  assert.equal((await get(`/people/${"x".repeat(129)}/open-tasks`)).status, 400);
  assert.equal((await get("/people/sub-alice/open-tasks?email=a&email=b")).status, 400);
});
