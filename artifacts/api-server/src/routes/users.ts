import { Router, type IRouter, type Request, type Response } from "express";
import { db, usersTable, userPermissionsTable } from "@workspace/db";
import { asc, eq, notLike } from "drizzle-orm";
import { sessionsTable } from "@workspace/db";
import { clearSession, getSessionId, getSession, updateSession } from "../lib/auth";

const router: IRouter = Router();

router.get("/users", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const users = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      profileImageUrl: usersTable.profileImageUrl,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .where(notLike(usersTable.email, "%@deleted.invalid"))
    .orderBy(asc(usersTable.createdAt));

  res.json({ users });
});

router.get("/users/permissions", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const rows = await db.select().from(userPermissionsTable);
  const permissions: Record<string, {
    canCreate: boolean;
    parentDeptId: string | null;
    subDeptId: string | null;
    role: string | null;
    isDisabled: boolean;
    isMasterDepartment: boolean;
    secondaryDeptId: string | null;
  }> = {};
  for (const row of rows) {
    permissions[row.userId] = {
      canCreate: row.canCreate,
      parentDeptId: row.parentDeptId ?? null,
      subDeptId: row.subDeptId ?? null,
      role: row.role ?? null,
      isDisabled: row.isDisabled ?? false,
      isMasterDepartment: row.isMasterDepartment ?? false,
      secondaryDeptId: row.secondaryDeptId ?? null,
    };
  }

  res.json({ permissions });
});

// ── Impersonation ──────────────────────────────────────────────────────────

router.get("/users/impersonation-status", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  if (!sid) { res.json({ isImpersonating: false, originalUser: null }); return; }
  const session = await getSession(sid);
  if (!session?.originalUser) { res.json({ isImpersonating: false, originalUser: null }); return; }
  res.json({ isImpersonating: true, originalUser: session.originalUser });
});

router.post("/users/impersonation-start/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const sid = getSessionId(req);
  if (!sid) { res.status(401).json({ error: "No session" }); return; }
  const session = await getSession(sid);
  if (!session) { res.status(401).json({ error: "Session not found" }); return; }

  const [callerPerm] = await db
    .select({ role: userPermissionsTable.role })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, req.user.id));
  const callerRole = callerPerm?.role ?? req.user.role ?? null;

  if (callerRole !== "super_admin") {
    res.status(403).json({ error: "Only Super Admins can impersonate users" });
    return;
  }

  const targetId = req.params.id;
  if (targetId === req.user.id) { res.status(400).json({ error: "Cannot impersonate yourself" }); return; }

  const [targetUser] = await db
    .select({ id: usersTable.id, email: usersTable.email, firstName: usersTable.firstName, lastName: usersTable.lastName, profileImageUrl: usersTable.profileImageUrl })
    .from(usersTable)
    .where(eq(usersTable.id, targetId));

  if (!targetUser) { res.status(404).json({ error: "User not found" }); return; }

  const [targetPerm] = await db
    .select({ role: userPermissionsTable.role, parentDeptId: userPermissionsTable.parentDeptId, subDeptId: userPermissionsTable.subDeptId, isMasterDepartment: userPermissionsTable.isMasterDepartment })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, targetId));

  const updatedSession = {
    ...session,
    originalUser: session.originalUser ?? session.user,
    user: {
      id: targetUser.id,
      email: targetUser.email,
      firstName: targetUser.firstName,
      lastName: targetUser.lastName,
      profileImageUrl: targetUser.profileImageUrl,
      role: targetPerm?.role ?? "user",
      parentDeptId: targetPerm?.parentDeptId ?? null,
      subDeptId: targetPerm?.subDeptId ?? null,
      isMasterDepartment: targetPerm?.isMasterDepartment ?? false,
    },
  };

  await updateSession(sid, updatedSession);
  res.json({ ok: true });
});

router.post("/users/impersonation-stop", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  if (!sid) { res.status(401).json({ error: "No session" }); return; }
  const session = await getSession(sid);
  if (!session) { res.status(401).json({ error: "Session not found" }); return; }
  if (!session.originalUser) { res.status(400).json({ error: "Not currently impersonating" }); return; }

  const { originalUser, ...rest } = session;
  await updateSession(sid, { ...rest, user: originalUser });
  res.json({ ok: true });
});

router.put("/users/:id/permissions", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const userId = req.params.id;
  const { canCreate, parentDeptId, subDeptId, role, isMasterDepartment, secondaryDeptId } = req.body;

  // Look up the requesting user's role
  const [requesterPerm] = await db
    .select({ role: userPermissionsTable.role })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, req.user.id));
  const requesterRole = requesterPerm?.role ?? req.user.role ?? null;

  // Role-based protection: look up target's current role once for both checks
  if (requesterRole === "user" || requesterRole === "admin") {
    const [targetPerm] = await db
      .select({ role: userPermissionsTable.role })
      .from(userPermissionsTable)
      .where(eq(userPermissionsTable.userId, userId));
    const targetRole = targetPerm?.role ?? null;

    // Users cannot modify Super Admin or Admin accounts
    if (requesterRole === "user" && (targetRole === "super_admin" || targetRole === "admin")) {
      res.status(403).json({ error: "You don't have permission to modify Super Admin or Admin accounts." });
      return;
    }
    // Admins cannot modify Super Admin accounts
    if (requesterRole === "admin" && targetRole === "super_admin") {
      res.status(403).json({ error: "You don't have permission to modify Super Admin accounts." });
      return;
    }
  }

  const permValues = {
    canCreate: canCreate ?? false,
    parentDeptId: parentDeptId !== undefined ? (parentDeptId || null) : null,
    subDeptId: subDeptId !== undefined ? (subDeptId || null) : null,
    role: role !== undefined ? (role || null) : null,
    isMasterDepartment: isMasterDepartment === true,
    secondaryDeptId: secondaryDeptId !== undefined ? (secondaryDeptId || null) : null,
  };

  const updated = await db
    .update(userPermissionsTable)
    .set(permValues)
    .where(eq(userPermissionsTable.userId, userId))
    .returning({ userId: userPermissionsTable.userId });

  if (updated.length === 0) {
    await db.insert(userPermissionsTable).values({ userId, ...permValues });
  }

  res.json({ ok: true });
});

router.put("/users/:id/disable", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const userId = req.params.id;
  const { isDisabled } = req.body;

  if (userId === req.user.id) {
    res.status(400).json({ error: "You cannot disable your own account." });
    return;
  }

  // Look up requester's role
  const [requesterPerm] = await db
    .select({ role: userPermissionsTable.role })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, req.user.id));
  const requesterRole = requesterPerm?.role ?? req.user.role ?? null;

  // Role-based protection
  if (requesterRole === "user" || requesterRole === "admin") {
    const [targetPerm] = await db
      .select({ role: userPermissionsTable.role })
      .from(userPermissionsTable)
      .where(eq(userPermissionsTable.userId, userId));
    const targetRole = targetPerm?.role ?? null;

    if (requesterRole === "user" && (targetRole === "super_admin" || targetRole === "admin")) {
      res.status(403).json({ error: "You don't have permission to disable Super Admin or Admin accounts." });
      return;
    }
    if (requesterRole === "admin" && targetRole === "super_admin") {
      res.status(403).json({ error: "You don't have permission to disable Super Admin accounts." });
      return;
    }
  }

  await db
    .insert(userPermissionsTable)
    .values({ userId, canCreate: false, isDisabled: isDisabled ?? false })
    .onConflictDoUpdate({
      target: userPermissionsTable.userId,
      set: { isDisabled: isDisabled ?? false },
    });

  res.json({ ok: true });
});

router.patch("/users/me", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { firstName, lastName } = req.body as { firstName?: string; lastName?: string };

  const trimmed = {
    ...(typeof firstName === "string" ? { firstName: firstName.trim() || null } : {}),
    ...(typeof lastName === "string" ? { lastName: lastName.trim() || null } : {}),
  };

  if (Object.keys(trimmed).length === 0) {
    res.status(400).json({ error: "No fields to update" });
    return;
  }

  await db.update(usersTable).set(trimmed).where(eq(usersTable.id, req.user.id));

  // Refresh the session so the next /api/auth/user call returns updated values
  const sid = getSessionId(req);
  if (sid) {
    const session = await getSession(sid);
    if (session) {
      await updateSession(sid, {
        ...session,
        user: {
          ...session.user,
          ...trimmed,
        },
      });
    }
  }

  res.json({ ok: true });
});

router.patch("/users/me/avatar", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { objectPath } = req.body as { objectPath?: string };

  if (typeof objectPath !== "string" || !objectPath.startsWith("/objects/")) {
    res.status(400).json({ error: "Invalid objectPath" });
    return;
  }

  // Store the serving URL (the client fetches it via /api/storage<objectPath>)
  const profileImageUrl = `/api/storage${objectPath}`;

  await db
    .update(usersTable)
    .set({ profileImageUrl })
    .where(eq(usersTable.id, req.user.id));

  // Refresh session so the header avatar updates immediately
  const sid = getSessionId(req);
  if (sid) {
    const session = await getSession(sid);
    if (session) {
      await updateSession(sid, {
        ...session,
        user: { ...session.user, profileImageUrl },
      });
    }
  }

  res.json({ ok: true, profileImageUrl });
});

router.delete("/users/me", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const userId = req.user.id;

  // Anonymize personal data so the user can no longer log in,
  // but keep the user row so task data (which references this id) is preserved.
  const deletedEmail = `deleted_${userId}@deleted.invalid`;
  await db
    .update(usersTable)
    .set({
      email: deletedEmail,
      firstName: null,
      lastName: null,
      profileImageUrl: null,
      passwordHash: null,
    })
    .where(eq(usersTable.id, userId));

  // Remove permissions row (access control is no longer relevant)
  await db.delete(userPermissionsTable).where(eq(userPermissionsTable.userId, userId));

  // Invalidate all sessions belonging to this user
  const allSessions = await db.select().from(sessionsTable);
  const userSessionIds = allSessions
    .filter((s) => {
      try {
        const sess = typeof s.sess === "string" ? JSON.parse(s.sess) : s.sess;
        return (sess as { user?: { id?: string } })?.user?.id === userId;
      } catch {
        return false;
      }
    })
    .map((s) => s.sid);

  for (const sid of userSessionIds) {
    await db.delete(sessionsTable).where(eq(sessionsTable.sid, sid));
  }

  // Clear the current session cookie using the app's own session helpers
  const currentSid = getSessionId(req);
  await clearSession(res, currentSid);

  res.json({ ok: true });
});

export default router;
