import { Router, type IRouter, type Request, type Response } from "express";
import { db, departmentsTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";

const router: IRouter = Router();

router.get("/departments", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const departments = await db
    .select()
    .from(departmentsTable)
    .orderBy(asc(departmentsTable.name));

  res.json({ departments });
});

router.post("/departments", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const userId = req.user.id;

  const { name, description, dctAbbreviation, parentId, isAllDepartment } = req.body;
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    res.status(400).json({ error: "Name is required" });
    return;
  }

  if (parentId) {
    const [parent] = await db
      .select({ id: departmentsTable.id })
      .from(departmentsTable)
      .where(eq(departmentsTable.id, parentId));
    if (!parent) {
      res.status(400).json({ error: "Parent department not found" });
      return;
    }
  }

  const [department] = await db
    .insert(departmentsTable)
    .values({
      userId,
      name: name.trim(),
      description: description?.trim() || null,
      dctAbbreviation: dctAbbreviation?.trim().toUpperCase() || null,
      parentId: parentId || null,
      isAllDepartment: isAllDepartment === true,
    })
    .returning();

  res.status(201).json({ department });
});

router.get("/departments/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { id } = req.params;

  const [department] = await db
    .select()
    .from(departmentsTable)
    .where(eq(departmentsTable.id, id));

  if (!department) {
    res.status(404).json({ error: "Department not found" });
    return;
  }

  res.json({ department });
});

router.patch("/departments/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { id } = req.params;

  const [existing] = await db
    .select({ id: departmentsTable.id })
    .from(departmentsTable)
    .where(eq(departmentsTable.id, id));

  if (!existing) {
    res.status(404).json({ error: "Department not found" });
    return;
  }

  const updates: Partial<typeof departmentsTable.$inferInsert> = {};
  if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
  if (req.body.description !== undefined) updates.description = req.body.description?.trim() || null;
  if (req.body.dctAbbreviation !== undefined) updates.dctAbbreviation = req.body.dctAbbreviation?.trim().toUpperCase() || null;
  if (req.body.isAllDepartment !== undefined) updates.isAllDepartment = req.body.isAllDepartment === true;
  if (req.body.parentId !== undefined) {
    if (req.body.parentId === null) {
      updates.parentId = null;
    } else {
      if (req.body.parentId === id) {
        res.status(400).json({ error: "A department cannot be its own parent" });
        return;
      }
      const [parent] = await db
        .select({ id: departmentsTable.id })
        .from(departmentsTable)
        .where(eq(departmentsTable.id, req.body.parentId));
      if (!parent) {
        res.status(400).json({ error: "Parent department not found" });
        return;
      }
      updates.parentId = req.body.parentId;
    }
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "No fields to update" });
    return;
  }

  const [department] = await db
    .update(departmentsTable)
    .set(updates)
    .where(eq(departmentsTable.id, id))
    .returning();

  res.json({ department });
});

router.delete("/departments/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { id } = req.params;

  const [existing] = await db
    .select({ id: departmentsTable.id })
    .from(departmentsTable)
    .where(eq(departmentsTable.id, id));

  if (!existing) {
    res.status(404).json({ error: "Department not found" });
    return;
  }

  await db
    .delete(departmentsTable)
    .where(eq(departmentsTable.id, id));

  res.json({ success: true });
});

export default router;
