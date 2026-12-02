import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import pg from "pg";

if (!process.env.DATABASE_URL)
  throw new Error(
    "DATABASE_URL is required for isolated Lenog open tasks tests.",
  );
const schema = `lenog_open_tasks_test_${randomUUID().replaceAll("-", "")}`;
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const temporary = await mkdtemp(path.join(tmpdir(), "lenog-open-tasks-tests-"));
await client.connect();
try {
  // Fixtures live in an isolated schema; existing application rows are never touched.
  await client.query(`CREATE SCHEMA ${schema}`);
  for (const table of ["users", "user_permissions", "departments", "tasks", "task_remarks", "attendance_records", "routine_work"]) {
    await client.query(
      `CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`,
    );
  }
  await client.query(`SET search_path TO ${schema}, public`);
  await client.query(
    await readFile(
      new URL("../../../lib/db/migrations/20261013_task_estimated_hours.sql", import.meta.url),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      new URL(
        "../../../lib/db/migrations/20261013_workload_tracker.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      new URL("../../../lib/db/migrations/20261023_odos_relay.sql", import.meta.url),
      "utf8",
    ),
  );
  const databaseUrl = new URL(process.env.DATABASE_URL);
  databaseUrl.searchParams.set(
    "options",
    `${databaseUrl.searchParams.get("options") ?? ""} -csearch_path=${schema},public`.trim(),
  );
  const outfile = path.join(temporary, "lenog-open-tasks.test.mjs");
  await build({
    entryPoints: [
      new URL("./lenog-open-tasks.test.ts", import.meta.url).pathname,
    ],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["pg-native"],
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
  });
  const result = spawnSync(process.execPath, ["--test", outfile], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: databaseUrl.toString(), NODE_ENV: "production", LOG_LEVEL: "silent" },
  });
  process.exitCode = result.status ?? 1;
} finally {
  await client.query("SET search_path TO public");
  await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await client.end();
  await rm(temporary, { recursive: true, force: true });
}
