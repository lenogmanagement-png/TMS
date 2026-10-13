import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  numeric,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { usersTable } from "./auth";
import { departmentsTable } from "./departments";

export const routineWorkTable = pgTable(
  "routine_work",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    departmentId: varchar("department_id")
      .notNull()
      .references(() => departmentsTable.id, { onDelete: "cascade" }),
    staffUserId: varchar("staff_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 500 }).notNull(),
    hoursPerDay: numeric("hours_per_day", { precision: 5, scale: 2 }).notNull(),
    // JavaScript weekday numbers: Sunday = 0, Monday = 1, …, Saturday = 6.
    weekdays: integer("weekdays")
      .array()
      .notNull()
      .default(sql`ARRAY[1,2,3,4,5]`),
    createdByUserId: varchar("created_by_user_id")
      .notNull()
      .references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("routine_work_department_idx").on(table.departmentId),
    check(
      "routine_work_hours_check",
      sql`${table.hoursPerDay} > 0 AND ${table.hoursPerDay} <= 24`,
    ),
    check(
      "routine_work_weekdays_check",
      sql`cardinality(${table.weekdays}) BETWEEN 1 AND 7 AND ${table.weekdays} <@ ARRAY[0,1,2,3,4,5,6]`,
    ),
  ],
);

export type RoutineWork = typeof routineWorkTable.$inferSelect;
