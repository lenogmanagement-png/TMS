import type { Request, Response } from "express";
import { db, departmentsTable, tasksTable, userPermissionsTable, usersTable } from "@workspace/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

// Lenog → TMS: one person's open tasks, shown on the Lenog Portal home page.
// GET /api/lenog-integration/v1/people/:lenogSub/open-tasks[?email=]
// Called by Lenog itself (never relayed for another system); auth and the htu/jti
// binding are checked in ./lenog-integration.ts before this runs.
//
// Same rules as the daily due-task popup (ticket #73) and the Workload Tracker:
// the person is the PIC, or the task is a subtask with no PIC whose parent's PIC is
// the person. Creators are not assignees. Done, completed and parking lot are excluded.
// Fields are an explicit allowlist: no descriptions, remarks or other people.

export const OPEN_TASKS_LIMIT = 50;
const MAX_SUB_LENGTH = 128;
const MAX_EMAIL_LENGTH = 320;

type Match = { id: string } | null;

// Lenog ID first; else an email match that is not linked to any Lenog account yet
// (the same rule TMS uses when someone first signs in through Lenog).
async function findPerson(lenogSub: string, email: string | undefined): Promise<Match> {
  const [bySub] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.lenogSub, lenogSub));
  if (bySub) return bySub;
  if (!email) return null;
  const [byEmail] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(and(sql`lower(${usersTable.email}) = ${email}`, isNull(usersTable.lenogSub)));
  return byEmail ?? null;
}

async function isDisabled(userId: string): Promise<boolean> {
  const [perm] = await db
    .select({ isDisabled: userPermissionsTable.isDisabled })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, userId));
  return perm?.isDisabled === true;
}

const parent = alias(tasksTable, "parent_task");

export async function openTasks(req: Request, res: Response) {
  const lenogSub = String(req.params.lenogSub ?? "");
  const rawEmail = req.query.email;
  if (!lenogSub || lenogSub.length > MAX_SUB_LENGTH || (rawEmail !== undefined && typeof rawEmail !== "string")) {
    res.status(400).json({ error: "invalid_request" });
    return;
  }
  const email = typeof rawEmail === "string" && rawEmail.trim() ? rawEmail.trim().toLowerCase() : undefined;
  if (email && email.length > MAX_EMAIL_LENGTH) {
    res.status(400).json({ error: "invalid_request" });
    return;
  }

  const person = await findPerson(lenogSub, email);
  if (!person || (await isDisabled(person.id))) {
    res.json({ linked: false, total: 0, items: [] });
    return;
  }

  const assigned = sql`(${tasksTable.picUserId} = ${person.id} OR (${tasksTable.picUserId} IS NULL AND ${parent.picUserId} = ${person.id}))`;
  const open = sql`${tasksTable.status} NOT IN ('done', 'parking_lot') AND ${tasksTable.currentStatus} IS DISTINCT FROM 'completed'`;
  const where = and(assigned, open);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: tasksTable.id,
        title: tasksTable.title,
        status: tasksTable.status,
        currentStatus: tasksTable.currentStatus,
        priority: tasksTable.priority,
        dueDate: tasksTable.dueDate,
        departmentName: departmentsTable.name,
        parentTitle: parent.title,
        updatedAt: tasksTable.updatedAt,
      })
      .from(tasksTable)
      .leftJoin(parent, eq(parent.id, tasksTable.parentTaskId))
      .leftJoin(departmentsTable, eq(departmentsTable.id, tasksTable.departmentId))
      .where(where)
      // Overdue first (earliest due date), undated last; high priority breaks ties.
      .orderBy(
        sql`${tasksTable.dueDate} ASC NULLS LAST`,
        sql`CASE ${tasksTable.priority} WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END`,
        tasksTable.id,
      )
      .limit(OPEN_TASKS_LIMIT),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(tasksTable)
      .leftJoin(parent, eq(parent.id, tasksTable.parentTaskId))
      .where(where),
  ]);

  res.json({
    linked: true,
    total,
    items: rows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      currentStatus: row.currentStatus,
      priority: row.priority,
      dueDate: row.dueDate ? row.dueDate.toISOString() : null,
      department: row.departmentName ?? null,
      parentTitle: row.parentTitle ?? null,
      updatedAt: row.updatedAt.toISOString(),
    })),
  });
}
