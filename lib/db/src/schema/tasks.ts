import { check, index, numeric, pgTable, text, timestamp, varchar, type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./auth";
import { departmentsTable } from "./departments";

export const tasksTable = pgTable("tasks", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  departmentId: varchar("department_id").references(() => departmentsTable.id, {
    onDelete: "set null",
  }),
  title: varchar("title", { length: 500 }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 20 }).notNull().default("todo"),
  priority: varchar("priority", { length: 20 }).notNull().default("medium"),
  previousStatus: varchar("previous_status", { length: 20 }),
  currentStatus: varchar("current_status", { length: 20 }),
  picUserId: varchar("pic_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  dueDate: timestamp("due_date", { withTimezone: true }),
  estimatedHours: numeric("estimated_hours", { precision: 8, scale: 2, mode: "number" }),
  closureDueDate: timestamp("closure_due_date", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  remarks: text("remarks"),
  parentTaskId: varchar("parent_task_id").references((): AnyPgColumn => tasksTable.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 50 }),
  // Opaque ODOS contract or SRF id (synced via the Lenog relay); no foreign key, ODOS owns it.
  odosContractId: varchar("odos_contract_id", { length: 64 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("tasks_estimated_hours_check", sql`${table.estimatedHours} IS NULL OR ${table.estimatedHours} > 0`),
  index("tasks_odos_contract_idx").on(table.odosContractId),
  index("tasks_updated_at_id_idx").on(table.updatedAt, table.id),
]);

export const taskRemarksTable = pgTable("task_remarks", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  taskId: varchar("task_id")
    .notNull()
    .references(() => tasksTable.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type TaskRemark = typeof taskRemarksTable.$inferSelect;

export const insertTaskSchema = createInsertSchema(tasksTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertTask = z.infer<typeof insertTaskSchema>;
export type Task = typeof tasksTable.$inferSelect;
