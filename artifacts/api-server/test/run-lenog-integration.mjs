import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const temporary = await mkdtemp(path.join(tmpdir(), "lenog-integration-tests-"));
try {
  const outfile = path.join(temporary, "lenog-integration.test.mjs");
  await build({
    entryPoints: [new URL("./lenog-integration.test.ts", import.meta.url).pathname],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["pg-native"],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const result = spawnSync(process.execPath, ["--test", outfile], {
    stdio: "inherit",
    // Lenog, the JWKS and the role lookup are all faked; nothing touches the network or database.
    env: { ...process.env, DATABASE_URL: "postgresql://unused@localhost/unused", NODE_ENV: "production", LOG_LEVEL: "silent" },
  });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporary, { recursive: true, force: true });
}
