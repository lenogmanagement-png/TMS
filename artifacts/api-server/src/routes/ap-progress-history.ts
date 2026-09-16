import { Router, type IRouter, type Request, type Response } from "express";
import { db, apProgressHistoryTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";

const router: IRouter = Router();

type Entry = { rowId: string; apId: string; oldProgress: number; newProgress: number };

function isValidEntry(e: unknown): e is Entry {
  if (!e || typeof e !== "object") return false;
  const r = e as Record<string, unknown>;
  return (
    typeof r.rowId === "string" && r.rowId.length > 0 &&
    typeof r.apId === "string" && r.apId.length > 0 &&
    typeof r.oldProgress === "number" &&
    typeof r.newProgress === "number"
  );
}

// POST /api/ap-progress-history — appends one or more immutable audit rows.
// body: { entries: [{ rowId, apId, oldProgress, newProgress }] }
router.post("/ap-progress-history", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { entries } = req.body as { entries?: unknown[] };
  if (!Array.isArray(entries) || entries.length === 0) {
    res.status(400).json({ error: "entries[] is required" });
    return;
  }
  const valid = entries.filter(isValidEntry);
  if (valid.length === 0) {
    res.status(400).json({ error: "No valid entries" });
    return;
  }

  const changedBy = req.user.id;
  const changedByName =
    [req.user.firstName, req.user.lastName].filter(Boolean).join(" ").trim() ||
    req.user.email ||
    null;

  await db.insert(apProgressHistoryTable).values(
    valid.map((e) => ({
      rowId: e.rowId,
      apId: e.apId,
      oldProgress: Math.max(0, Math.min(100, Math.round(e.oldProgress))),
      newProgress: Math.max(0, Math.min(100, Math.round(e.newProgress))),
      changedBy,
      changedByName,
    })),
  );

  res.json({ ok: true });
});

// GET /api/ap-progress-history — returns the full audit trail across all AP rows, oldest first.
// Used by the client to reconstruct historical progress values for month-end snapshots.
router.get("/ap-progress-history", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const rows = await db
    .select()
    .from(apProgressHistoryTable)
    .orderBy(apProgressHistoryTable.changedAt);
  res.json(rows);
});

// GET /api/ap-progress-history/:rowId — returns audit history for one AP row, newest first.
router.get("/ap-progress-history/:rowId", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { rowId } = req.params as { rowId: string };
  const rows = await db
    .select()
    .from(apProgressHistoryTable)
    .where(eq(apProgressHistoryTable.rowId, rowId))
    .orderBy(desc(apProgressHistoryTable.changedAt));
  res.json(rows);
});

export default router;
