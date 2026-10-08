import { Router, type IRouter, type Request, type Response } from "express";
import { db, usersTable, userPermissionsTable } from "@workspace/db";
import { GetCurrentAuthUserResponse } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import { createSession, SESSION_COOKIE, type SessionData } from "../lib/auth";
import { DEV_SESSION_TTL, getDevLoginCodeHash, matchesDevLoginCode } from "../lib/dev-login";

const ATTEMPT_WINDOW = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const DEV_USER_ID = "dev-login";

async function startDeveloperSession(codeHash: string) {
  const user = await db.transaction(async (tx) => {
    const [developer] = await tx
      .insert(usersTable)
      .values({ id: DEV_USER_ID, firstName: "Developer", approvalStatus: "approved" })
      .onConflictDoNothing({ target: usersTable.id })
      .returning();

    const [existing] = developer ? [developer] : await tx
      .select().from(usersTable).where(eq(usersTable.id, DEV_USER_ID));

    const [permission] = await tx.select().from(userPermissionsTable)
      .where(eq(userPermissionsTable.userId, DEV_USER_ID));
    if (permission?.isDisabled || existing.approvalStatus !== "approved") return null;

    await tx.insert(userPermissionsTable)
      .values({ userId: DEV_USER_ID, role: "super_admin", canCreate: true, isMasterDepartment: true })
      .onConflictDoUpdate({
        target: userPermissionsTable.userId,
        set: { role: "super_admin", canCreate: true, isMasterDepartment: true },
      });

    return {
      id: existing.id,
      email: existing.email ?? null,
      firstName: existing.firstName ?? null,
      lastName: existing.lastName ?? null,
      profileImageUrl: existing.profileImageUrl ?? null,
      role: "super_admin",
      parentDeptId: permission?.parentDeptId ?? null,
      subDeptId: permission?.subDeptId ?? null,
      isMasterDepartment: true,
    };
  });
  if (!user) return null;

  const session: SessionData = {
    user,
    access_token: "",
    expires_at: Math.floor((Date.now() + DEV_SESSION_TTL) / 1000),
    devLoginCodeHash: codeHash,
  };
  return { user, sid: await createSession(session, DEV_SESSION_TTL) };
}

// Each router has its own bounded attempt window. Session creation is injectable
// so request handling can be checked without touching application data.
export function createDevAuthRouter(startSession = startDeveloperSession): IRouter {
  const router: IRouter = Router();
  const attempts = new Map<string, { count: number; expiresAt: number }>();

  router.get("/auth/dev-login/status", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ enabled: getDevLoginCodeHash() !== null });
  });

  router.post("/auth/dev-login", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const codeHash = getDevLoginCodeHash();
    if (!codeHash) {
      res.status(503).json({ error: "Developer login is not configured yet. Add DEV_LOGIN_CODE in Secrets and restart the app." });
      return;
    }

    // JSON-only submissions prevent cross-origin HTML forms from logging a
    // visitor into the shared developer account.
    if (!req.is("application/json")) {
      res.status(415).json({ error: "Submit the developer code as JSON." });
      return;
    }

    const now = Date.now();
    for (const [key, attempt] of attempts) {
      if (attempt.expiresAt <= now) attempts.delete(key);
    }
    const client = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const attempt = attempts.get(client) ?? { count: 0, expiresAt: now + ATTEMPT_WINDOW };
    if (attempt.count >= MAX_ATTEMPTS || (!attempts.has(client) && attempts.size >= 10_000)) {
      res.setHeader("Retry-After", Math.max(1, Math.ceil((attempt.expiresAt - now) / 1000)));
      res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
      return;
    }

    const code = req.body?.code;
    if (typeof code !== "string" || code.length === 0 || code.length > 4096) {
      attempt.count += 1;
      attempts.set(client, attempt);
      res.status(400).json({ error: "Enter your developer login code." });
      return;
    }
    if (!matchesDevLoginCode(code, codeHash)) {
      attempt.count += 1;
      attempts.set(client, attempt);
      res.status(401).json({ error: "Invalid developer login code." });
      return;
    }

    const result = await startSession(codeHash);
    if (!result) {
      res.status(403).json({ error: "The developer account is disabled. Please contact an administrator." });
      return;
    }
    attempts.delete(client);

    res.cookie(SESSION_COOKIE, result.sid, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production" || req.secure || req.get("x-forwarded-proto") === "https",
      sameSite: "lax",
      path: "/",
      maxAge: DEV_SESSION_TTL,
    });
    res.json(GetCurrentAuthUserResponse.parse({ user: result.user }));
  });

  return router;
}

export default createDevAuthRouter();
