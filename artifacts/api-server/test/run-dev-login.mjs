import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const temporary = await mkdtemp(path.join(tmpdir(), "dev-login-tests-"));
try {
  const outfile = path.join(temporary, "dev-auth.test.mjs");
  await build({
    entryPoints: [new URL("./dev-auth.test.ts", import.meta.url).pathname],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["pg-native"],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const result = spawnSync(process.execPath, ["--test", outfile], {
    stdio: "inherit",
    // Request tests inject session creation; they never use the real database.
    env: { ...process.env, DATABASE_URL: "postgresql://unused@localhost/unused" },
  });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporary, { recursive: true, force: true });
}
