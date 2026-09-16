import { Router, type IRouter, type Request, type Response } from "express";
import { db } from "@workspace/db";
import { strategicDataTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router: IRouter = Router();

router.get("/strategic-data", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const rows = await db.select().from(strategicDataTable);
  const result: Record<string, unknown> = {};
  for (const row of rows) {
    result[row.key] = row.value;
  }
  res.json(result);
});

router.get("/strategic-data/:key", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { key } = req.params as { key: string };
  const [row] = await db.select().from(strategicDataTable).where(eq(strategicDataTable.key, key));
  res.json({ value: row?.value ?? null });
});

router.put("/strategic-data/:key", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { key } = req.params as { key: string };
  const { value } = req.body as { value: unknown };
  if (value === undefined) {
    res.status(400).json({ error: "value is required" });
    return;
  }
  await db
    .insert(strategicDataTable)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: strategicDataTable.key,
      set: { value, updatedAt: new Date() },
    });
  res.json({ ok: true });
});

export default router;
