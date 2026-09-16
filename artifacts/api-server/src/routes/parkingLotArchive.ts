import { Router, type IRouter, type Request, type Response } from "express";
import { db, parkingLotArchiveTable, tasksTable, departmentsTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { randomUUID } from "crypto";

const router: IRouter = Router();

router.get("/parking-lot-archive", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { source } = req.query as { source?: string };
  const records = source
    ? await db.select().from(parkingLotArchiveTable).where(eq(parkingLotArchiveTable.source, source)).orderBy(desc(parkingLotArchiveTable.archivedAt))
    : await db.select().from(parkingLotArchiveTable).orderBy(desc(parkingLotArchiveTable.archivedAt));
  res.json({ records });
});

router.post("/parking-lot-archive", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { entries, source, sessionId: clientSessionId } = req.body as {
    entries: {
      taskId: string;
      title: string;
      description: string | null;
      requestedBy: string | null;
      priority: string | null;
      department: string | null;
      subDepartment: string | null;
      createdAt: string | null;
    }[];
    source?: string;
    sessionId?: string;
  };

  if (!Array.isArray(entries) || entries.length === 0) {
    res.status(400).json({ error: "No entries provided" });
    return;
  }

  const sessionId = clientSessionId ?? randomUUID();
  const archivedAt = new Date();

  const rows = entries.map((e) => ({
    sessionId,
    archivedAt,
    taskId: e.taskId,
    title: e.title,
    description: e.description ?? null,
    requestedBy: e.requestedBy ?? null,
    priority: e.priority ?? null,
    department: e.department ?? null,
    subDepartment: e.subDepartment ?? null,
    createdAt: e.createdAt ? new Date(e.createdAt) : null,
    source: source ?? null,
  }));

  await db.insert(parkingLotArchiveTable).values(rows);
  res.json({ ok: true, sessionId, count: rows.length });
});

router.post("/parking-lot-archive/:id/revert", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const [record] = await db
    .select()
    .from(parkingLotArchiveTable)
    .where(eq(parkingLotArchiveTable.id, req.params.id));

  if (!record) {
    res.status(404).json({ error: "Archive record not found" });
    return;
  }

  let departmentId: string | null = null;
  if (record.department) {
    const allDepts = await db.select().from(departmentsTable);
    const parentDept = allDepts.find(
      (d) => !d.parentId && d.name.toLowerCase() === record.department!.toLowerCase()
    );
    if (parentDept) {
      departmentId = parentDept.id;
      if (record.subDepartment) {
        const subDept = allDepts.find(
          (d) => d.parentId === parentDept.id && d.name.toLowerCase() === record.subDepartment!.toLowerCase()
        );
        if (subDept) departmentId = subDept.id;
      }
    }
  }

  const [task] = await db
    .insert(tasksTable)
    .values({
      userId: req.user.id,
      title: record.title,
      description: record.description ?? null,
      status: "parking_lot",
      priority: (record.priority as "low" | "medium" | "high") ?? "medium",
      departmentId,
      source: "meeting_tracker",
    })
    .returning();

  await db.delete(parkingLotArchiveTable).where(eq(parkingLotArchiveTable.id, record.id));

  res.json({ ok: true, task });
});

export default router;
