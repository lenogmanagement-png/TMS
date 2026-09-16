import { sql } from "drizzle-orm";
import { pgTable, timestamp, varchar, text } from "drizzle-orm/pg-core";

export const parkingLotArchiveTable = pgTable("parking_lot_archive", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }).notNull().defaultNow(),
  taskId: varchar("task_id"),
  title: varchar("title").notNull(),
  description: text("description"),
  requestedBy: varchar("requested_by"),
  priority: varchar("priority", { length: 20 }),
  department: varchar("department"),
  subDepartment: varchar("sub_department"),
  createdAt: timestamp("created_at", { withTimezone: true }),
  source: varchar("source", { length: 50 }),
});

export type ParkingLotArchiveRecord = typeof parkingLotArchiveTable.$inferSelect;
