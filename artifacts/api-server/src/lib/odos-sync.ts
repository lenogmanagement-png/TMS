import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import {
  db,
  pool,
  odosContractsTable,
  odosManpowerPersonalTable,
  odosManpowerTable,
  odosSyncStateTable,
} from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { lenogIntegrationClient, TokenError } from "./lenog-integration";
import { logger } from "./logger";

// TMS ← ODOS through the Lenog relay (relay contract v2): contracts, manpower and
// manpower-personal are pulled incrementally (updatedSince + cursor) into local
// read-only copies, then pruned with idsOnly=true. The ODOS target is found through
// /integration/v1/links, never hard-coded.
//
// manpower-personal is PDPA personal data (NRIC, date of birth, salary, rates): it is
// stored only as AES-256-GCM ciphertext, never logged, and no API route reads it.

export const ODOS_RESOURCES = ["contracts", "manpower", "manpower-personal"] as const;
type OdosResource = (typeof ODOS_RESOURCES)[number];

const PAGE_LIMIT = 500;
const IDS_LIMIT = 5000;
const MAX_PAGES = 1000;
const OVERLAP_MS = 1000; // re-read the last second so equal timestamps are never skipped
const LOCK_KEY = "tms-odos-sync";

type Get = (path: string) => Promise<Response>;

export type ResourceResult = { upserted: number; pruned: number } | { error: string; httpStatus?: number };
export type OdosSyncResult =
  | { ok: true; target: { id: string; name: string }; resources: Partial<Record<OdosResource, ResourceResult>> }
  | { ok: false; error: string; message: string; httpStatus?: number };

class RelayError extends Error {
  constructor(readonly code: string, readonly httpStatus?: number) {
    super(code);
  }
}

// ---- Personal data encryption ----

// Key derived from the SSO client secret with a purpose-specific label. If the secret is
// rotated the old ciphertext can't be read, so the copy is wiped and re-pulled from ODOS.
function personalKey(): { key: Buffer; kid: string } {
  const secret = process.env.SSO_CLIENT_SECRET;
  if (!secret) throw new RelayError("not_configured");
  const key = Buffer.from(hkdfSync("sha256", secret, "tms-odos-relay", "odos-manpower-personal:v1", 32));
  return { key, kid: createHash("sha256").update(key).digest("base64url").slice(0, 8) };
}

export function encryptPersonal(value: unknown): string {
  const { key, kid } = personalKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["v1", kid, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptPersonal(stored: string): unknown {
  const [version, kid, iv, tag, ciphertext] = stored.split(".");
  const current = personalKey();
  if (version !== "v1" || kid !== current.kid) throw new Error("Personal data was encrypted with another key");
  const decipher = createDecipheriv("aes-256-gcm", current.key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8"));
}

// ---- Storage ----

// key: ODOS id as text (our primary key); raw: the item exactly as ODOS sent it.
type Item = { key: string; updatedAt: string; raw: Record<string, unknown> };

const optionalId = (value: unknown) => (value === null || value === undefined || value === "" ? null : String(value));

async function upsert(resource: OdosResource, items: Item[]) {
  const syncedAt = new Date();
  if (resource === "contracts") {
    for (const item of items) {
      const row = { id: item.key, parentContractId: optionalId(item.raw.parentContractId), data: item.raw, odosUpdatedAt: item.updatedAt, syncedAt };
      await db.insert(odosContractsTable).values(row).onConflictDoUpdate({ target: odosContractsTable.id, set: row });
    }
  } else if (resource === "manpower") {
    for (const item of items) {
      const row = { id: item.key, contractId: optionalId(item.raw.contractId), data: item.raw, odosUpdatedAt: item.updatedAt, syncedAt };
      await db.insert(odosManpowerTable).values(row).onConflictDoUpdate({ target: odosManpowerTable.id, set: row });
    }
  } else {
    for (const item of items) {
      const row = { id: item.key, encryptedData: encryptPersonal(item.raw), odosUpdatedAt: item.updatedAt, syncedAt };
      await db.insert(odosManpowerPersonalTable).values(row).onConflictDoUpdate({ target: odosManpowerPersonalTable.id, set: row });
    }
  }
}

const tableFor = {
  contracts: odosContractsTable,
  manpower: odosManpowerTable,
  "manpower-personal": odosManpowerPersonalTable,
} as const;

async function prune(resource: OdosResource, keep: Set<string>): Promise<number> {
  const table = tableFor[resource];
  const ids = [...keep];
  const deleted = await db
    .delete(table)
    .where(ids.length ? sql`NOT (${table.id} = ANY(${sql.param(ids)}::varchar[]))` : undefined)
    .returning({ id: table.id });
  return deleted.length;
}

async function getState(resource: OdosResource) {
  const [row] = await db.select().from(odosSyncStateTable).where(eq(odosSyncStateTable.resource, resource));
  return row;
}

async function saveState(resource: OdosResource, values: { highWater?: string | null; lastSyncedAt?: Date; lastError: string | null }) {
  const row = { resource, ...values, updatedAt: new Date() };
  await db.insert(odosSyncStateTable).values(row).onConflictDoUpdate({ target: odosSyncStateTable.resource, set: row });
}

// Personal rows written under an older key are unreadable: drop them and pull again.
async function resetPersonalIfKeyChanged() {
  const { kid } = personalKey();
  const stale = await db
    .delete(odosManpowerPersonalTable)
    .where(sql`split_part(${odosManpowerPersonalTable.encryptedData}, '.', 2) <> ${kid}`)
    .returning({ id: odosManpowerPersonalTable.id });
  if (stale.length) await saveState("manpower-personal", { highWater: null, lastError: null });
}

// ---- Relay ----

async function readJson(res: Response): Promise<any> {
  const body: any = await res.json().catch(() => null);
  if (res.status !== 200) {
    throw new RelayError(typeof body?.error === "string" ? body.error : "relay_error", res.status);
  }
  return body;
}

function toItem(value: unknown): Item {
  const raw = value as Record<string, unknown> | null;
  const id = raw?.id;
  if (!raw || (typeof id !== "string" && typeof id !== "number") || typeof raw.updatedAt !== "string" || Number.isNaN(Date.parse(raw.updatedAt))) {
    throw new RelayError("invalid_item");
  }
  return { key: String(id), updatedAt: raw.updatedAt, raw };
}

async function syncResource(get: Get, targetId: string, resource: OdosResource): Promise<ResourceResult> {
  const base = `/integration/v1/relay/${encodeURIComponent(targetId)}/${resource}`;
  const state = await getState(resource);
  let highWater = state?.highWater ?? null;
  const since = highWater ? new Date(Date.parse(highWater) - OVERLAP_MS).toISOString() : null;

  let upserted = 0;
  let cursor: string | null = null;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new RelayError("too_many_pages");
    const query = new URLSearchParams({ limit: String(PAGE_LIMIT) });
    if (since) query.set("updatedSince", since);
    if (cursor) query.set("cursor", cursor);
    const body = await readJson(await get(`${base}?${query}`));
    if (!Array.isArray(body?.items)) throw new RelayError("invalid_response");
    const items = body.items.map(toItem);
    await upsert(resource, items);
    upserted += items.length;
    for (const item of items) {
      if (!highWater || Date.parse(item.updatedAt) > Date.parse(highWater)) highWater = item.updatedAt;
    }
    cursor = typeof body.nextCursor === "string" && body.nextCursor ? body.nextCursor : null;
    if (!cursor) break;
  }
  await saveState(resource, { highWater, lastError: null });

  // Prune only after a complete id listing; a failed page leaves local rows alone.
  const keep = new Set<string>();
  cursor = null;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new RelayError("too_many_pages");
    const query = new URLSearchParams({ idsOnly: "true", limit: String(IDS_LIMIT) });
    if (cursor) query.set("cursor", cursor);
    const body = await readJson(await get(`${base}?${query}`));
    if (!Array.isArray(body?.ids)) throw new RelayError("invalid_response");
    for (const id of body.ids) keep.add(String(id));
    cursor = typeof body.nextCursor === "string" && body.nextCursor ? body.nextCursor : null;
    if (!cursor) break;
  }
  const pruned = await prune(resource, keep);
  await saveState(resource, { highWater, lastSyncedAt: new Date(), lastError: null });
  return { upserted, pruned };
}

export async function syncOdos(get: Get): Promise<OdosSyncResult> {
  let target: { id: string; name: string; resources: string[] };
  try {
    const body = await readJson(await get("/integration/v1/links"));
    const targets: any[] = Array.isArray(body?.targets) ? body.targets : [];
    const matches = targets.filter(
      (t) => (typeof t?.id === "string" || typeof t?.id === "number") && Array.isArray(t.resources) && t.resources.includes("contracts"),
    );
    if (matches.length === 0) {
      return { ok: false, error: "no_link", message: "Lenog lists no linked system that offers contracts to TMS." };
    }
    if (matches.length > 1) {
      return { ok: false, error: "ambiguous_link", message: "More than one linked system offers contracts to TMS." };
    }
    target = { id: String(matches[0].id), name: String(matches[0].name ?? ""), resources: matches[0].resources };
  } catch (err) {
    return failure(err);
  }

  const resources: Partial<Record<OdosResource, ResourceResult>> = {};
  for (const resource of ODOS_RESOURCES) {
    if (!target.resources.includes(resource)) continue;
    try {
      if (resource === "manpower-personal") await resetPersonalIfKeyChanged();
      resources[resource] = await syncResource(get, target.id, resource);
    } catch (err) {
      const code = err instanceof RelayError || err instanceof TokenError ? err.code : "sync_failed";
      const httpStatus = err instanceof RelayError || err instanceof TokenError ? err.httpStatus : undefined;
      // Only the error code is recorded: never item contents.
      if (!(err instanceof RelayError || err instanceof TokenError)) {
        logger.error({ resource, errName: (err as Error)?.name }, "ODOS sync failed");
      }
      await saveState(resource, { lastError: code }).catch(() => {});
      resources[resource] = { error: code, httpStatus };
    }
  }
  return { ok: true, target: { id: target.id, name: target.name }, resources };
}

function failure(err: unknown): OdosSyncResult {
  if (err instanceof TokenError) return { ok: false, error: err.code, message: err.message, httpStatus: err.httpStatus };
  if (err instanceof RelayError) return { ok: false, error: err.code, message: `Lenog relay answered ${err.code}.`, httpStatus: err.httpStatus };
  return { ok: false, error: "sync_failed", message: "ODOS sync failed." };
}

// One run at a time across instances (Postgres advisory lock held on one connection).
export async function runOdosSync(get: Get = lenogIntegrationClient.get): Promise<OdosSyncResult> {
  const client = await pool.connect();
  try {
    const { rows } = await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS locked", [LOCK_KEY]);
    if (!rows[0]?.locked) return { ok: false, error: "already_running", message: "An ODOS sync is already running." };
    try {
      const result = await syncOdos(get);
      logger.info(
        { ok: result.ok, error: result.ok ? undefined : result.error, resources: result.ok ? result.resources : undefined },
        "ODOS sync finished",
      );
      return result;
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

// Production pulls every ODOS_SYNC_INTERVAL_MINUTES (default 15; 0 turns it off).
export function startOdosSyncTimer() {
  const configured = process.env.ODOS_SYNC_INTERVAL_MINUTES;
  const minutes = configured !== undefined ? Number(configured) : process.env.NODE_ENV === "production" ? 15 : 0;
  if (!Number.isFinite(minutes) || minutes <= 0) return;
  const run = () => {
    runOdosSync().catch((err) => logger.error({ errName: (err as Error)?.name }, "ODOS sync crashed"));
  };
  setTimeout(run, 60_000).unref();
  setInterval(run, minutes * 60_000).unref();
}
