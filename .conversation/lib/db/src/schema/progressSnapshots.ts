import { pgTable, text, integer, timestamp, primaryKey } from "drizzle-orm/pg-core";

// Sections that support month-over-month progress comparison
export const PROGRESS_SNAPSHOT_SECTIONS = ["sg", "dso", "okr"] as const;
export type ProgressSnapshotSection = typeof PROGRESS_SNAPSHOT_SECTIONS[number];

// One row = the progress % of a given department, for a given section, frozen for a given month (format "YYYY-MM").
export const progressSnapshotsTable = pgTable(
  "progress_snapshots",
  {
    section:   text("section").notNull(),
    deptKey:   text("dept_key").notNull(),
    monthKey:  text("month_key").notNull(),
    progress:  integer("progress").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.section, t.deptKey, t.monthKey] })],
);

export type ProgressSnapshot = typeof progressSnapshotsTable.$inferSelect;
