import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(PACKAGE_DIR, "data");

const TABLE_ORDER = [
  "users",
  "departments",
  "role_access_config",
  "strategic_data",
  "tasks",
  "attendance_records",
  "task_remarks",
  "user_permissions",
  "access_requests",
  "notifications",
  "parking_lot_archive",
  "progress_snapshots",
  "ap_progress_history",
  "password_reset_tokens",
  "sessions",
];

function quoteIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe SQL identifier: ${value}`);
  }
  return `"${value.replaceAll('"', '""')}"`;
}

function readRows(table) {
  const matcher = new RegExp(`^${table}(?:\\.\\d{4})?\\.json$`);
  const files = fs.readdirSync(DATA_DIR).filter((name) => matcher.test(name)).sort();
  if (files.length === 0) throw new Error(`No export files found for ${table}`);
  return files.flatMap((name) =>
    JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), "utf8")),
  );
}

function orderHierarchy(rows, parentColumn, label) {
  const pending = [...rows];
  const ordered = [];
  const insertedIds = new Set();

  while (pending.length > 0) {
    const ready = pending.filter(
      (row) => !row[parentColumn] || insertedIds.has(row[parentColumn]),
    );
    if (ready.length === 0) {
      throw new Error(
        `${label} hierarchy contains a missing parent or circular reference`,
      );
    }
    for (const row of ready) {
      ordered.push(row);
      insertedIds.add(row.id);
      pending.splice(pending.indexOf(row), 1);
    }
  }

  return ordered;
}

if (!process.argv.includes("--confirm-replace")) {
  console.error(
    "Import not started. This command REPLACES data in all Lenog tables. " +
    "Run again with --confirm-replace after confirming the target database is correct.",
  );
  process.exit(2);
}

const connectionString =
  process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("MIGRATION_DATABASE_URL or DATABASE_URL is required");
}

const client = new Client({ connectionString });
await client.connect();

try {
  const existing = await client.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])`,
    [TABLE_ORDER],
  );
  const existingNames = new Set(existing.rows.map((row) => row.table_name));
  const missing = TABLE_ORDER.filter((table) => !existingNames.has(table));
  if (missing.length > 0) {
    throw new Error(
      `Target schema is incomplete. Missing tables: ${missing.join(", ")}. ` +
      "Apply the app's database schema before importing.",
    );
  }

  const jsonColumnsResult = await client.query(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])
        AND data_type IN ('json', 'jsonb')`,
    [TABLE_ORDER],
  );
  const jsonColumns = new Set(
    jsonColumnsResult.rows.map(
      ({ table_name: table, column_name: column }) => `${table}.${column}`,
    ),
  );

  await client.query("BEGIN");
  const truncateList = TABLE_ORDER.map(quoteIdentifier).join(", ");
  await client.query(`TRUNCATE TABLE ${truncateList} RESTART IDENTITY CASCADE`);

  for (const table of TABLE_ORDER) {
    const exportedRows = readRows(table);
    const rows =
      table === "departments"
        ? orderHierarchy(exportedRows, "parent_id", "Department")
        : table === "tasks"
          ? orderHierarchy(exportedRows, "parent_task_id", "Task")
        : exportedRows;
    for (const row of rows) {
      const columns = Object.keys(row);
      if (columns.length === 0) continue;
      const identifiers = columns.map(quoteIdentifier).join(", ");
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(", ");
      const values = columns.map((column) => {
        const value = row[column];
        return jsonColumns.has(`${table}.${column}`) &&
          value !== null &&
          typeof value === "object"
          ? JSON.stringify(value)
          : value;
      });
      await client.query(
        `INSERT INTO ${quoteIdentifier(table)} (${identifiers}) VALUES (${placeholders})`,
        values,
      );
    }
    console.log(`Imported ${rows.length} rows into ${table}`);
  }

  const sequences = await client.query(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])
        AND column_default LIKE 'nextval(%'`,
    [TABLE_ORDER],
  );
  for (const { table_name: table, column_name: column } of sequences.rows) {
    const sequence = await client.query(
      "SELECT pg_get_serial_sequence($1, $2) AS sequence_name",
      [`public.${table}`, column],
    );
    const sequenceName = sequence.rows[0]?.sequence_name;
    if (!sequenceName) continue;
    const maximum = await client.query(
      `SELECT MAX(${quoteIdentifier(column)}) AS maximum FROM ${quoteIdentifier(table)}`,
    );
    const maxValue = maximum.rows[0]?.maximum;
    await client.query("SELECT setval($1, $2, $3)", [
      sequenceName,
      maxValue ?? 1,
      maxValue !== null,
    ]);
  }

  await client.query("COMMIT");
  console.log("Production data import completed successfully.");
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Import failed; all changes were rolled back.");
  throw error;
} finally {
  await client.end();
}