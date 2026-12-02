import { db, sessionsTable, userPermissionsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

export type Role = "super_admin" | "admin" | "user";

const RANK: Record<Role, number> = { user: 0, admin: 1, super_admin: 2 };

/**
 * A stored role normalized to one of the three known roles. Anything else,
 * including no role at all, is the lowest role: an account only gets admin
 * powers when an admin has explicitly given it that role.
 */
export function normalizeRole(role: string | null | undefined): Role {
  return role === "super_admin" || role === "admin" ? role : "user";
}

export function roleRank(role: Role): number {
  return RANK[role];
}

/**
 * The caller's role as the server enforces it. It comes from the database
 * only, never from the session copy, so a role change applies immediately
 * and a stale session cannot keep old powers. Disabled accounts have no
 * admin powers.
 */
export async function getEffectiveRole(userId: string): Promise<Role> {
  const [perm] = await db
    .select({ role: userPermissionsTable.role, isDisabled: userPermissionsTable.isDisabled })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, userId));
  if (!perm || perm.isDisabled) return "user";
  return normalizeRole(perm.role);
}

/**
 * Ends every signed in session that belongs to the user, including one where
 * they are impersonating someone else. A Super Admin who is only viewing as
 * this user keeps their own session.
 */
export async function revokeUserSessions(userId: string): Promise<number> {
  const deleted = await db
    .delete(sessionsTable)
    .where(
      sql`(${sessionsTable.sess} -> 'originalUser' ->> 'id' = ${userId})
        OR (${sessionsTable.sess} -> 'user' ->> 'id' = ${userId}
            AND ${sessionsTable.sess} -> 'originalUser' IS NULL)`,
    )
    .returning({ sid: sessionsTable.sid });
  return deleted.length;
}
