import taskBulkRouter from "./task-bulk";
import { Router, type IRouter, type Request, type Response } from "express";
import { db, tasksTable, taskRemarksTable, usersTable } from "@workspace/db";
import { eq, and, desc, count, ne, isNotNull, sql } from "drizzle-orm";
import {
  CreateTaskBody,
  UpdateTaskBody,
  GetTaskResponse,
  ListTasksResponse,
  DeleteTaskResponse,
  GetTaskStatsResponse,
} from "@workspace/api-zod";
import { getEffectiveRole } from "../lib/roles";
import { deleteTaskWithSnapshot, listDeletedTasks, restoreDeletedTask } from "../lib/task-recycle";

const router: IRouter = Router();
router.use(taskBulkRouter);

router.get("/tasks/stats", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const rows = await db
    .select({
      status: tasksTable.status,
      priority: tasksTable.priority,
      cnt: count(),
    })
    .from(tasksTable)
    .groupBy(tasksTable.status, tasksTable.priority);

  let total = 0;
  let todo = 0;
  let in_progress = 0;
  let done = 0;
  let parking_lot = 0;
  let high_priority = 0;

  for (const row of rows) {
    total += Number(row.cnt);
    if (row.status === "todo") todo += Number(row.cnt);
    if (row.status === "in_progress") in_progress += Number(row.cnt);
    if (row.status === "done") done += Number(row.cnt);
    if (row.status === "parking_lot") parking_lot += Number(row.cnt);
    if (row.priority === "high") high_priority += Number(row.cnt);
  }

  res.json(GetTaskStatsResponse.parse({ total, todo, in_progress, done, parking_lot, high_priority }));
});

router.get("/tasks", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const tasks = await db
    .select()
    .from(tasksTable)
    .orderBy(desc(tasksTable.createdAt));

  res.json(ListTasksResponse.parse({ tasks }));
});

router.post("/tasks", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const userId = req.user.id;

  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const { title, description, status, priority, dueDate, estimatedHours, departmentId, picUserId, previousStatus, currentStatus, parentTaskId, source } = parsed.data;

  const [task] = await db
    .insert(tasksTable)
    .values({
      userId,
      title,
      description: description ?? null,
      status: status ?? "todo",
      priority: priority ?? "medium",
      dueDate: dueDate ? new Date(dueDate) : null,
      estimatedHours: estimatedHours ?? null,
      departmentId: departmentId ?? null,
      picUserId: picUserId ?? null,
      previousStatus: previousStatus ?? null,
      currentStatus: currentStatus ?? null,
      parentTaskId: parentTaskId ?? null,
      source: source ?? null,
    })
    .returning();

  res.status(201).json(GetTaskResponse.parse(task));
});

router.post("/tasks/master-closure", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  // Same rule as the Master Closure button, which only Admins see.
  const role = await getEffectiveRole(req.user.id);
  if (role !== "admin" && role !== "super_admin") {
    res.status(403).json({ error: "Only Admins and Super Admins can run Master Closure." });
    return;
  }

  // All three steps commit together or not at all, so a failure part way
  // never leaves tasks half rolled over.
  const updated = await db.transaction(async (tx) => {
    // 1. Archive completed tasks → status = "done", stamp completedAt
    const closureTime = new Date();
    const archived = await tx
      .update(tasksTable)
      .set({ status: "done", completedAt: closureTime, updatedAt: closureTime })
      .where(
        and(
          eq(tasksTable.currentStatus, "completed"),
          ne(tasksTable.status, "done"),
          ne(tasksTable.status, "parking_lot")
        )
      )
      .returning({ id: tasksTable.id });

    // 2. Roll non-completed tasks: currentStatus → previousStatus, currentStatus = null
    await tx
      .update(tasksTable)
      .set({
        previousStatus: sql`${tasksTable.currentStatus}`,
        currentStatus: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          ne(tasksTable.status, "done"),
          ne(tasksTable.status, "parking_lot"),
          isNotNull(tasksTable.currentStatus),
          ne(tasksTable.currentStatus, "completed"),
        )
      );

    // 3. Snapshot closureDueDate = dueDate for all remaining active tasks (reset baseline)
    await tx
      .update(tasksTable)
      .set({ closureDueDate: sql`${tasksTable.dueDate}` })
      .where(
        and(
          ne(tasksTable.status, "done"),
          ne(tasksTable.status, "parking_lot"),
        )
      );

    return archived;
  });

  res.json({ archived: updated.length });
});

router.get("/tasks/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const [task] = await db
    .select()
    .from(tasksTable)
    .where(eq(tasksTable.id, req.params.id));

  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  res.json(GetTaskResponse.parse(task));
});

router.patch("/tasks/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parsed = UpdateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.title !== undefined) updates.title = parsed.data.title;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;
  if ("dueDate" in parsed.data) updates.dueDate = parsed.data.dueDate ? new Date(parsed.data.dueDate as string) : null;
  if ("estimatedHours" in parsed.data) updates.estimatedHours = parsed.data.estimatedHours ?? null;
  if ("departmentId" in parsed.data) updates.departmentId = parsed.data.departmentId ?? null;
  if ("remarks" in parsed.data) updates.remarks = parsed.data.remarks ?? null;
  if ("picUserId" in parsed.data) updates.picUserId = parsed.data.picUserId ?? null;

  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if ("previousStatus" in parsed.data) updates.previousStatus = parsed.data.previousStatus ?? null;
  if ("currentStatus" in parsed.data) updates.currentStatus = parsed.data.currentStatus ?? null;

  const [task] = await db
    .update(tasksTable)
    .set(updates)
    .where(eq(tasksTable.id, req.params.id))
    .returning();

  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  res.json(GetTaskResponse.parse(task));
});

router.delete("/tasks/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  // Anyone signed in can delete, but a snapshot is kept for 30 days so an
  // Admin can restore it from Archive > Recently Deleted.
  const deleted = await deleteTaskWithSnapshot(String(req.params.id), req.user.id);

  if (!deleted) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  res.json(DeleteTaskResponse.parse({ success: true }));
});

// ── Recently deleted tasks ───────────────────────────────────────────────────

async function requireAdmin(req: Request, res: Response): Promise<boolean> {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  const role = await getEffectiveRole(req.user.id);
  if (role !== "admin" && role !== "super_admin") {
    res.status(403).json({ error: "Only Admins and Super Admins can see deleted tasks." });
    return false;
  }
  return true;
}

router.get("/deleted-tasks", async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  res.set("Cache-Control", "no-store");
  res.json({ deletedTasks: await listDeletedTasks() });
});

router.post("/deleted-tasks/:id/restore", async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  const result = await restoreDeletedTask(String(req.params.id), req.user!.id);
  if (result === "not_found") {
    res.status(404).json({ error: "This deleted task is no longer available to restore." });
    return;
  }
  if (result === "already_exists") {
    res.status(409).json({ error: "A task with this ID already exists." });
    return;
  }
  res.json({ ok: true });
});

// ── Task Remarks ──────────────────────────────────────────────────────────────

router.get("/tasks/:id/remarks", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const remarks = await db
    .select({
      id: taskRemarksTable.id,
      text: taskRemarksTable.text,
      createdAt: taskRemarksTable.createdAt,
      userId: taskRemarksTable.userId,
      userName: usersTable.firstName,
      userEmail: usersTable.email,
    })
    .from(taskRemarksTable)
    .leftJoin(usersTable, eq(taskRemarksTable.userId, usersTable.id))
    .where(eq(taskRemarksTable.taskId, req.params.id))
    .orderBy(desc(taskRemarksTable.createdAt));

  res.json(remarks);
});

router.post("/tasks/:id/remarks", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const text = (req.body?.text ?? "").trim();
  if (!text) {
    res.status(400).json({ error: "Remark text is required" });
    return;
  }

  const [remark] = await db
    .insert(taskRemarksTable)
    .values({ taskId: req.params.id, userId: req.user.id, text })
    .returning();

  // Keep task.remarks in sync with the latest remark for quick display
  await db
    .update(tasksTable)
    .set({ remarks: text })
    .where(eq(tasksTable.id, req.params.id));

  res.status(201).json(remark);
});

export default router;
