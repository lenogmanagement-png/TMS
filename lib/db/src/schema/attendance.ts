import { sql } from "drizzle-orm";
import { pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { usersTable } from "./auth";

export const attendanceRecordsTable = pgTable("attendance_records", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  userId: varchar("user_id").references(() => usersTable.id, { onDelete: "set null" }),
  name: varchar("name").notNull(),
  department: varchar("department"),
  subDepartment: varchar("sub_department"),
  email: varchar("email"),
  status: varchar("status", { length: 20 }).notNull(),
  source: varchar("source", { length: 50 }),
});

export type AttendanceRecord = typeof attendanceRecordsTable.$inferSelect;
