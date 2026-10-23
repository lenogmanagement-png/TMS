import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { pool } from "@workspace/db";
import { dataHandlers } from "../src/routes/lenog-integration-data";
import { decryptPersonal, runOdosSync, syncOdos } from "../src/lib/odos-sync";

process.env.SSO_CLIENT_SECRET = "relay-test-secret-1";

before(async () => {
  await pool.query(`INSERT INTO users(id, email, first_name, last_name, lenog_sub, approval_status) VALUES
    ('alice', 'alice@example.com', 'Alice', 'Tan', 'sub-alice', 'approved'),
    ('bob', 'bob@example.com', 'Bob', NULL, NULL, 'approved'),
    ('carol', NULL, 'Carol', 'Lim', NULL, 'approved'),
    ('dave', 'dave@example.com', 'Dave', NULL, NULL, 'approved')`);
  await pool.query(`INSERT INTO departments(id, user_id, name, parent_id) VALUES
    ('ops', 'alice', 'Operations', NULL), ('ops-site', 'alice', 'Site', 'ops'), ('fin', 'alice', 'Finance', NULL)`);
  await pool.query(`INSERT INTO user_permissions(user_id, parent_dept_id, sub_dept_id, role, is_disabled) VALUES
    ('alice', 'ops', 'ops-site', 'user', false), ('bob', 'fin', NULL, 'user', false),
    ('carol', 'fin', NULL, 'user', false), ('dave', 'ops', NULL, 'user', true)`);
  await pool.query(`INSERT INTO tasks(id, user_id, department_id, title, description, pic_user_id, status, priority,
      estimated_hours, created_at, due_date, parent_task_id, remarks, odos_contract_id, updated_at) VALUES
    ('t-parent', 'carol', 'ops-site', 'Site survey', 'Internal note', 'alice', 'todo', 'high', 10,
      '2026-10-01T09:00:00Z', '2026-10-05T12:00:00Z', NULL, 'Latest remark', 'C-1', '2026-10-10T00:00:00.000001Z'),
    ('t-child', 'carol', NULL, 'Survey part', NULL, NULL, 'in_progress', 'medium', 3,
      '2026-10-02T09:00:00Z', '2026-10-04T12:00:00Z', 't-parent', NULL, NULL, '2026-10-10T00:00:00.000001Z'),
    ('t-missing', 'carol', 'fin', 'No estimate', NULL, 'bob', 'todo', 'low', NULL,
      '2026-10-01T09:00:00Z', NULL, NULL, NULL, NULL, '2026-10-10T00:00:00.000002Z'),
    ('t-done', 'carol', 'ops', 'Finished', NULL, 'alice', 'done', 'low', 8,
      '2026-10-01T09:00:00Z', '2026-10-02T12:00:00Z', NULL, NULL, NULL, '2026-10-11T00:00:00Z'),
    ('t-dave', 'carol', 'ops', 'Disabled owner', NULL, 'dave', 'todo', 'low', 4,
      '2026-10-01T09:00:00Z', '2026-10-02T12:00:00Z', NULL, NULL, NULL, '2026-10-12T00:00:00Z')`);
  await pool.query(`INSERT INTO task_remarks(id, task_id, user_id, text, created_at) VALUES
    ('r1', 't-parent', 'bob', 'First remark', '2026-10-03T00:00:00Z'),
    ('r2', 't-parent', 'alice', 'Latest remark', '2026-10-04T00:00:00Z')`);
  await pool.query(`INSERT INTO attendance_records(id, session_id, recorded_at, user_id, name, department, sub_department, email, status, source) VALUES
    ('a1', 's1', '2026-10-06T01:00:00Z', 'alice', 'Alice Tan', 'Operations', 'Site', NULL, 'present', 'meeting_tracker'),
    ('a2', 's1', '2026-10-06T01:00:00Z', NULL, 'Guest Person', NULL, NULL, 'guest@example.com', 'late', 'meeting_tracker')`);
  await pool.query(`INSERT INTO routine_work(id, department_id, staff_user_id, title, hours_per_day, weekdays, created_by_user_id, updated_at) VALUES
    ('rw1', 'ops-site', 'alice', 'Daily log', 1.5, ARRAY[1,2,3,4,5], 'carol', '2026-10-09T00:00:00Z')`);
});
after(() => pool.end());

async function startApp(t: TestContext) {
  const app = express();
  for (const [resource, handler] of Object.entries(dataHandlers)) app.get(`/${resource}`, handler);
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
    return { status: res.status, body: await res.json() };
  };
}

async function pageAll(get: (path: string) => Promise<{ status: number; body: any }>, path: string, key = "items") {
  const all: any[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const sep = path.includes("?") ? "&" : "?";
    const { status, body } = await get(cursor ? `${path}${sep}cursor=${encodeURIComponent(cursor)}` : path);
    assert.equal(status, 200, JSON.stringify(body));
    all.push(...body[key]);
    cursor = body.nextCursor;
    pages += 1;
  } while (cursor);
  return { all, pages };
}

test("tasks: explicit fields, people, departments, remarks thread and contract id", async (t) => {
  const get = await startApp(t);
  const { status, body } = await get("/tasks?limit=500");
  assert.equal(status, 200);
  assert.equal(body.nextCursor, null);
  const parent = body.items.find((item: any) => item.id === "t-parent");
  assert.deepEqual(Object.keys(parent).sort(), [
    "closureDueDate", "completedAt", "createdAt", "currentStatus", "department", "description", "dueDate",
    "estimatedHours", "id", "odosContractId", "owner", "parentTaskId", "personInCharge", "previousStatus",
    "priority", "remarks", "remarksThread", "source", "status", "title", "updatedAt",
  ]);
  assert.deepEqual(parent.personInCharge, { lenogSub: "sub-alice", email: "alice@example.com", name: "Alice Tan" });
  assert.deepEqual(parent.owner, { lenogSub: null, email: null, name: "Carol Lim" });
  assert.deepEqual(parent.department, { id: "ops-site", name: "Site" });
  assert.equal(parent.description, "Internal note");
  assert.equal(parent.odosContractId, "C-1");
  assert.equal(parent.estimatedHours, 10);
  assert.deepEqual(parent.remarksThread.map((r: any) => [r.id, r.text, r.author.name]), [
    ["r1", "First remark", "Bob"],
    ["r2", "Latest remark", "Alice Tan"],
  ]);
});

test("tasks: (updatedAt, id) cursor pages every row exactly once, even within one millisecond", async (t) => {
  const get = await startApp(t);
  const { all, pages } = await pageAll(get, "/tasks?limit=2");
  assert.equal(pages, 3);
  assert.deepEqual(all.map((item) => item.id), ["t-child", "t-parent", "t-missing", "t-done", "t-dave"]);
  const since = await get("/tasks?updatedSince=2026-10-11T00:00:00Z");
  assert.deepEqual(since.body.items.map((item: any) => item.id), ["t-done", "t-dave"]);
});

test("idsOnly pages ids for pruning on every list endpoint", async (t) => {
  const get = await startApp(t);
  const { all, pages } = await pageAll(get, "/tasks?idsOnly=true&limit=2", "ids");
  assert.equal(pages, 3);
  assert.deepEqual(all, ["t-child", "t-dave", "t-done", "t-missing", "t-parent"]);
  assert.deepEqual((await get("/attendance?idsOnly=true")).body, { ids: ["a1", "a2"], nextCursor: null });
  assert.deepEqual((await get("/routine-work?idsOnly=true")).body, { ids: ["rw1"], nextCursor: null });
  assert.equal((await get("/tasks?idsOnly=true&limit=5001")).status, 400);
});

test("bad paging parameters answer 400 JSON", async (t) => {
  const get = await startApp(t);
  for (const query of ["limit=0", "limit=501", "limit=abc", "updatedSince=yesterday", "cursor=%%%", "cursor=e30", "idsOnly=yes", "limit=1&limit=2"]) {
    const { status, body } = await get(`/tasks?${query}`);
    assert.equal(status, 400, query);
    assert.equal(body.error, "invalid_request");
  }
});

test("attendance: meeting roll-call rows with updatedAt = recordedAt", async (t) => {
  const get = await startApp(t);
  const { body } = await get("/attendance");
  assert.deepEqual(body.items[0], {
    id: "a1", sessionId: "s1", source: "meeting_tracker",
    person: { lenogSub: "sub-alice", email: "alice@example.com", name: "Alice Tan" },
    department: "Operations", subDepartment: "Site", status: "present",
    recordedAt: "2026-10-06T01:00:00.000Z", updatedAt: "2026-10-06T01:00:00.000Z",
  });
  assert.deepEqual(body.items[1].person, { lenogSub: null, email: "guest@example.com", name: "Guest Person" });
});

test("routine-work: explicit fields", async (t) => {
  const get = await startApp(t);
  const { body } = await get("/routine-work");
  assert.deepEqual(body.items, [{
    id: "rw1", department: { id: "ops-site", name: "Site" },
    person: { lenogSub: "sub-alice", email: "alice@example.com", name: "Alice Tan" },
    title: "Daily log", hoursPerDay: 1.5, weekdays: [1, 2, 3, 4, 5],
    createdBy: { lenogSub: null, email: null, name: "Carol Lim" },
    createdAt: body.items[0].createdAt, updatedAt: "2026-10-09T00:00:00.000Z",
  }]);
});

test("workload: matches the dashboard rules per day and person", async (t) => {
  const get = await startApp(t);
  const { status, body } = await get("/workload?from=2026-10-01&to=2026-10-07&limit=500");
  assert.equal(status, 200);
  const alice = body.items.filter((item: any) => item.person.name === "Alice Tan");
  // 10 h over 1–5 Oct = 2 h/day; inherited subtask 3 h over 2–4 Oct = 1 h/day; routine 1.5 h Mon–Fri.
  assert.deepEqual(alice.map((item: any) => [item.date, item.taskHours, item.routineHours, item.totalHours]), [
    ["2026-10-01", 2, 1.5, 3.5], ["2026-10-02", 3, 1.5, 4.5], ["2026-10-03", 3, 0, 3], ["2026-10-04", 3, 0, 3],
    ["2026-10-05", 2, 1.5, 3.5], ["2026-10-06", 0, 1.5, 1.5], ["2026-10-07", 0, 1.5, 1.5],
  ]);
  assert.deepEqual(alice[0].department, { id: "ops-site", name: "Site" });
  const bob = body.items.filter((item: any) => item.person.name === "Bob");
  assert.equal(bob.length, 7);
  assert.ok(bob.every((item: any) => item.totalHours === 0 && item.tasksMissingEstimate === 1));
  // Disabled staff and people with nothing to report are omitted.
  assert.ok(!body.items.some((item: any) => ["Dave", "Carol Lim"].includes(item.person.name)));
  assert.equal(body.items.length, 14);

  const fin = await get("/workload?from=2026-10-01&to=2026-10-07&departmentId=fin");
  assert.deepEqual([...new Set(fin.body.items.map((item: any) => item.person.name))], ["Bob"]);
  const ops = await get("/workload?from=2026-10-01&to=2026-10-07&departmentId=ops");
  assert.deepEqual([...new Set(ops.body.items.map((item: any) => item.person.name))], ["Alice Tan"]);
});

test("workload: (date, person) cursor and parameter errors", async (t) => {
  const get = await startApp(t);
  const { all, pages } = await pageAll(get, "/workload?from=2026-10-01&to=2026-10-07&limit=5");
  assert.equal(pages, 3);
  assert.equal(all.length, 14);
  assert.deepEqual(all.slice(0, 3).map((item) => [item.date, item.person.name]), [
    ["2026-10-01", "Alice Tan"], ["2026-10-01", "Bob"], ["2026-10-02", "Alice Tan"],
  ]);
  assert.equal((await get("/workload?from=2026-10-01&to=2027-01-01")).status, 422);
  assert.equal((await get("/workload?from=2026-10-01&to=2026-12-31")).status, 200); // 92 days
  assert.equal((await get("/workload?from=2026-10-07&to=2026-10-01")).status, 400);
  assert.equal((await get("/workload?from=2026-02-30&to=2026-03-01")).status, 400);
  assert.equal((await get("/workload?to=2026-10-01")).status, 400);
  assert.equal((await get("/workload?from=2026-10-01&to=2026-10-02&idsOnly=true")).status, 400);
  assert.equal((await get("/workload?from=2026-10-01&to=2026-10-02&departmentId=nope")).status, 400);
});

// ---- ODOS → TMS sync through a fake Lenog relay ----

type FakeItem = Record<string, unknown> & { id: number; updatedAt: string };
function fakeLenog(data: Record<string, FakeItem[]>, opts: { links?: unknown; fail?: Record<string, [number, string]> } = {}) {
  const requests: string[] = [];
  const get = async (path: string) => {
    requests.push(path);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (path === "/integration/v1/links") {
      return json(200, opts.links ?? { targets: [{ id: 7, name: "ODOS", resources: Object.keys(data) }] });
    }
    const match = /^\/integration\/v1\/relay\/7\/([a-z-]+)\?(.*)$/.exec(path);
    if (!match) return json(404, { error: "not_found" });
    const [, resource, query] = match;
    const failure = opts.fail?.[resource];
    if (failure) return json(failure[0], { error: failure[1] });
    const params = new URLSearchParams(query);
    const rows = [...(data[resource] ?? [])].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id - b.id);
    // One item per page, to exercise cursors.
    const offset = Number(params.get("cursor") ?? 0);
    if (params.get("idsOnly") === "true") {
      const ids = rows.map((row) => row.id).slice(offset, offset + 1);
      return json(200, { ids, nextCursor: offset + 1 < rows.length ? String(offset + 1) : null });
    }
    const since = params.get("updatedSince");
    const filtered = since ? rows.filter((row) => row.updatedAt >= since) : rows;
    return json(200, {
      items: filtered.slice(offset, offset + 1),
      nextCursor: offset + 1 < filtered.length ? String(offset + 1) : null,
    });
  };
  return { get, requests };
}

const odosData = () => ({
  contracts: [
    { id: 1, parentContractId: null, ctrNumber: "CTR-1", contractValue: 1000, updatedAt: "2026-10-01T00:00:00.000Z" },
    { id: 2, parentContractId: 1, ctrNumber: "CTR-1", srfReference: "SRF-9", updatedAt: "2026-10-02T00:00:00.000Z" },
  ] as FakeItem[],
  manpower: [{ id: 10, contractId: 1, name: "Field Worker", position: "Fitter", updatedAt: "2026-10-03T00:00:00.000Z" }] as FakeItem[],
  "manpower-personal": [
    { id: 10, nric: "900101-01-1234", dateOfBirth: "1990-01-01", salary: 3200, updatedAt: "2026-10-03T00:00:00.000Z" },
  ] as FakeItem[],
});

test("sync: pulls contracts, manpower and encrypted personal data, then prunes", async () => {
  const data = odosData();
  const lenog = fakeLenog(data);
  const first = await syncOdos(lenog.get);
  assert.deepEqual(first, {
    ok: true,
    target: { id: "7", name: "ODOS" },
    resources: {
      contracts: { upserted: 2, pruned: 0 },
      manpower: { upserted: 1, pruned: 0 },
      "manpower-personal": { upserted: 1, pruned: 0 },
    },
  });
  const contracts = await pool.query("SELECT id, parent_contract_id, data FROM odos_contracts ORDER BY id");
  assert.deepEqual(contracts.rows.map((r) => [r.id, r.parent_contract_id, r.data.ctrNumber]), [["1", null, "CTR-1"], ["2", "1", "CTR-1"]]);
  assert.equal(contracts.rows[0].data.contractValue, 1000);
  const manpower = await pool.query("SELECT id, contract_id FROM odos_manpower");
  assert.deepEqual(manpower.rows, [{ id: "10", contract_id: "1" }]);

  // Personal data is ciphertext at rest and decrypts back to what ODOS sent.
  const personal = await pool.query("SELECT id, encrypted_data FROM odos_manpower_personal");
  assert.equal(personal.rows.length, 1);
  const stored: string = personal.rows[0].encrypted_data;
  assert.ok(!stored.includes("900101") && !stored.includes("3200"));
  assert.deepEqual(decryptPersonal(stored), data["manpower-personal"][0]);

  // Next run: incremental from the high-water mark (minus 1 s overlap) and prune deletions.
  data.contracts = [{ ...data.contracts[1], ctrNumber: "CTR-2", updatedAt: "2026-10-05T00:00:00.000Z" }];
  lenog.requests.length = 0;
  const second = await syncOdos(lenog.get);
  assert.ok(second.ok);
  assert.deepEqual(second.resources.contracts, { upserted: 1, pruned: 1 });
  assert.ok(lenog.requests.some((p) => p.includes("/contracts?") && p.includes("updatedSince=2026-10-01T23%3A59%3A59.000Z")));
  const after = await pool.query("SELECT id, data->>'ctrNumber' AS ctr FROM odos_contracts");
  assert.deepEqual(after.rows, [{ id: "2", ctr: "CTR-2" }]);
});

test("sync: one failing resource is recorded and the others still sync", async () => {
  const lenog = fakeLenog(odosData(), { fail: { manpower: [403, "forbidden_resource"] } });
  const result = await syncOdos(lenog.get);
  assert.ok(result.ok);
  assert.deepEqual(result.resources.manpower, { error: "forbidden_resource", httpStatus: 403 });
  assert.ok("upserted" in result.resources.contracts!);
  const state = await pool.query("SELECT last_error FROM odos_sync_state WHERE resource = 'manpower'");
  assert.equal(state.rows[0].last_error, "forbidden_resource");
  // No local rows are pruned when the listing failed.
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM odos_manpower")).rows[0].n, 1);
});

test("sync: missing or ambiguous link is reported without relaying", async () => {
  const none = fakeLenog(odosData(), { links: { targets: [] } });
  assert.deepEqual(await syncOdos(none.get), { ok: false, error: "no_link", message: "Lenog lists no linked system that offers contracts to TMS." });
  assert.deepEqual(none.requests, ["/integration/v1/links"]);
  const two = fakeLenog(odosData(), {
    links: { targets: [{ id: 7, name: "A", resources: ["contracts"] }, { id: 8, name: "B", resources: ["contracts"] }] },
  });
  assert.equal((await syncOdos(two.get) as { error: string }).error, "ambiguous_link");
});

test("sync: a rotated key wipes unreadable personal rows and re-pulls them; runs are locked", async () => {
  const lenog = fakeLenog(odosData());
  process.env.SSO_CLIENT_SECRET = "relay-test-secret-2";
  const result = await runOdosSync(lenog.get);
  assert.ok(result.ok);
  assert.deepEqual(result.resources["manpower-personal"], { upserted: 1, pruned: 0 });
  assert.ok(lenog.requests.some((p) => p.includes("/manpower-personal?limit=500") && !p.includes("updatedSince")));
  const personal = await pool.query("SELECT encrypted_data FROM odos_manpower_personal");
  assert.equal((decryptPersonal(personal.rows[0].encrypted_data) as { nric: string }).nric, "900101-01-1234");

  const holder = await pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock(hashtext('tms-odos-sync'))");
    assert.equal(((await runOdosSync(lenog.get)) as { error: string }).error, "already_running");
  } finally {
    await holder.query("SELECT pg_advisory_unlock(hashtext('tms-odos-sync'))");
    holder.release();
  }
});
