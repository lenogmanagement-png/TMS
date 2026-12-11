/**
 * The fake TMS API: every endpoint the taught screens call, answered from
 * the dummy data in this folder. Shapes follow the real routes in
 * `artifacts/api-server/src/routes`.
 */
import { validateTaskRows, type RawTaskRow } from "@workspace/task-bulk";
import { Routes, created, notFound, nowIso, ok, type Json, type SandboxContext } from "../sandbox-kit";
import { departments, nameOf, permissions, users, DEPT } from "./people";
import { day, deletedTasks, notifications, remarks, routines, tasks } from "./tasks";
import { serverStore, strategicSeed } from "./strategic";

export { strategicSeed };

const SECTIONS = ["dashboard", "master_list", "parking_lot", "archive", "settings", "parameters", "management", "dct", "org_chart", "meeting_tracker"];

/**
 * What every role may open during a lesson: everything except the admin
 * settings screens (Users, Users Permission, Role Access), which are not
 * taught. Parameters is open so staff can see Departments and Job Role.
 */
function roleAccess(): Json {
  const row: Json = {};
  for (const s of SECTIONS) row[s] = s !== "settings";
  return { super_admin: { ...row }, admin: { ...row }, user: { ...row } };
}

export function registerFixtures(routes: Routes, ctx: SandboxContext, seed: Record<string, unknown>): void {
  const learner = ctx.user;
  const learnerId = String(learner.id);

  // ── Identity and access ───────────────────────────────────────────────────
  routes.json("/api/auth/user", { user: learner });
  routes.json("/api/role-access", roleAccess());
  routes.json("/api/users/impersonation-status", { isImpersonating: false, originalUser: null });
  routes.json("/api/access-requests/mine", { request: null });

  // ── Organisation ──────────────────────────────────────────────────────────
  const depts = routes.collection("/api/departments", departments(), {
    idPrefix: "tutdept",
    list: (rows) => ({ departments: [...rows].sort((a, b) => String(a.name).localeCompare(String(b.name))) }),
  });
  routes.get("/api/users", () => ({ users: users(learner) }));
  routes.get("/api/users/permissions", () => ({ permissions: permissions(learner) }));

  // ── Tasks ─────────────────────────────────────────────────────────────────
  const taskStore = routes.collection("/api/tasks", tasks(learnerId), {
    idPrefix: "tutnew",
    without: ["list", "get", "create", "update", "delete"],
  });
  const remarkRows = remarks(learnerId, (learner.firstName as string | null) ?? null);
  const deleted = deletedTasks();

  routes.get("/api/tasks/stats", () => {
    const all = taskStore.rows;
    const count = (f: (t: Json) => boolean) => all.filter(f).length;
    return {
      total: all.length,
      todo: count((t) => t.status === "todo"),
      in_progress: count((t) => t.status === "in_progress"),
      done: count((t) => t.status === "done"),
      parking_lot: count((t) => t.status === "parking_lot"),
      high_priority: count((t) => t.priority === "high"),
    };
  });
  routes.get("/api/tasks", () => ({
    tasks: [...taskStore.rows].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
  }));
  routes.add("POST", "/api/tasks", (req) => {
    const b = req.body ?? {};
    if (typeof b.title !== "string" || !b.title.trim()) return { status: 400, body: { error: "Invalid request body" } };
    const now = nowIso();
    const row: Json = {
      id: taskStore.newId(),
      userId: learnerId,
      title: b.title,
      description: b.description ?? null,
      status: b.status ?? "todo",
      priority: b.priority ?? "medium",
      dueDate: b.dueDate ? new Date(String(b.dueDate)).toISOString() : null,
      estimatedHours: b.estimatedHours ?? null,
      departmentId: b.departmentId ?? null,
      picUserId: b.picUserId ?? null,
      previousStatus: b.previousStatus ?? null,
      currentStatus: b.currentStatus ?? null,
      parentTaskId: b.parentTaskId ?? null,
      source: b.source ?? null,
      closureDueDate: null,
      completedAt: null,
      remarks: null,
      odosContractId: null,
      createdAt: now,
      updatedAt: now,
    };
    taskStore.rows.unshift(row);
    return created(row);
  });
  routes.add("POST", "/api/tasks/bulk", (req) => {
    const rows = (req.body?.rows ?? []) as RawTaskRow[];
    const validated = validateTaskRows(rows, depts.rows as never);
    if (validated.results.some((r) => r.status === "failed")) {
      return { status: 400, body: { error: "Import blocked. Correct the reported cells and validate again. No tasks were created.", rows: validated.results } };
    }
    for (const t of validated.tasks) {
      const now = nowIso();
      taskStore.rows.unshift({
        id: taskStore.newId(),
        userId: learnerId,
        title: t.title,
        description: t.description ?? null,
        status: "todo",
        priority: t.priority ?? "medium",
        dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
        estimatedHours: null,
        departmentId: t.departmentId ?? null,
        picUserId: null,
        previousStatus: t.previousStatus ?? null,
        currentStatus: t.currentStatus ?? null,
        parentTaskId: null,
        source: null,
        closureDueDate: null,
        completedAt: null,
        remarks: null,
        odosContractId: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    return created({ rows: validated.results, totalSuccess: validated.tasks.length, totalFailed: 0 });
  });
  routes.add("POST", "/api/tasks/master-closure", () =>
    ({ status: 403, body: { error: "Only Admins and Super Admins can run Master Closure." } }),
  );
  routes.add("GET", "/api/tasks/:id/remarks", (_req, m) =>
    ok(remarkRows.filter((r) => r.taskId === m[1]).map(({ taskId: _t, ...r }) => r)),
  );
  routes.add("POST", "/api/tasks/:id/remarks", (req, m) => {
    const text = String(req.body?.text ?? "").trim();
    if (!text) return { status: 400, body: { error: "Remark text is required" } };
    const task = taskStore.find(m[1]);
    if (task) task.remarks = text;
    const remark = {
      id: `tut-remark-new-${remarkRows.length + 1}`,
      taskId: m[1],
      text,
      createdAt: nowIso(),
      userId: learnerId,
      userName: (learner.firstName as string | null) ?? null,
      userEmail: (learner.email as string | null) ?? null,
    };
    remarkRows.unshift(remark);
    return created({ id: remark.id, taskId: m[1], userId: learnerId, text, createdAt: remark.createdAt });
  });
  routes.add("GET", "/api/tasks/:id", (_req, m) => {
    const row = taskStore.find(m[1]);
    return row ? ok(row) : notFound("Task");
  });
  routes.add("PATCH", "/api/tasks/:id", (req, m) => {
    const row = taskStore.find(m[1]);
    if (!row) return notFound("Task");
    const b = req.body ?? {};
    for (const k of ["title", "description", "priority", "status", "estimatedHours", "departmentId", "remarks", "picUserId", "previousStatus", "currentStatus"]) {
      if (k in b) row[k] = b[k] ?? null;
    }
    if ("dueDate" in b) row.dueDate = b.dueDate ? new Date(String(b.dueDate)).toISOString() : null;
    row.updatedAt = nowIso();
    return ok(row);
  });
  routes.add("DELETE", "/api/tasks/:id", (_req, m) => {
    const row = taskStore.find(m[1]);
    if (!row) return notFound("Task");
    const kids = taskStore.rows.filter((t) => t.parentTaskId === row.id);
    deleted.unshift({
      id: `tut-deleted-new-${deleted.length + 1}`,
      taskId: row.id,
      title: row.title,
      deletedByName: ctx.userName,
      deletedAt: nowIso(),
      subtaskCount: kids.length,
      snapshot: { ...row },
    });
    taskStore.rows = taskStore.rows.filter((t) => t.id !== row.id && t.parentTaskId !== row.id);
    return ok({ success: true });
  });
  routes.get("/api/deleted-tasks", () => ({ deletedTasks: deleted.map(({ snapshot: _s, ...d }) => d) }));
  routes.add("POST", "/api/deleted-tasks/:id/restore", (_req, m) => {
    const i = deleted.findIndex((d) => d.id === m[1]);
    if (i < 0) return { status: 404, body: { error: "This deleted task is no longer available to restore." } };
    const [entry] = deleted.splice(i, 1);
    const snap = (entry.snapshot as Json | null) ?? {
      id: entry.taskId,
      userId: learnerId,
      departmentId: DEPT.field,
      title: entry.title,
      description: null,
      status: "in_progress",
      priority: "medium",
      previousStatus: null,
      currentStatus: null,
      picUserId: null,
      dueDate: null,
      estimatedHours: null,
      closureDueDate: null,
      completedAt: null,
      remarks: null,
      parentTaskId: null,
      source: null,
      odosContractId: null,
      createdAt: day(-14),
      updatedAt: nowIso(),
    };
    taskStore.rows.unshift({ ...snap });
    return ok({ ok: true });
  });

  // ── Workload Tracker ──────────────────────────────────────────────────────
  const routineStore = routes.collection("/api/workload-tracker/routine-work", routines(learnerId), {
    idPrefix: "tutroutine",
    without: ["list", "get", "create", "update", "delete"],
  });
  routes.get("/api/workload-tracker", () => {
    const people = users(learner);
    const perms = permissions(learner);
    return {
      departments: depts.rows.map((d) => ({ id: d.id, name: d.name, parentId: d.parentId, isAllDepartment: d.isAllDepartment })),
      currentDepartmentId: DEPT.field,
      // Admins manage routine work for their departments. The Workload lesson
      // shows the learner as an admin so they can practise adding it; in any
      // other lesson the screen stays read only, as it is for staff.
      manageableDepartmentIds: learner.role === "admin" ? [DEPT.ops, DEPT.field, DEPT.planning] : [],
      staff: people.map((u) => ({
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        parentDeptId: perms[String(u.id)]?.parentDeptId ?? null,
        subDeptId: perms[String(u.id)]?.subDeptId ?? null,
        secondaryDeptId: null,
        isDisabled: false,
      })),
      tasks: taskStore.rows
        .filter((t) => t.status !== "done" && t.status !== "parking_lot")
        .map((t) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          departmentId: t.departmentId,
          picUserId: t.picUserId,
          dueDate: t.dueDate,
          createdAt: t.createdAt,
          estimatedHours: t.estimatedHours,
          status: t.status,
          currentStatus: t.currentStatus,
          parentTaskId: t.parentTaskId,
        })),
      routines: [...routineStore.rows].sort((a, b) => String(a.title).localeCompare(String(b.title))),
    };
  });
  routes.add("POST", "/api/workload-tracker/routine-work", (req) => {
    const b = req.body ?? {};
    const row = { ...b, id: routineStore.newId(), createdByUserId: learnerId, createdAt: nowIso(), updatedAt: nowIso() };
    routineStore.rows.push(row);
    return created(row);
  });
  routes.add("PUT", "/api/workload-tracker/routine-work/:id", (req, m) => {
    const row = routineStore.find(m[1]);
    if (!row) return { status: 404, body: { error: "Routine work not found." } };
    Object.assign(row, req.body ?? {}, { updatedAt: nowIso() });
    return ok(row);
  });
  routes.add("DELETE", "/api/workload-tracker/routine-work/:id", (_req, m) => {
    routineStore.remove(m[1]);
    return { status: 204, body: null };
  });

  // ── Meetings: attendance and parking lot archive ──────────────────────────
  const attendance: Json[] = [
    ...[
      [learnerId, "present"],
      ["tut-user-aisyah", "present"],
      ["tut-user-daniel", "late"],
      ["tut-user-admin", "present"],
    ].map(([userId, status], i) => ({
      id: `tut-att-${i + 1}`,
      sessionId: "tut-session-1",
      recordedAt: day(-7),
      userId,
      name: nameOf(userId, learner),
      department: "DEMO Operations",
      subDepartment: null,
      email: null,
      status,
      source: "meeting_tracker",
    })),
  ];
  routes.get("/api/attendance", (req) => {
    const source = req.query.get("source");
    return { records: source ? attendance.filter((r) => r.source === source) : attendance };
  });
  routes.add("POST", "/api/attendance", (req) => {
    const entries = (req.body?.entries ?? []) as Json[];
    if (!Array.isArray(entries) || entries.length === 0) return { status: 400, body: { error: "No entries provided" } };
    const sessionId = String(req.body?.sessionId ?? `tut-session-${attendance.length + 1}`);
    const recordedAt = nowIso();
    entries.forEach((e, i) =>
      attendance.unshift({ ...e, id: `tut-att-new-${attendance.length + i}`, sessionId, recordedAt, source: req.body?.source ?? null }),
    );
    return ok({ ok: true, sessionId, count: entries.length });
  });
  const plArchive: Json[] = [
    {
      id: "tut-pla-1",
      sessionId: "tut-session-0",
      archivedAt: day(-35),
      taskId: "tut-task-old-idea",
      title: "DEMO Idea: second water cooler on level 2",
      description: null,
      requestedBy: "Aisyah Rahman",
      priority: "low",
      department: "DEMO Operations",
      subDepartment: null,
      createdAt: day(-60),
      source: "parking_lot",
    },
  ];
  routes.get("/api/parking-lot-archive", (req) => {
    const source = req.query.get("source");
    return { records: source ? plArchive.filter((r) => r.source === source) : plArchive };
  });
  routes.add("POST", "/api/parking-lot-archive", (req) => {
    const entries = (req.body?.entries ?? []) as Json[];
    if (!Array.isArray(entries) || entries.length === 0) return { status: 400, body: { error: "No entries provided" } };
    const sessionId = String(req.body?.sessionId ?? `tut-session-${plArchive.length + 1}`);
    entries.forEach((e, i) =>
      plArchive.unshift({ ...e, id: `tut-pla-new-${plArchive.length + i}`, sessionId, archivedAt: nowIso(), source: req.body?.source ?? null }),
    );
    return ok({ ok: true, sessionId, count: entries.length });
  });
  routes.add("POST", "/api/parking-lot-archive/:id/revert", (_req, m) => {
    const i = plArchive.findIndex((r) => r.id === m[1]);
    if (i < 0) return { status: 404, body: { error: "Archive record not found" } };
    const [rec] = plArchive.splice(i, 1);
    const now = nowIso();
    const task = {
      id: taskStore.newId(),
      userId: learnerId,
      title: rec.title,
      description: rec.description ?? null,
      status: "parking_lot",
      priority: rec.priority ?? "medium",
      departmentId: DEPT.ops,
      picUserId: null,
      dueDate: null,
      estimatedHours: null,
      previousStatus: null,
      currentStatus: null,
      parentTaskId: null,
      source: rec.source ?? null,
      closureDueDate: null,
      completedAt: null,
      remarks: null,
      odosContractId: null,
      createdAt: now,
      updatedAt: now,
    };
    taskStore.rows.unshift(task);
    return ok({ ok: true, task });
  });

  // ── Key value data (Strategic Goal Tracker, minutes, parameters) ─────────
  const kv = serverStore(seed);
  routes.get("/api/strategic-data", () => Object.fromEntries(kv));
  routes.add("GET", "/api/strategic-data/:key", (_req, m) => ok({ value: kv.get(decodeURIComponent(m[1])) ?? null }));
  routes.add("PUT", "/api/strategic-data/:key", (req, m) => {
    if (!req.body || !("value" in req.body)) return { status: 400, body: { error: "value is required" } };
    kv.set(decodeURIComponent(m[1]), structuredClone(req.body.value));
    return ok({ ok: true });
  });
  const snapshots = new Map<string, Record<string, Record<string, number>>>();
  routes.add("GET", "/api/progress-snapshots/:section", (_req, m) => ok(snapshots.get(m[1]) ?? {}));
  routes.add("PUT", "/api/progress-snapshots/:section", (req, m) => {
    const monthKey = String(req.body?.monthKey ?? "");
    const items = (req.body?.items ?? []) as { deptKey: string; progress: number }[];
    const section = snapshots.get(m[1]) ?? {};
    section[monthKey] = { ...(section[monthKey] ?? {}) };
    for (const it of items) section[monthKey][it.deptKey] = Math.round(it.progress);
    snapshots.set(m[1], section);
    return ok({ ok: true });
  });
  const apHistory: Json[] = [];
  routes.get("/api/ap-progress-history", () => apHistory);
  routes.add("GET", "/api/ap-progress-history/:rowId", (_req, m) => ok(apHistory.filter((h) => h.rowId === m[1])));
  routes.add("POST", "/api/ap-progress-history", (req) => {
    const entries = (req.body?.entries ?? []) as Json[];
    for (const e of entries) {
      apHistory.unshift({ ...e, id: apHistory.length + 1, changedBy: learnerId, changedByName: ctx.userName, changedAt: nowIso() });
    }
    return ok({ ok: true });
  });

  // ── Notifications ─────────────────────────────────────────────────────────
  const notes = notifications(learnerId);
  routes.get("/api/notifications", () => ({ notifications: notes }));
  routes.add("PATCH", "/api/notifications/read-all", () => {
    notes.forEach((n) => (n.read = true));
    return ok({ ok: true });
  });
  routes.add("PATCH", "/api/notifications/:id/read", (_req, m) => {
    const n = notes.find((x) => x.id === m[1]);
    if (n) n.read = true;
    return ok({ ok: true });
  });
  routes.add("POST", "/api/notifications", (req) => {
    const n: Json = { id: `tut-notif-new-${notes.length + 1}`, read: false, createdAt: nowIso(), taskId: null, ...(req.body ?? {}) };
    // Notifications for colleagues are accepted but not shown in the learner's bell.
    if (n.userId === learnerId) notes.unshift(n);
    return created({ notification: n });
  });
}
