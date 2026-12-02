import { Router, type IRouter, type Request, type Response } from "express";
import { db, roleAccessConfigTable, DEFAULT_ACCESS, ROLE_KEYS, ROLE_SECTIONS } from "@workspace/db";
import { getEffectiveRole } from "../lib/roles";

const router: IRouter = Router();

// GET /api/role-access — returns full access matrix, seeding defaults if missing
router.get("/role-access", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const rows = await db.select().from(roleAccessConfigTable);

  // Seed missing rows with defaults
  const existing = new Set(rows.map((r) => `${r.role}:${r.section}`));
  const toInsert: { role: string; section: string; enabled: boolean }[] = [];

  for (const role of ROLE_KEYS) {
    for (const section of ROLE_SECTIONS) {
      if (!existing.has(`${role}:${section}`)) {
        toInsert.push({ role, section, enabled: DEFAULT_ACCESS[role][section] });
      }
    }
  }

  if (toInsert.length > 0) {
    await db.insert(roleAccessConfigTable).values(toInsert).onConflictDoNothing();
    const fresh = await db.select().from(roleAccessConfigTable);
    res.json(buildMatrix(fresh));
    return;
  }

  res.json(buildMatrix(rows));
});

// PATCH /api/role-access — toggle a single role+section
router.patch("/role-access", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { role, section, enabled } = req.body ?? {};

  if (!ROLE_KEYS.includes(role) || !ROLE_SECTIONS.includes(section) || typeof enabled !== "boolean") {
    res.status(400).json({ error: "Invalid role, section, or enabled value" });
    return;
  }

  // Admins may adjust what Users can see. Only Super Admins can change the
  // Admin or Super Admin rows, so nobody can widen their own access.
  const requesterRole = await getEffectiveRole(req.user.id);
  const allowed =
    requesterRole === "super_admin" || (requesterRole === "admin" && role === "user");
  if (!allowed) {
    res.status(403).json({ error: "You don't have permission to change access for this role." });
    return;
  }

  await db
    .insert(roleAccessConfigTable)
    .values({ role, section, enabled })
    .onConflictDoUpdate({
      target: [roleAccessConfigTable.role, roleAccessConfigTable.section],
      set: { enabled },
    });

  res.json({ role, section, enabled });
});

function buildMatrix(rows: { role: string; section: string; enabled: boolean }[]) {
  const matrix: Record<string, Record<string, boolean>> = {};
  for (const role of ROLE_KEYS) {
    matrix[role] = {};
    for (const section of ROLE_SECTIONS) {
      matrix[role][section] = DEFAULT_ACCESS[role as keyof typeof DEFAULT_ACCESS][section as keyof typeof DEFAULT_ACCESS[keyof typeof DEFAULT_ACCESS]];
    }
  }
  for (const row of rows) {
    if (!matrix[row.role]) matrix[row.role] = {};
    matrix[row.role][row.section] = row.enabled;
  }
  return matrix;
}

export default router;
