import { Router, type IRouter, type Request, type Response } from "express";
import { db, attendanceRecordsTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { randomUUID } from "crypto";

const router: IRouter = Router();

router.get("/attendance", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { source } = req.query as { source?: string };
  const query = db
    .select()
    .from(attendanceRecordsTable)
    .orderBy(desc(attendanceRecordsTable.recordedAt));
  const records = source
    ? await db.select().from(attendanceRecordsTable).where(eq(attendanceRecordsTable.source, source)).orderBy(desc(attendanceRecordsTable.recordedAt))
    : await query;
  res.json({ records });
});

router.post("/attendance", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { entries, source, sessionId: clientSessionId } = req.body as {
    entries: {
      userId: string;
      name: string;
      department: string | null;
      subDepartment: string | null;
      email: string | null;
      status: string;
    }[];
    source?: string;
    sessionId?: string;
  };

  if (!Array.isArray(entries) || entries.length === 0) {
    res.status(400).json({ error: "No entries provided" });
    return;
  }

  const sessionId = clientSessionId ?? randomUUID();
  const recordedAt = new Date();

  const rows = entries.map((e) => ({
    sessionId,
    recordedAt,
    userId: e.userId,
    name: e.name,
    department: e.department ?? null,
    subDepartment: e.subDepartment ?? null,
    email: e.email ?? null,
    status: e.status,
    source: source ?? null,
  }));

  await db.insert(attendanceRecordsTable).values(rows);
  res.json({ ok: true, sessionId, count: rows.length });
});

export default router;
