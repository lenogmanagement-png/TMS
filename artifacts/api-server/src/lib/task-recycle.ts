import { db, deletedTasksTable, notificationsTable, taskRemarksTable, tasksTable, usersTable } from "@workspace/db";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";

export const DELETED_TASK_RETENTION_DAYS = 30;
const RETENTION_MS = DELETED_TASK_RETENTION_DAYS * 24 * 60 * 60 * 1000;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Deletes a task the same way as before (subtasks, remarks and notifications
 * go with it), but first keeps a snapshot of all of it for 30 days.
 * Returns false when the task does not exist.
 */
export async function deleteTaskWithSnapshot(taskId: string, deletedByUserId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ snapshot: { tasks: Array<Record<string, unknown>> } | null }>(sql`
      WITH RECURSIVE tree AS (
        SELECT * FROM tasks WHERE id = ${taskId}
        UNION ALL
        SELECT t.* FROM tasks t JOIN tree ON t.parent_task_id = tree.id
      )
      SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM tree) THEN NULL ELSE jsonb_build_object(
        'tasks', (SELECT jsonb_agg(to_jsonb(tree)) FROM tree),
        'remarks', (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) FROM task_remarks r WHERE r.task_id IN (SELECT id FROM tree)),
        'notifications', (SELECT coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) FROM notifications n WHERE n.task_id IN (SELECT id FROM tree))
      ) END AS snapshot`);
    const snapshot = rows[0]?.snapshot;
    if (!snapshot) return false;

    const root = snapshot.tasks.find((t) => t.id === taskId);
    const [deleter] = await tx
      .select({ firstName: usersTable.firstName, lastName: usersTable.lastName, email: usersTable.email })
      .from(usersTable)
      .where(eq(usersTable.id, deletedByUserId));
    const deletedByName =
      [deleter?.firstName, deleter?.lastName].filter(Boolean).join(" ") || deleter?.email || null;

    await tx.insert(deletedTasksTable).values({
      taskId,
      title: String(root?.title ?? ""),
      deletedByUserId,
      deletedByName,
      subtaskCount: snapshot.tasks.length - 1,
      snapshot,
    });
    // The database cascades these too; deleting them explicitly keeps the
    // delete identical to the snapshot even where a cascade is missing.
    const ids = snapshot.tasks.map((t) => String(t.id));
    await tx.delete(notificationsTable).where(inArray(notificationsTable.taskId, ids));
    await tx.delete(taskRemarksTable).where(inArray(taskRemarksTable.taskId, ids));
    await tx.delete(tasksTable).where(inArray(tasksTable.id, ids));
    return true;
  });
}

export async function listDeletedTasks() {
  return db
    .select({
      id: deletedTasksTable.id,
      taskId: deletedTasksTable.taskId,
      title: deletedTasksTable.title,
      deletedByName: deletedTasksTable.deletedByName,
      deletedAt: deletedTasksTable.deletedAt,
      subtaskCount: deletedTasksTable.subtaskCount,
    })
    .from(deletedTasksTable)
    .where(
      and(
        isNull(deletedTasksTable.restoredAt),
        gte(deletedTasksTable.deletedAt, new Date(Date.now() - RETENTION_MS)),
      ),
    )
    .orderBy(sql`${deletedTasksTable.deletedAt} DESC`);
}

export type RestoreResult = "restored" | "not_found" | "already_exists";

async function restoreSnapshot(tx: Tx, snapshot: unknown, restoredByUserId: string) {
  const snap = JSON.stringify(snapshot);
  // References that no longer exist are cleared rather than failing the
  // restore: a removed department or person in charge becomes empty, a
  // removed parent task makes this a top level task, a removed creator
  // becomes the person restoring it.
  await tx.execute(sql`
    INSERT INTO tasks
    SELECT (jsonb_populate_record(null::tasks, e || jsonb_build_object(
      'department_id', CASE WHEN EXISTS (SELECT 1 FROM departments d WHERE d.id = e->>'department_id') THEN e->'department_id' ELSE 'null'::jsonb END,
      'pic_user_id', CASE WHEN EXISTS (SELECT 1 FROM users u WHERE u.id = e->>'pic_user_id') THEN e->'pic_user_id' ELSE 'null'::jsonb END,
      'user_id', CASE WHEN EXISTS (SELECT 1 FROM users u WHERE u.id = e->>'user_id') THEN e->'user_id' ELSE to_jsonb(${restoredByUserId}::text) END,
      'parent_task_id', CASE
        WHEN e->>'parent_task_id' IS NULL
          OR EXISTS (SELECT 1 FROM tasks t WHERE t.id = e->>'parent_task_id')
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(${snap}::jsonb->'tasks') s WHERE s->>'id' = e->>'parent_task_id')
        THEN e->'parent_task_id' ELSE 'null'::jsonb END
    ))).*
    FROM jsonb_array_elements(${snap}::jsonb->'tasks') e
    ON CONFLICT (id) DO NOTHING`);
  await tx.execute(sql`
    INSERT INTO task_remarks
    SELECT (jsonb_populate_record(null::task_remarks, e)).*
    FROM jsonb_array_elements(${snap}::jsonb->'remarks') e
    WHERE EXISTS (SELECT 1 FROM users u WHERE u.id = e->>'user_id')
      AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = e->>'task_id')
    ON CONFLICT (id) DO NOTHING`);
  await tx.execute(sql`
    INSERT INTO notifications
    SELECT (jsonb_populate_record(null::notifications, e)).*
    FROM jsonb_array_elements(${snap}::jsonb->'notifications') e
    WHERE EXISTS (SELECT 1 FROM users u WHERE u.id = e->>'user_id')
      AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = e->>'task_id')
    ON CONFLICT (id) DO NOTHING`);
}

export async function restoreDeletedTask(id: string, restoredByUserId: string): Promise<RestoreResult> {
  return db.transaction(async (tx) => {
    const [entry] = await tx
      .select()
      .from(deletedTasksTable)
      .where(eq(deletedTasksTable.id, id))
      .for("update");
    if (!entry || entry.restoredAt || entry.deletedAt.getTime() < Date.now() - RETENTION_MS) return "not_found";

    const [existing] = await tx.select({ id: tasksTable.id }).from(tasksTable).where(eq(tasksTable.id, entry.taskId));
    if (existing) return "already_exists";

    await restoreSnapshot(tx, entry.snapshot, restoredByUserId);
    await tx
      .update(deletedTasksTable)
      .set({ restoredAt: new Date(), restoredByUserId })
      .where(eq(deletedTasksTable.id, id));
    return "restored";
  });
}

/** Drops snapshots older than the retention period. */
export async function purgeOldDeletedTasks(): Promise<number> {
  const deleted = await db
    .delete(deletedTasksTable)
    .where(lt(deletedTasksTable.deletedAt, new Date(Date.now() - RETENTION_MS)))
    .returning({ id: deletedTasksTable.id });
  return deleted.length;
}
