import { sql } from "drizzle-orm";
import { pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { usersTable } from "./auth";
import { departmentsTable } from "./departments";

export const accessRequestsTable = pgTable("access_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  requestedDeptId: varchar("requested_dept_id").references(() => departmentsTable.id, {
    onDelete: "set null",
  }),
  requestedSubDeptId: varchar("requested_sub_dept_id").references(() => departmentsTable.id, {
    onDelete: "set null",
  }),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type AccessRequest = typeof accessRequestsTable.$inferSelect;
