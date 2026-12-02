import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import pg from "pg";

if (!process.env.DATABASE_URL)
  throw new Error("DATABASE_URL is required for isolated permission tests.");
const schema = `permissions_test_${randomUUID().replaceAll("-", "")}`;
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const temporary = await mkdtemp(path.join(tmpdir(), "permissions-tests-"));
await client.connect();
try {
  // Fixtures live in an isolated schema; existing application rows are never touched.
  await client.query(`CREATE SCHEMA ${schema}`);
  for (const table of ["users", "user_permissions", "sessions", "role_access_config", "departments", "tasks", "task_remarks", "notifications", "deleted_tasks"]) {
    await client.query(
      `CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`,
    );
  }
  const databaseUrl = new URL(process.env.DATABASE_URL);
  databaseUrl.searchParams.set(
    "options",
    `${databaseUrl.searchParams.get("options") ?? ""} -csearch_path=${schema},public`.trim(),
  );
  const outfile = path.join(temporary, "permissions.test.mjs");
  await build({
    entryPoints: [new URL("./permissions.test.ts", import.meta.url).pathname],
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
    env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
  });
  process.exitCode = result.status ?? 1;
} finally {
  await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await client.end();
  await rm(temporary, { recursive: true, force: true });
}
