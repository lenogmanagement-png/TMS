import { Router, type IRouter, type Request, type Response } from "express";
import { db, progressSnapshotsTable, PROGRESS_SNAPSHOT_SECTIONS } from "@workspace/db";
import { and, eq } from "drizzle-orm";

const router: IRouter = Router();

function isValidSection(section: string): section is (typeof PROGRESS_SNAPSHOT_SECTIONS)[number] {
  return (PROGRESS_SNAPSHOT_SECTIONS as readonly string[]).includes(section);
}

// GET /api/progress-snapshots/:section — returns { [monthKey]: { [deptKey]: progress } }
router.get("/progress-snapshots/:section", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { section } = req.params as { section: string };
  if (!isValidSection(section)) {
    res.status(400).json({ error: "Invalid section" });
    return;
  }
  const rows = await db.select().from(progressSnapshotsTable).where(eq(progressSnapshotsTable.section, section));
  const result: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    if (!result[row.monthKey]) result[row.monthKey] = {};
    result[row.monthKey]![row.deptKey] = row.progress;
  }
  res.json(result);
});

// PUT /api/progress-snapshots/:section — upserts the current month's progress per department
// body: { monthKey: "YYYY-MM", items: [{ deptKey: string, progress: number }] }
router.put("/progress-snapshots/:section", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { section } = req.params as { section: string };
  if (!isValidSection(section)) {
    res.status(400).json({ error: "Invalid section" });
    return;
  }
  const { monthKey, items } = req.body as { monthKey?: string; items?: { deptKey: string; progress: number }[] };
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey) || !Array.isArray(items)) {
    res.status(400).json({ error: "monthKey (YYYY-MM) and items are required" });
    return;
  }

  for (const item of items) {
    if (!item.deptKey || typeof item.progress !== "number") continue;
    const progress = Math.max(0, Math.min(100, Math.round(item.progress)));
    await db
      .insert(progressSnapshotsTable)
      .values({ section, deptKey: item.deptKey, monthKey, progress, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [progressSnapshotsTable.section, progressSnapshotsTable.deptKey, progressSnapshotsTable.monthKey],
        set: { progress, updatedAt: new Date() },
      });
  }

  res.json({ ok: true });
});

export default router;
