import { pgTable, boolean, varchar, primaryKey } from "drizzle-orm/pg-core";

export const ROLE_SECTIONS = ["dashboard", "master_list", "parking_lot", "archive", "settings", "parameters", "management", "dct", "org_chart", "meeting_tracker"] as const;
export type RoleSection = typeof ROLE_SECTIONS[number];

export const ROLE_KEYS = ["super_admin", "admin", "user"] as const;
export type RoleKey = typeof ROLE_KEYS[number];

export const DEFAULT_ACCESS: Record<RoleKey, Record<RoleSection, boolean>> = {
  super_admin: { dashboard: true, master_list: true, parking_lot: true, archive: true, settings: true, parameters: true, management: true, dct: true, org_chart: true, meeting_tracker: true },
  admin:       { dashboard: true, master_list: true, parking_lot: true, archive: true, settings: true, parameters: true, management: true, dct: true, org_chart: true, meeting_tracker: true },
  user:        { dashboard: true, master_list: true, parking_lot: true, archive: true, settings: false, parameters: false, management: true, dct: true, org_chart: true, meeting_tracker: true },
};

export const roleAccessConfigTable = pgTable(
  "role_access_config",
  {
    role:    varchar("role", { length: 50 }).notNull(),
    section: varchar("section", { length: 50 }).notNull(),
    enabled: boolean("enabled").notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.role, t.section] })],
);

export type RoleAccessConfig = typeof roleAccessConfigTable.$inferSelect;
