import { index, integer, jsonb, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * A safety net for task deletes. Deleting a task also removes its subtasks,
 * remarks and notifications (cascade), so the whole set is snapshotted here
 * first. Rows are kept for 30 days and can be restored by a Super Admin.
 * No foreign keys: the snapshot must outlive the rows it describes.
 */
export const deletedTasksTable = pgTable(
  "deleted_tasks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    taskId: varchar("task_id").notNull(),
    title: varchar("title", { length: 500 }).notNull(),
    deletedByUserId: varchar("deleted_by_user_id"),
    deletedByName: text("deleted_by_name"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
    subtaskCount: integer("subtask_count").notNull().default(0),
    // { tasks: [...], remarks: [...], notifications: [...] } as raw rows.
    snapshot: jsonb("snapshot").notNull(),
    restoredAt: timestamp("restored_at", { withTimezone: true }),
    restoredByUserId: varchar("restored_by_user_id"),
  },
  (table) => [index("deleted_tasks_deleted_at_idx").on(table.deletedAt)],
);

export type DeletedTask = typeof deletedTasksTable.$inferSelect;
