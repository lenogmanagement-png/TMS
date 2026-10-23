import { jsonb, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";

// Read-only copies of ODOS data, pulled through the Lenog relay (see api-server
// src/lib/odos-sync.ts). ODOS owns these records; rows are replaced on every sync and
// pruned when ODOS no longer lists them. `data` keeps ODOS's fields as sent.

export const odosContractsTable = pgTable("odos_contracts", {
  id: varchar("id", { length: 64 }).primaryKey(),
  parentContractId: varchar("parent_contract_id", { length: 64 }),
  data: jsonb("data").notNull(),
  odosUpdatedAt: text("odos_updated_at").notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
});

export const odosManpowerTable = pgTable("odos_manpower", {
  id: varchar("id", { length: 64 }).primaryKey(),
  contractId: varchar("contract_id", { length: 64 }),
  data: jsonb("data").notNull(),
  odosUpdatedAt: text("odos_updated_at").notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
});

// PDPA personal data (NRIC, date of birth, salary, rates). Stored only as AES-256-GCM
// ciphertext; no API route reads this table and its contents are never logged.
export const odosManpowerPersonalTable = pgTable("odos_manpower_personal", {
  id: varchar("id", { length: 64 }).primaryKey(),
  encryptedData: text("encrypted_data").notNull(),
  odosUpdatedAt: text("odos_updated_at").notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
});

export const odosSyncStateTable = pgTable("odos_sync_state", {
  resource: varchar("resource", { length: 64 }).primaryKey(),
  highWater: text("high_water"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastError: text("last_error"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
