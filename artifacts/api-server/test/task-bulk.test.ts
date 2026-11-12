import assert from "node:assert/strict";
import { test, before, after, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { pool } from "@workspace/db";
import tasksRouter from "../src/routes/tasks";
import { HEADERS, STATUSES, parseDueDate, validateTaskRows, type RawTaskRow } from "@workspace/task-bulk";
import { createTaskTemplate, readTaskFile } from "@workspace/task-bulk/workbook";
const departments = [{ id: "ops", name: "Operations", parentId: null }, { id: "it", name: "IT Support", parentId: "ops" }, { id: "fin", name: "Finance", parentId: null }, { id: "audit", name: "Audit", parentId: "fin" }];
const valid = (rowNum = 2): RawTaskRow => ({ rowNum, values: ["Mobile login, repair\nsecond line", "high", "Operations", "IT Support", "pending", "in_progress", "30/04/2026"] });
const asArrayBuffer = (data: Uint8Array) => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
const csv = (rows: string[][]) => asArrayBuffer(new TextEncoder().encode(rows.map((r) => r.map((v) => `"${v.replaceAll('"', '""')}"`).join(",")).join("\r\n")));

before(async () => {
  await pool.query("INSERT INTO users(id, approval_status) VALUES ('owner', 'approved')");
  for (const d of departments) await pool.query("INSERT INTO departments(id,user_id,name,parent_id) VALUES ($1,'owner',$2,$3)", [d.id, d.name, d.parentId]);
  await pool.query("INSERT INTO tasks(id,user_id,title,description) VALUES ('existing','owner','Keep this task','Unchanged')");
});
after(() => pool.end());
async function request(t: TestContext, authenticated = true) {
  const app = express(); app.use(express.json({ limit: "10mb" }));
  app.use((req, _res, next) => { req.user = authenticated ? { id: "owner" } as typeof req.user : undefined; req.isAuthenticated = (() => authenticated) as typeof req.isAuthenticated; next(); });
  app.use(tasksRouter);
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  return (body: unknown, path = "/tasks/bulk") => fetch(`http://127.0.0.1:${address.port}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
const count = async () => Number((await pool.query("SELECT count(*) FROM tasks")).rows[0].count);

test("template styles, widths, frozen header, table, named dependent lists, validation and date format survive serialization", async () => {
  const wb = await createTaskTemplate(departments);
  const bytes = await wb.xlsx.writeBuffer();
  await wb.xlsx.load(bytes);
  const s = wb.getWorksheet("Tasks")!;
  assert.deepEqual((s.getRow(1).values as unknown[]).slice(1), HEADERS);
  assert.deepEqual(s.columns.map((c) => c.width), [60,16,32,34,23,23,29]);
  assert.equal(s.views[0].state, "frozen");
  assert.equal((s.views[0] as { ySplit: number }).ySplit, 1);
  assert.ok(s.getTable("TaskImport")); assert.equal(s.model.merges?.length ?? 0, 0);
  assert.equal(s.getCell("G2").numFmt, "dd/mm/yyyy");
  assert.equal(s.getCell("A1").font.color?.argb, "FFFFFFFF");
  assert.equal(s.getCell("B2").dataValidation.type, "list");
  assert.match(s.getCell("D3").dataValidation.formulae![0], /MATCH\(\$C3,Departments,0\)/);
  assert.equal(s.getCell("G2").dataValidation.type, "date");
  assert.equal(wb.getWorksheet("Lists")?.state, "veryHidden");
  assert.equal(wb.getWorksheet("Lists")?.getCell("E1").text, "IT Support");
  assert.equal(wb.getWorksheet("Instructions")?.rowCount, 11);
  assert.deepEqual(await readTaskFile(asArrayBuffer(bytes), "template.xlsx"), []);
});

test("actual XLSX round trip → parser → API → database maps all seven columns", async (t) => {
  const wb = await createTaskTemplate(departments), sheet = wb.getWorksheet("Tasks")!;
  for (let i = 0; i < STATUSES.length; i++) {
    const values = valid(i + 2).values;
    values[4] = STATUSES[i]; values[5] = STATUSES[STATUSES.length - i - 1];
    sheet.getRow(i + 2).values = values;
    sheet.getCell(i + 2, 7).value = new Date("2026-04-30T00:00:00Z");
  }
  const rows = await readTaskFile(asArrayBuffer(await wb.xlsx.writeBuffer()), "filled.xlsx");
  assert.equal(rows.length, 5);
  const post = await request(t); const before = await count();
  const response = await post({ rows }); assert.equal(response.status, 201);
  assert.equal((await response.json()).totalSuccess, 5); assert.equal(await count(), before + 5);
  const stored = (await pool.query("SELECT * FROM tasks WHERE id <> 'existing' ORDER BY created_at")).rows;
  for (let i = 0; i < 5; i++) {
    const task = stored[i];
    assert.equal(task.description, valid().values[0]); assert.equal(task.priority, "high");
    assert.equal(task.department_id, "it"); assert.equal(task.previous_status, STATUSES[i]);
    assert.equal(task.current_status, STATUSES[4-i]); assert.equal(task.due_date.toISOString(), "2026-04-30T00:00:00.000Z");
    assert.equal(task.user_id, "owner"); assert.equal(task.status, "todo");
  }
});

test("all 36 status/blank combinations, blanks, parent-only department and priority default", () => {
  for (const a of [...STATUSES, ""]) for (const b of [...STATUSES, ""]) {
    const row = valid(); row.values[1] = ""; row.values[3] = ""; row.values[4] = a; row.values[5] = b; row.values[6] = "";
    const { tasks, results } = validateTaskRows([row], departments);
    assert.equal(results[0].status, "complete"); assert.equal(tasks[0].departmentId, "ops");
    assert.equal(tasks[0].priority, "medium"); assert.equal(tasks[0].previousStatus, a || undefined);
    assert.equal(tasks[0].currentStatus, b || undefined); assert.equal(tasks[0].dueDate, undefined);
  }
});

test("invalid priority, department, hierarchy, statuses and dates report row/column/value/correction and create zero records", async (t) => {
  const post = await request(t);
  for (const [index, value] of [[0,""],[1,"urgent"],[2,"Missing department"],[3,"Audit"],[4,"done"],[5,"todo"],[6,"31/02/2026"],[6,"garbage"],[6,"04/30/2026"],[6,"29/02/2025"]] as const) {
    const bad = valid(9); bad.values[index] = value;
    const before = await count(); const response = await post({ rows: [valid(), bad] });
    assert.equal(response.status, 400); const result = await response.json();
    assert.equal(result.rows[1].rowNum, 9); assert.match(result.rows[1].error, new RegExp(HEADERS[index].replace(/[()]/g, '\\$&')));
    assert.ok(result.rows[1].error.includes(JSON.stringify(value || "(blank)"))); assert.equal(await count(), before);
  }
  assert.equal(parseDueDate("29/02/2024"), "2024-02-29T00:00:00.000Z");
});

test("reordered headers, BOM, quotes, commas, newlines, legacy notes and physical row numbers preserve mapping", async () => {
  const order = [6,2,0,5,3,1,4];
  const data = [order.map((i) => HEADERS[i]), order.map((i) => valid().values[i])];
  const parsed = await readTaskFile(csv(data), "legacy.csv");
  assert.deepEqual(parsed[0], valid());
  const wb = await createTaskTemplate(departments), sheet = wb.getWorksheet("Tasks")!;
  sheet.getRow(1).values = data[0]; sheet.getRow(2).values = data[1];
  assert.deepEqual((await readTaskFile(asArrayBuffer(await wb.xlsx.writeBuffer()), "reordered.xlsx"))[0], valid());
  const bom = new Uint8Array([0xef,0xbb,0xbf,...new Uint8Array(csv(data))]);
  assert.deepEqual((await readTaskFile(asArrayBuffer(bom), "bom.csv"))[0], valid());
  const note = ["# Previous Status & Current Status valid values: yet_to_start", "", "", "", "", "", ""];
  const rows = await readTaskFile(csv([[...HEADERS],note,Array(7).fill(""),valid().values]), "legacy.csv");
  assert.equal(rows[0].rowNum, 4);
  const hashTask = valid(); hashTask.values[0] = "# Real task";
  assert.equal((await readTaskFile(csv([[...HEADERS],hashTask.values]), "task.csv")).length, 1);
});

test("missing/duplicate/unknown headers, wrong file types, malformed CSV, empty imports and formulas are rejected", async () => {
  for (const headers of [HEADERS.slice(0,6),[...HEADERS,"Priority"],[...HEADERS,"Other"]])
    await assert.rejects(readTaskFile(csv([headers]), "bad.csv"), /Header row 1/);
  await assert.rejects(readTaskFile(csv([[...HEADERS]]), "bad.xls"), /Unsupported/);
  await assert.rejects(readTaskFile(csv([[...HEADERS]]), "corrupt.xlsx"), /Save a valid .xlsx/);
  await assert.rejects(readTaskFile(asArrayBuffer(new TextEncoder().encode('"unclosed')), "bad.csv"), /Unclosed/);
  assert.throws(() => validateTaskRows([], departments), /No task rows/);
  const wb = await createTaskTemplate(departments); wb.getWorksheet("Tasks")!.getCell("A2").value = { formula: '"hello"', result: "hello" };
  await assert.rejects(readTaskFile(asArrayBuffer(await wb.xlsx.writeBuffer()), "formula.xlsx"), /Row 2, column 1/);
});

test("1900/1904 Excel date systems and unformatted serials round trip without timezone shifts", async () => {
  for (const date1904 of [false,true]) for (const numeric of [false,true]) {
    const wb = await createTaskTemplate(departments); wb.properties.date1904 = date1904;
    const sheet = wb.getWorksheet("Tasks")!; sheet.getRow(2).values = valid().values;
    const date = new Date("2026-04-30T00:00:00Z");
    sheet.getCell("G2").value = numeric ? (date.getTime() - Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30)) / 86400000 : date;
    if (numeric) sheet.getCell("G2").numFmt = "General";
    const rows = await readTaskFile(asArrayBuffer(await wb.xlsx.writeBuffer()), "date.xlsx");
    assert.equal(validateTaskRows(rows, departments).tasks[0].dueDate, date.toISOString());
  }
});

test("server rejects stale department configuration and unauthenticated or malformed requests", async (t) => {
  const unauth = await request(t, false); assert.equal((await unauth({rows:[valid()]})).status,401);
  const post = await request(t); const before = await count();
  for (const rows of [[], [{ rowNum: 2, values: ["bad"] }], [{ rowNum: 1, values: valid().values }], Array(1001).fill(valid())]) assert.equal((await post({rows})).status,400);
  await pool.query("UPDATE departments SET name='Renamed IT' WHERE id='it'");
  try { assert.equal((await post({ rows:[valid()] })).status,400); } finally { await pool.query("UPDATE departments SET name='IT Support' WHERE id='it'"); }
  assert.equal(await count(),before);
});

test("a database insertion failure rolls the whole batch back", async (t) => {
  await pool.query("ALTER TABLE tasks ADD CONSTRAINT bulk_failure_fixture CHECK (description IS DISTINCT FROM 'force failure')");
  try {
    const post = await request(t); const bad = valid(3); bad.values[0] = "force failure";
    const before = await count(); const response = await post({ rows:[valid(),bad] });
    assert.equal(response.status,500); assert.match((await response.json()).error,/rolled back/); assert.equal(await count(),before);
  } finally { await pool.query("ALTER TABLE tasks DROP CONSTRAINT bulk_failure_fixture"); }
});

test("normal Add Task still creates tasks and existing records remain unchanged", async (t) => {
  const post = await request(t); const response = await post({ title:"Normal task", description:"Manual add", priority:"low", departmentId:"ops", dueDate:"2026-12-01T00:00:00.000Z" }, "/tasks");
  assert.equal(response.status,201); const task = await response.json(); assert.equal(task.description,"Manual add"); assert.equal(task.departmentId,"ops");
  const defaults = valid(); defaults.values = ["Bulk defaults", "", "Operations", "", "", "", ""];
  assert.equal((await post({ rows: [defaults] })).status, 201);
  const stored = (await pool.query("SELECT department_id,priority,previous_status,current_status,due_date FROM tasks WHERE description='Bulk defaults'")).rows[0];
  assert.deepEqual(stored, { department_id: "ops", priority: "medium", previous_status: null, current_status: null, due_date: null });
  const existing = (await pool.query("SELECT title,description FROM tasks WHERE id='existing'")).rows[0];
  assert.deepEqual(existing,{title:"Keep this task",description:"Unchanged"});
});
