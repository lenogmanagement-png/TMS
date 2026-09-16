import { pgTable, text, timestamp, varchar, boolean, type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { usersTable } from "./auth";

export const departmentsTable = pgTable("departments", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  parentId: varchar("parent_id").references((): AnyPgColumn => departmentsTable.id, {
    onDelete: "cascade",
  }),
  name: varchar("name", { length: 200 }).notNull(),
  description: text("description"),
  dctAbbreviation: varchar("dct_abbreviation", { length: 50 }),
  isAllDepartment: boolean("is_all_department").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type Department = typeof departmentsTable.$inferSelect;
