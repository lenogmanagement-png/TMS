import { Router } from "express";
import { db } from "@workspace/db";
import { accessRequestsTable, userPermissionsTable, usersTable, departmentsTable } from "@workspace/db/schema";
import { eq, and } from "drizzle-orm";

const router = Router();

function requireAuth(req: any, res: any, next: any) {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  next();
}

async function requireAdmin(req: any, res: any, next: any) {
  try {
    const [perm] = await db
      .select({ role: userPermissionsTable.role })
      .from(userPermissionsTable)
      .where(eq(userPermissionsTable.userId, req.user.id));
    const role = perm?.role ?? req.user?.role ?? null;
    if (role !== "super_admin" && role !== "admin") {
      return res.status(403).json({ error: "Forbidden" });
    }
    next();
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
}

async function getAdminDeptScope(userId: string): Promise<string | null> {
  const [perm] = await db
    .select({ parentDeptId: userPermissionsTable.parentDeptId, isMasterDepartment: userPermissionsTable.isMasterDepartment })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, userId));
  // isMasterDepartment grants tab access; scope is still their own parentDeptId
  return perm?.parentDeptId ?? null;
}

async function isAuthorizedForRequest(
  adminDeptId: string | null,
  requestedDeptId: string | null,
): Promise<boolean> {
  if (adminDeptId === null) return true;
  if (!requestedDeptId) return false;
  if (requestedDeptId === adminDeptId) return true;
  const [dept] = await db
    .select({ parentId: departmentsTable.parentId })
    .from(departmentsTable)
    .where(eq(departmentsTable.id, requestedDeptId));
  return dept?.parentId === adminDeptId;
}

router.get("/access-requests/mine", requireAuth, async (req: any, res) => {
  try {
    const userId = req.user.id;
    const rows = await db
      .select()
      .from(accessRequestsTable)
      .where(eq(accessRequestsTable.userId, userId))
      .orderBy(accessRequestsTable.createdAt);

    const latest = rows[rows.length - 1] ?? null;
    res.json({ request: latest });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/access-requests", requireAuth, async (req: any, res) => {
  try {
    const userId = req.user.id;
    const { requestedDeptId, requestedSubDeptId } = req.body as {
      requestedDeptId?: string;
      requestedSubDeptId?: string;
    };

    if (!requestedDeptId) {
      return res.status(400).json({ error: "requestedDeptId is required" });
    }

    const existing = await db
      .select()
      .from(accessRequestsTable)
      .where(and(eq(accessRequestsTable.userId, userId), eq(accessRequestsTable.status, "pending")));

    if (existing.length > 0) {
      return res.status(409).json({ error: "You already have a pending access request" });
    }

    const [row] = await db
      .insert(accessRequestsTable)
      .values({
        userId,
        requestedDeptId: requestedDeptId || null,
        requestedSubDeptId: requestedSubDeptId || null,
        status: "pending",
      })
      .returning();

    res.status(201).json({ request: row });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/access-requests", requireAuth, requireAdmin, async (req: any, res) => {
  try {
    const adminDeptId = await getAdminDeptScope(req.user.id);

    const rows = await db
      .select({
        id: accessRequestsTable.id,
        userId: accessRequestsTable.userId,
        requestedDeptId: accessRequestsTable.requestedDeptId,
        requestedSubDeptId: accessRequestsTable.requestedSubDeptId,
        status: accessRequestsTable.status,
        createdAt: accessRequestsTable.createdAt,
        email: usersTable.email,
        firstName: usersTable.firstName,
        lastName: usersTable.lastName,
        profileImageUrl: usersTable.profileImageUrl,
      })
      .from(accessRequestsTable)
      .leftJoin(usersTable, eq(accessRequestsTable.userId, usersTable.id))
      .orderBy(accessRequestsTable.createdAt);

    if (adminDeptId === null) {
      return res.json({ requests: rows });
    }

    const allDepts = await db.select({ id: departmentsTable.id, parentId: departmentsTable.parentId }).from(departmentsTable);
    const authorizedDeptIds = new Set(
      allDepts
        .filter((d) => d.id === adminDeptId || d.parentId === adminDeptId)
        .map((d) => d.id),
    );

    const filtered = rows.filter((r) => r.requestedDeptId && authorizedDeptIds.has(r.requestedDeptId));
    res.json({ requests: filtered });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/access-requests/:id/approve", requireAuth, requireAdmin, async (req: any, res) => {
  try {
    const { id } = req.params;
    const adminDeptId = await getAdminDeptScope(req.user.id);

    const [request] = await db
      .select()
      .from(accessRequestsTable)
      .where(eq(accessRequestsTable.id, id));

    if (!request) return res.status(404).json({ error: "Request not found" });
    if (request.status !== "pending") return res.status(409).json({ error: "Request is not pending" });

    const authorized = await isAuthorizedForRequest(adminDeptId, request.requestedDeptId);
    if (!authorized) return res.status(403).json({ error: "You are not authorized to approve requests for this department" });

    await db
      .update(accessRequestsTable)
      .set({ status: "approved" })
      .where(eq(accessRequestsTable.id, id));

    await db
      .insert(userPermissionsTable)
      .values({
        userId: request.userId,
        canCreate: false,
        parentDeptId: request.requestedDeptId ?? null,
        subDeptId: request.requestedSubDeptId ?? null,
        role: "user",
        isDisabled: false,
      })
      .onConflictDoUpdate({
        target: userPermissionsTable.userId,
        set: {
          parentDeptId: request.requestedDeptId ?? null,
          subDeptId: request.requestedSubDeptId ?? null,
          role: "user",
          isDisabled: false,
        },
      });

    // Unblocks accounts still marked pending (no-op for everyone else).
    await db
      .update(usersTable)
      .set({ approvalStatus: "approved" })
      .where(eq(usersTable.id, request.userId));

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/access-requests/:id/reject", requireAuth, requireAdmin, async (req: any, res) => {
  try {
    const { id } = req.params;
    const adminDeptId = await getAdminDeptScope(req.user.id);

    const [request] = await db
      .select()
      .from(accessRequestsTable)
      .where(eq(accessRequestsTable.id, id));

    if (!request) return res.status(404).json({ error: "Request not found" });
    if (request.status !== "pending") return res.status(409).json({ error: "Request is not pending" });

    const authorized = await isAuthorizedForRequest(adminDeptId, request.requestedDeptId);
    if (!authorized) return res.status(403).json({ error: "You are not authorized to reject requests for this department" });

    await db
      .update(accessRequestsTable)
      .set({ status: "rejected" })
      .where(eq(accessRequestsTable.id, id));

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
