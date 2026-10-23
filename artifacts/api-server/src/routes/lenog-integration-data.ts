import type { Request, RequestHandler, Response } from "express";
import {
  attendanceRecordsTable,
  db,
  departmentsTable,
  routineWorkTable,
  taskRemarksTable,
  tasksTable,
  userPermissionsTable,
  usersTable,
} from "@workspace/db";
import { and, asc, eq, gt, gte, inArray, ne, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

// Data served to other systems through the Lenog relay (relay contract v2). Every
// resource has an explicit field list so new columns never leak. Auth, the caller
// allowlist and htm/htu/resource binding are checked in ./lenog-integration.ts.
//
// List shape: {items, nextCursor}, ordered by (updatedAt, id), params updatedSince
// (ISO 8601, inclusive), cursor, limit 1–500 (default 100). idsOnly=true returns
// {ids, nextCursor} (limit 1–5000) so consumers can prune rows TMS has deleted.
// /workload is computed, not stored, and pages by (date, person) over ?from&to instead.

export type RelayResource = "tasks" | "attendance" | "routine-work" | "workload";

const MAX_LIMIT = 500;
const MAX_IDS_LIMIT = 5000;
const DEFAULT_IDS_LIMIT = 1000;
const MAX_WORKLOAD_DAYS = 92;
const MAX_RESPONSE_BYTES = 4_500_000; // Lenog caps relayed responses at 5 MB.

class BadRequest extends Error {
  constructor(message: string, readonly status: 400 | 422 = 400, readonly code = "invalid_request") {
    super(message);
  }
}

function param(req: Request, name: string): string | undefined {
  const value = req.query[name];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new BadRequest(`${name} must be given once`);
  return value;
}

function parseLimit(req: Request, fallback: number, max: number): number {
  const raw = param(req, "limit");
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > max) {
    throw new BadRequest(`limit must be an integer from 1 to ${max}`);
  }
  return Number(raw);
}

function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodeCursor<T>(req: Request, check: (value: any) => value is T): T | undefined {
  const raw = param(req, "cursor");
  if (raw === undefined || raw === "") return undefined;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (check(value)) return value;
  } catch {
    // fall through
  }
  throw new BadRequest("cursor is not valid");
}

type UpdatedCursor = { u: string; i: string };
const isUpdatedCursor = (v: any): v is UpdatedCursor =>
  v && typeof v.u === "string" && typeof v.i === "string" && !Number.isNaN(Date.parse(v.u));
type IdCursor = { i: string };
const isIdCursor = (v: any): v is IdCursor => v && typeof v.i === "string";

type ItemsPaging = { idsOnly: false; limit: number; updatedSince?: Date; after?: UpdatedCursor };
type IdsPaging = { idsOnly: true; limit: number; after?: IdCursor };

function parsePaging(req: Request): ItemsPaging | IdsPaging {
  const idsOnly = param(req, "idsOnly");
  if (idsOnly !== undefined && idsOnly !== "true" && idsOnly !== "false") {
    throw new BadRequest("idsOnly must be true or false");
  }
  if (idsOnly === "true") {
    return { idsOnly: true, limit: parseLimit(req, DEFAULT_IDS_LIMIT, MAX_IDS_LIMIT), after: decodeCursor(req, isIdCursor) };
  }
  const since = param(req, "updatedSince");
  let updatedSince: Date | undefined;
  if (since !== undefined) {
    updatedSince = new Date(since);
    if (!/^\d{4}-\d{2}-\d{2}/.test(since) || Number.isNaN(updatedSince.getTime())) {
      throw new BadRequest("updatedSince must be an ISO 8601 date-time");
    }
  }
  return { idsOnly: false, limit: parseLimit(req, 100, MAX_LIMIT), updatedSince, after: decodeCursor(req, isUpdatedCursor) };
}

// Full-precision (microsecond) timestamp text, so cursors never skip rows that share
// a millisecond.
const exactTs = (column: AnyPgColumn) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function updatedConditions(p: ItemsPaging, updatedAt: AnyPgColumn, id: AnyPgColumn): SQL[] {
  const conditions: SQL[] = [];
  if (p.updatedSince) conditions.push(gte(updatedAt, p.updatedSince));
  if (p.after) conditions.push(sql`(${updatedAt}, ${id}) > (${p.after.u}::timestamptz, ${p.after.i})`);
  return conditions;
}

async function sendIds(res: Response, p: IdsPaging, id: AnyPgColumn, table: Parameters<ReturnType<typeof db.select>["from"]>[0]) {
  const rows = (await db
    .select({ id })
    .from(table)
    .where(p.after ? gt(id, p.after.i) : undefined)
    .orderBy(asc(id))
    .limit(p.limit + 1)) as { id: string }[];
  const more = rows.length > p.limit;
  const ids = rows.slice(0, p.limit).map((row) => row.id);
  res.json({ ids, nextCursor: more ? encodeCursor({ i: ids[ids.length - 1] }) : null });
}

// Sends {items, nextCursor}; halves the page if it would exceed the relay's size cap.
function sendItems<T>(res: Response, items: T[], cursors: string[], more: boolean) {
  let count = items.length;
  let body = "";
  for (;;) {
    const truncated = count < items.length;
    body = JSON.stringify({
      items: items.slice(0, count),
      nextCursor: (more || truncated) && count > 0 ? cursors[count - 1] : null,
    });
    if (Buffer.byteLength(body) <= MAX_RESPONSE_BYTES || count <= 1) break;
    count = Math.ceil(count / 2);
  }
  res.type("application/json").send(body);
}

type PersonRef = { lenogSub: string | null; email: string | null; name: string };
type UserRow = { id: string; email: string | null; firstName: string | null; lastName: string | null; lenogSub: string | null };

async function loadUsers(ids: (string | null)[]): Promise<Map<string, UserRow>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      lenogSub: usersTable.lenogSub,
    })
    .from(usersTable)
    .where(inArray(usersTable.id, unique));
  return new Map(rows.map((row) => [row.id, row]));
}

function personRef(user: UserRow | undefined): PersonRef | null {
  if (!user) return null;
  const name = [user.firstName?.trim(), user.lastName?.trim()].filter(Boolean).join(" ");
  return { lenogSub: user.lenogSub ?? null, email: user.email ?? null, name: name || user.email || "Unknown" };
}

async function loadDepartments(): Promise<Map<string, { id: string; name: string; parentId: string | null }>> {
  const rows = await db
    .select({ id: departmentsTable.id, name: departmentsTable.name, parentId: departmentsTable.parentId })
    .from(departmentsTable);
  return new Map(rows.map((row) => [row.id, row]));
}

function departmentRef(departments: Map<string, { id: string; name: string }>, id: string | null) {
  if (!id) return null;
  const department = departments.get(id);
  return department ? { id: department.id, name: department.name } : { id, name: null };
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);

async function tasks(req: Request, res: Response) {
  const p = parsePaging(req);
  if (p.idsOnly) return sendIds(res, p, tasksTable.id, tasksTable);

  const rows = await db
    .select({ task: tasksTable, ts: exactTs(tasksTable.updatedAt) })
    .from(tasksTable)
    .where(and(...updatedConditions(p, tasksTable.updatedAt, tasksTable.id)))
    .orderBy(asc(tasksTable.updatedAt), asc(tasksTable.id))
    .limit(p.limit + 1);
  const more = rows.length > p.limit;
  const page = rows.slice(0, p.limit);
  const taskIds = page.map((row) => row.task.id);

  const remarks = taskIds.length
    ? await db
        .select()
        .from(taskRemarksTable)
        .where(inArray(taskRemarksTable.taskId, taskIds))
        .orderBy(asc(taskRemarksTable.createdAt), asc(taskRemarksTable.id))
    : [];
  const [users, departments] = await Promise.all([
    loadUsers([...page.flatMap((row) => [row.task.userId, row.task.picUserId]), ...remarks.map((r) => r.userId)]),
    loadDepartments(),
  ]);
  const remarksByTask = new Map<string, typeof remarks>();
  for (const remark of remarks) {
    const list = remarksByTask.get(remark.taskId) ?? [];
    list.push(remark);
    remarksByTask.set(remark.taskId, list);
  }

  const items = page.map(({ task }) => ({
    id: task.id,
    parentTaskId: task.parentTaskId,
    title: task.title,
    description: task.description,
    status: task.status,
    currentStatus: task.currentStatus,
    previousStatus: task.previousStatus,
    priority: task.priority,
    source: task.source,
    department: departmentRef(departments, task.departmentId),
    personInCharge: personRef(task.picUserId ? users.get(task.picUserId) : undefined),
    owner: personRef(users.get(task.userId)),
    dueDate: iso(task.dueDate),
    closureDueDate: iso(task.closureDueDate),
    estimatedHours: task.estimatedHours,
    completedAt: iso(task.completedAt),
    remarks: task.remarks,
    remarksThread: (remarksByTask.get(task.id) ?? []).map((remark) => ({
      id: remark.id,
      author: personRef(users.get(remark.userId)),
      text: remark.text,
      createdAt: iso(remark.createdAt),
    })),
    odosContractId: task.odosContractId,
    createdAt: iso(task.createdAt),
    updatedAt: iso(task.updatedAt),
  }));
  sendItems(res, items, page.map((row) => encodeCursor({ u: row.ts, i: row.task.id })), more);
}

// Meeting roll-call rows (Meeting Tracker / Parking Lot). Insert-only, so
// updatedAt = recordedAt.
async function attendance(req: Request, res: Response) {
  const p = parsePaging(req);
  if (p.idsOnly) return sendIds(res, p, attendanceRecordsTable.id, attendanceRecordsTable);

  const rows = await db
    .select({ record: attendanceRecordsTable, ts: exactTs(attendanceRecordsTable.recordedAt) })
    .from(attendanceRecordsTable)
    .where(and(...updatedConditions(p, attendanceRecordsTable.recordedAt, attendanceRecordsTable.id)))
    .orderBy(asc(attendanceRecordsTable.recordedAt), asc(attendanceRecordsTable.id))
    .limit(p.limit + 1);
  const more = rows.length > p.limit;
  const page = rows.slice(0, p.limit);
  const users = await loadUsers(page.map((row) => row.record.userId));

  const items = page.map(({ record }) => {
    const user = record.userId ? users.get(record.userId) : undefined;
    return {
      id: record.id,
      sessionId: record.sessionId,
      source: record.source,
      person: {
        lenogSub: user?.lenogSub ?? null,
        email: user?.email ?? record.email ?? null,
        name: record.name,
      },
      department: record.department,
      subDepartment: record.subDepartment,
      status: record.status,
      recordedAt: iso(record.recordedAt),
      updatedAt: iso(record.recordedAt),
    };
  });
  sendItems(res, items, page.map((row) => encodeCursor({ u: row.ts, i: row.record.id })), more);
}

async function routineWork(req: Request, res: Response) {
  const p = parsePaging(req);
  if (p.idsOnly) return sendIds(res, p, routineWorkTable.id, routineWorkTable);

  const rows = await db
    .select({ routine: routineWorkTable, ts: exactTs(routineWorkTable.updatedAt) })
    .from(routineWorkTable)
    .where(and(...updatedConditions(p, routineWorkTable.updatedAt, routineWorkTable.id)))
    .orderBy(asc(routineWorkTable.updatedAt), asc(routineWorkTable.id))
    .limit(p.limit + 1);
  const more = rows.length > p.limit;
  const page = rows.slice(0, p.limit);
  const [users, departments] = await Promise.all([
    loadUsers(page.flatMap((row) => [row.routine.staffUserId, row.routine.createdByUserId])),
    loadDepartments(),
  ]);

  const items = page.map(({ routine }) => ({
    id: routine.id,
    department: departmentRef(departments, routine.departmentId),
    person: personRef(users.get(routine.staffUserId)),
    title: routine.title,
    hoursPerDay: Number(routine.hoursPerDay),
    weekdays: routine.weekdays,
    createdBy: personRef(users.get(routine.createdByUserId)),
    createdAt: iso(routine.createdAt),
    updatedAt: iso(routine.updatedAt),
  }));
  sendItems(res, items, page.map((row) => encodeCursor({ u: row.ts, i: row.routine.id })), more);
}

// ---- Workload (same rules as the Workload Dashboard, lib/workload-tracker.ts) ----

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function dayNumber(date: string): number | null {
  if (!DATE_RE.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return ms / 86_400_000;
}
const dayString = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

type WorkloadTask = {
  id: string;
  departmentId: string | null;
  picUserId: string | null;
  parentTaskId: string | null;
  dueDate: Date | null;
  createdAt: Date;
  estimatedHours: number | null;
  status: string;
  currentStatus: string | null;
};

// Hours a task contributes on `day`: null when its estimate or dates are missing.
export function taskDailyHours(task: WorkloadTask, day: number): number | null {
  if (task.status === "done" || task.status === "parking_lot" || task.currentStatus === "completed") return 0;
  if (!task.dueDate || task.estimatedHours == null || !Number.isFinite(task.estimatedHours) || task.estimatedHours <= 0) {
    return null;
  }
  const registered = dayNumber(task.createdAt.toISOString().slice(0, 10))!;
  const due = dayNumber(task.dueDate.toISOString().slice(0, 10))!;
  const duration = due - registered + 1;
  if (duration <= 0) return null;
  if (day < registered || day > due) return 0;
  return task.estimatedHours / duration;
}

function descendants(rootId: string, departments: Iterable<{ id: string; parentId: string | null }>): Set<string> {
  const list = [...departments];
  const ids = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const department of list) {
      if (department.parentId && ids.has(department.parentId) && !ids.has(department.id)) {
        ids.add(department.id);
        changed = true;
      }
    }
  }
  return ids;
}

type WorkloadCursor = { d: string; p: string };
const isWorkloadCursor = (v: any): v is WorkloadCursor => v && typeof v.d === "string" && typeof v.p === "string";

const round2 = (value: number) => Math.round(value * 100) / 100;

async function workload(req: Request, res: Response) {
  if (param(req, "idsOnly") === "true") throw new BadRequest("idsOnly is not supported for workload");
  const fromRaw = param(req, "from");
  const toRaw = param(req, "to");
  const from = fromRaw === undefined ? null : dayNumber(fromRaw);
  const to = toRaw === undefined ? null : dayNumber(toRaw);
  if (from === null || to === null) throw new BadRequest("from and to must be dates (YYYY-MM-DD)");
  if (to < from) throw new BadRequest("to must not be before from");
  if (to - from + 1 > MAX_WORKLOAD_DAYS) {
    throw new BadRequest(`from–to may span at most ${MAX_WORKLOAD_DAYS} days`, 422, "range_too_large");
  }
  const limit = parseLimit(req, 100, MAX_LIMIT);
  const after = decodeCursor(req, isWorkloadCursor);
  const departmentId = param(req, "departmentId");

  const [departments, staff, taskRows, routines] = await Promise.all([
    loadDepartments(),
    db
      .select({
        id: usersTable.id,
        email: usersTable.email,
        firstName: usersTable.firstName,
        lastName: usersTable.lastName,
        lenogSub: usersTable.lenogSub,
        parentDeptId: userPermissionsTable.parentDeptId,
        subDeptId: userPermissionsTable.subDeptId,
        secondaryDeptId: userPermissionsTable.secondaryDeptId,
        isDisabled: userPermissionsTable.isDisabled,
      })
      .from(usersTable)
      .leftJoin(userPermissionsTable, eq(usersTable.id, userPermissionsTable.userId))
      .where(eq(usersTable.approvalStatus, "approved")),
    db
      .select({
        id: tasksTable.id,
        departmentId: tasksTable.departmentId,
        picUserId: tasksTable.picUserId,
        parentTaskId: tasksTable.parentTaskId,
        dueDate: tasksTable.dueDate,
        createdAt: tasksTable.createdAt,
        estimatedHours: tasksTable.estimatedHours,
        status: tasksTable.status,
        currentStatus: tasksTable.currentStatus,
      })
      .from(tasksTable)
      .where(and(ne(tasksTable.status, "done"), ne(tasksTable.status, "parking_lot"))),
    db.select().from(routineWorkTable),
  ]);
  if (departmentId !== undefined && !departments.has(departmentId)) throw new BadRequest("departmentId is not known");
  const scope = departmentId === undefined ? null : descendants(departmentId, departments.values());
  const inScope = (id: string | null) => scope === null || (!!id && scope.has(id));

  // Subtasks inherit a missing department or person in charge from their parent.
  const taskMap = new Map(taskRows.map((task) => [task.id, task]));
  const staffMap = new Map(staff.map((person) => [person.id, person]));
  const resolved = taskRows.map((task) => {
    let { departmentId: dept, picUserId: pic, parentTaskId: parentId } = task;
    const visited = new Set([task.id]);
    while (parentId && !visited.has(parentId) && (!dept || !pic)) {
      visited.add(parentId);
      const parent = taskMap.get(parentId);
      if (!parent) break;
      dept ??= parent.departmentId;
      pic ??= parent.picUserId;
      parentId = parent.parentTaskId;
    }
    const person = pic ? staffMap.get(pic) : undefined;
    dept ??= person?.subDeptId ?? person?.parentDeptId ?? null;
    return { ...task, departmentId: dept, picUserId: pic };
  });
  const scopedTasks = resolved.filter(
    (task) => inScope(task.departmentId) && task.currentStatus !== "completed",
  );
  const scopedRoutines = routines.filter((routine) => inScope(routine.departmentId));

  const people = staff
    .filter((person) => !person.isDisabled)
    .filter(
      (person) =>
        scope === null ||
        [person.parentDeptId, person.subDeptId, person.secondaryDeptId].some((id) => id && scope.has(id)) ||
        scopedTasks.some((task) => task.picUserId === person.id) ||
        scopedRoutines.some((routine) => routine.staffUserId === person.id),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  type Item = {
    date: string;
    person: PersonRef;
    department: { id: string; name: string | null } | null;
    routineHours: number;
    taskHours: number;
    totalHours: number;
    tasksMissingEstimate: number;
  };
  const items: Item[] = [];
  const cursors: string[] = [];
  let more = false;
  outer: for (let day = from; day <= to; day++) {
    const date = dayString(day);
    if (after && date < after.d) continue;
    const weekday = new Date(day * 86_400_000).getUTCDay();
    for (const person of people) {
      if (after && date === after.d && person.id <= after.p) continue;
      let taskHours = 0;
      let missing = 0;
      for (const task of scopedTasks) {
        if (task.picUserId !== person.id) continue;
        const hours = taskDailyHours({ ...task, estimatedHours: task.estimatedHours }, day);
        if (hours === null) missing += 1;
        else taskHours += hours;
      }
      const routineHours = scopedRoutines
        .filter((routine) => routine.staffUserId === person.id && routine.weekdays.includes(weekday))
        .reduce((sum, routine) => sum + Number(routine.hoursPerDay), 0);
      // Rows with nothing to report are omitted: a missing (date, person) means 0 h.
      if (taskHours === 0 && routineHours === 0 && missing === 0) continue;
      if (items.length === limit) {
        more = true;
        break outer;
      }
      items.push({
        date,
        person: personRef(person)!,
        department: departmentRef(departments, person.subDeptId ?? person.parentDeptId ?? null),
        routineHours: round2(routineHours),
        taskHours: round2(taskHours),
        totalHours: round2(routineHours + taskHours),
        tasksMissingEstimate: missing,
      });
      cursors.push(encodeCursor({ d: date, p: person.id }));
    }
  }
  sendItems(res, items, cursors, more);
}

function handle(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof BadRequest) {
        res.status(err.status).json({ error: err.code, message: err.message });
        return;
      }
      req.log?.error({ err }, "Lenog relay data request failed");
      res.status(500).json({ error: "server_error" });
    }
  };
}

export const dataHandlers: Record<RelayResource, RequestHandler> = {
  tasks: handle(tasks),
  attendance: handle(attendance),
  "routine-work": handle(routineWork),
  workload: handle(workload),
};
