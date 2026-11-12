import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for isolated import tests.");
const schema = `bulk_test_${randomUUID().replaceAll("-", "")}`;
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const temporary = await mkdtemp(path.join(tmpdir(), "bulk-tests-"));
await client.connect();
const snapshot = async () => {
  const result = {};
  for (const table of ["tasks", "users", "user_permissions", "departments"])
    result[table] = (await client.query(`SELECT count(*)::int AS count, md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY row_to_json(t)::text), '')) AS checksum FROM public.${table} t`)).rows[0];
  return JSON.stringify(result);
};
const before = await snapshot();
try {
  await client.query(`CREATE SCHEMA ${schema}`);
  for (const table of ["users", "departments", "tasks"])
    await client.query(`CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`);
  const databaseUrl = new URL(process.env.DATABASE_URL);
  databaseUrl.searchParams.set("options", `-csearch_path=${schema}`);
  const outfile = path.join(temporary, "bulk.test.mjs");
  await build({ entryPoints: [new URL("./task-bulk.test.ts", import.meta.url).pathname], outfile, bundle: true, platform: "node", format: "esm", external: ["pg-native"], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const run = spawnSync(process.execPath, ["--test", outfile], { stdio: "inherit", env: { ...process.env, DATABASE_URL: databaseUrl.toString() } });
  process.exitCode = run.status ?? 1;
} finally {
  await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  const unchanged = before === await snapshot();
  console.log(`Existing public tasks, users, permissions and departments unchanged: ${unchanged ? "PASS" : "FAIL (or concurrent application write)"}`);
  if (!unchanged) process.exitCode = 1;
  await client.end();
  await rm(temporary, { recursive: true, force: true });
}
