import { Router, type IRouter, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { db, userPermissionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  getLenogIntegrationSettings,
  lenogIntegrationClient,
  type LenogIntegrationSettings,
  type LenogStatusResult,
} from "../lib/lenog-integration";
import { dataHandlers, type RelayResource } from "./lenog-integration-data";
import { openTasks } from "./lenog-open-tasks";
import { runOdosSync, type OdosSyncResult } from "../lib/odos-sync";

// Lenog → TMS: Lenog calls GET /api/lenog-integration/v1/{status|resource} with a
// short-lived ES256 JWT signed by its SSO keys. Mounted ahead of session auth: the
// Bearer token is the only credential. Never redirects.
//
// Data resources arrive through the Lenog relay (ODOS ⇄ TMS, relay contract v2): the
// token also names the calling system, the resource, and binds method + path + query.

export const LENOG_INTEGRATION_BASE = "/api/lenog-integration/v1";
const INTEGRATION_TYP = "los-integration+jwt";

// Which connected systems may read which TMS resources, keyed by the caller's Lenog
// client ID (never by display name).
export const RELAY_ALLOWLIST: Record<string, readonly RelayResource[]> = {
  // ODOS — Lenog Operation Department System
  sys_tdZS1JGOLGBLfKjy: ["tasks", "workload", "attendance", "routine-work"],
};

type InboundOptions = {
  getSettings?: () => Pick<LenogIntegrationSettings, "issuer" | "clientId"> | null;
  getKey?: (issuer: string) => JWTVerifyGetKey;
  allowlist?: Record<string, readonly string[]>;
  handlers?: Record<RelayResource, RequestHandler>;
  openTasksHandler?: RequestHandler;
};

const jwksByIssuer = new Map<string, JWTVerifyGetKey>();
function remoteJwks(issuer: string): JWTVerifyGetKey {
  let jwks = jwksByIssuer.get(issuer);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/sso/jwks.json`));
    jwksByIssuer.set(issuer, jwks);
  }
  return jwks;
}

// Best-effort replay guard (per instance; relay tokens live 30 s).
const seenJtis = new Map<string, number>();
function firstUseOfJti(jti: string, exp: number): boolean {
  const now = Date.now();
  for (const [key, expiresAt] of seenJtis) if (expiresAt < now) seenJtis.delete(key);
  if (seenJtis.has(jti)) return false;
  seenJtis.set(jti, exp * 1000);
  return true;
}

type RelayCaller = { id: unknown; clientId: string; name?: unknown };

export function createLenogIntegrationInboundRouter({
  getSettings = getLenogIntegrationSettings,
  getKey = remoteJwks,
  allowlist = RELAY_ALLOWLIST,
  handlers = dataHandlers,
  openTasksHandler = openTasks,
}: InboundOptions = {}): IRouter {
  const router: IRouter = Router();

  const invalid = (res: Response) => {
    res.status(401).json({ error: "invalid_token" });
  };

  async function verify(req: Request): Promise<JWTPayload | null> {
    const settings = getSettings();
    const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization ?? "");
    if (!settings || !match) return null;
    try {
      const { payload } = await jwtVerify(match[1], getKey(settings.issuer), {
        issuer: settings.issuer,
        audience: `lenog-integration:${settings.clientId}`,
        typ: INTEGRATION_TYP,
        algorithms: ["ES256"],
        requiredClaims: ["exp", "sub"],
      });
      return payload.sub === "lenog" ? payload : null;
    } catch {
      return null;
    }
  }

  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/status", async (req: Request, res: Response) => {
    if (!(await verify(req))) {
      invalid(res);
      return;
    }
    res.status(200).json({ ok: true, system: "TMS" });
  });

  function requireRelay(resource: RelayResource): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction) => {
      const payload = await verify(req);
      const caller = payload?.caller as RelayCaller | undefined;
      // htu is the path and query relative to our base, byte-for-byte as sent.
      const received = req.originalUrl.startsWith(LENOG_INTEGRATION_BASE)
        ? req.originalUrl.slice(LENOG_INTEGRATION_BASE.length)
        : null;
      if (
        !payload ||
        !caller ||
        typeof caller !== "object" ||
        typeof caller.clientId !== "string" ||
        payload.resource !== resource ||
        payload.htm !== "GET" ||
        req.method !== "GET" ||
        typeof payload.htu !== "string" ||
        payload.htu !== received ||
        typeof payload.jti !== "string" ||
        !payload.jti
      ) {
        invalid(res);
        return;
      }
      if (!firstUseOfJti(payload.jti, payload.exp!)) {
        req.log?.warn({ jti: payload.jti, caller: caller.clientId, resource }, "Lenog relay token replayed");
        invalid(res);
        return;
      }
      req.log?.info({ jti: payload.jti, caller: caller.clientId, resource }, "Lenog relay request");
      if (!allowlist[caller.clientId]?.includes(resource)) {
        res.status(403).json({ error: "forbidden_resource" });
        return;
      }
      next();
    };
  }

  // Lenog's own per-person reads (the Portal home page). Unlike relay calls these carry
  // no caller: a token relayed for another system always names one, so it can never
  // reach these. htu binds the person's ID, so a token reads exactly one person.
  function requireLenogSelf(resource: "open-tasks"): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction) => {
      const payload = await verify(req);
      const received = req.originalUrl.startsWith(LENOG_INTEGRATION_BASE)
        ? req.originalUrl.slice(LENOG_INTEGRATION_BASE.length)
        : null;
      if (
        !payload ||
        payload.caller !== undefined ||
        payload.resource !== resource ||
        payload.htm !== "GET" ||
        req.method !== "GET" ||
        typeof payload.htu !== "string" ||
        payload.htu !== received ||
        typeof payload.jti !== "string" ||
        !payload.jti ||
        !firstUseOfJti(payload.jti, payload.exp!)
      ) {
        invalid(res);
        return;
      }
      next();
    };
  }

  router.get("/people/:lenogSub/open-tasks", requireLenogSelf("open-tasks"), async (req, res, next) => {
    try {
      await openTasksHandler(req, res, next);
    } catch (err) {
      req.log?.error({ err }, "Lenog open tasks failed");
      if (!res.headersSent) res.status(500).json({ error: "server_error" });
    }
  });

  for (const resource of Object.keys(handlers) as RelayResource[]) {
    router.get(`/${resource}`, requireRelay(resource), handlers[resource]);
  }
  router.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not_found" });
  });

  return router;
}

async function getActiveRole(userId: string): Promise<string | null> {
  const [perm] = await db
    .select({ role: userPermissionsTable.role, isDisabled: userPermissionsTable.isDisabled })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, userId));
  return perm && !perm.isDisabled ? perm.role : null;
}

// TMS → Lenog: Super Admin-only checks. Only outcomes are returned; tokens, secrets and
// ODOS personal data never reach the browser.
export function createLenogIntegrationAdminRouter(
  checkStatus: () => Promise<LenogStatusResult> = lenogIntegrationClient.checkStatus,
  getRole: (userId: string) => Promise<string | null> = getActiveRole,
  syncOdos: () => Promise<OdosSyncResult> = runOdosSync,
): IRouter {
  const router: IRouter = Router();

  const superAdminOnly = async (req: Request, res: Response, next: NextFunction) => {
    res.set("Cache-Control", "no-store");
    if (!req.user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if ((await getRole(req.user.id)) !== "super_admin") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    next();
  };

  router.post("/lenog-integration/test", superAdminOnly, async (req: Request, res: Response) => {
    const result = await checkStatus();
    req.log.info(
      { ok: result.ok, stage: result.ok ? undefined : result.stage, error: result.ok ? undefined : result.error },
      "Lenog integration test",
    );
    res.json(result);
  });

  // Manual trigger for the ODOS pull (it also runs on a timer in production).
  router.post("/lenog-integration/odos-sync", superAdminOnly, async (_req: Request, res: Response) => {
    res.json(await syncOdos());
  });

  return router;
}
