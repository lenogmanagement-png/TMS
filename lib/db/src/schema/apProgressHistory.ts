import { pgTable, text, integer, timestamp, serial } from "drizzle-orm/pg-core";

// Immutable audit log — one row per Progress (%) change on an Action Plan (AP) item.
// Rows are never updated or deleted; they only ever get inserted.
export const apProgressHistoryTable = pgTable("ap_progress_history", {
  id: serial("id").primaryKey(),
  rowId: text("row_id").notNull(),       // APRow.id (stable UUID) — survives apId edge cases
  apId: text("ap_id").notNull(),         // human-readable AP ID, e.g. "FIN-AP-001", for display
  oldProgress: integer("old_progress").notNull(),
  newProgress: integer("new_progress").notNull(),
  changedBy: text("changed_by"),         // user id of whoever made the change, if known
  changedByName: text("changed_by_name"),// display name snapshot, so history reads fine even if the user is later renamed/removed
  changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull(),
});

export type ApProgressHistoryEntry = typeof apProgressHistoryTable.$inferSelect;
