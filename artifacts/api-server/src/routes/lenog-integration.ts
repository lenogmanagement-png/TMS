import { Router, type IRouter, type Request, type Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { db, userPermissionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  getLenogIntegrationSettings,
  lenogIntegrationClient,
  type LenogIntegrationSettings,
  type LenogStatusResult,
} from "../lib/lenog-integration";

// Lenog → TMS: Lenog calls GET /api/lenog-integration/v1/status with a short-lived (60 s)
// ES256 JWT signed by its SSO keys. Mounted ahead of session auth: the Bearer token is
// the only credential. Returns no data and never redirects.

const INTEGRATION_TYP = "los-integration+jwt";

type InboundOptions = {
  getSettings?: () => Pick<LenogIntegrationSettings, "issuer" | "clientId"> | null;
  getKey?: (issuer: string) => JWTVerifyGetKey;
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

export function createLenogIntegrationInboundRouter({
  getSettings = getLenogIntegrationSettings,
  getKey = remoteJwks,
}: InboundOptions = {}): IRouter {
  const router: IRouter = Router();

  router.get("/status", async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    const invalid = () => {
      res.status(401).json({ error: "invalid_token" });
    };

    const settings = getSettings();
    const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization ?? "");
    if (!settings || !match) {
      invalid();
      return;
    }

    try {
      const { payload } = await jwtVerify(match[1], getKey(settings.issuer), {
        issuer: settings.issuer,
        audience: `lenog-integration:${settings.clientId}`,
        typ: INTEGRATION_TYP,
        algorithms: ["ES256"],
        requiredClaims: ["exp", "sub"],
      });
      if (payload.sub !== "lenog") {
        invalid();
        return;
      }
    } catch {
      invalid();
      return;
    }

    res.status(200).json({ ok: true, system: "TMS" });
  });

  return router;
}

// TMS → Lenog: Super Admin-only "Test TMS → Lenog" check. Only the outcome is returned;
// the token and secret never reach the browser.
export function createLenogIntegrationAdminRouter(
  checkStatus: () => Promise<LenogStatusResult> = lenogIntegrationClient.checkStatus,
  getRole: (userId: string) => Promise<string | null> = async (userId) => {
    const [perm] = await db
      .select({ role: userPermissionsTable.role, isDisabled: userPermissionsTable.isDisabled })
      .from(userPermissionsTable)
      .where(eq(userPermissionsTable.userId, userId));
    return perm && !perm.isDisabled ? perm.role : null;
  },
): IRouter {
  const router: IRouter = Router();

  router.post("/lenog-integration/test", async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    if (!req.user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if ((await getRole(req.user.id)) !== "super_admin") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const result = await checkStatus();
    req.log.info(
      { ok: result.ok, stage: result.ok ? undefined : result.stage, error: result.ok ? undefined : result.error },
      "Lenog integration test",
    );
    res.json(result);
  });

  return router;
}
