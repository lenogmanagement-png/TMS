// Lenog ⇄ TMS server-to-server data connection (connection only; no data is exchanged yet).
//
// Outbound (TMS → Lenog): client_credentials token for scope los:integration, using the
// same SSO client as "Sign in with Lenog", then GET ${SSO_ISSUER}/integration/v1/status.
// The token is opaque to us and is cached until 60 s before expiry. Never log or return
// the token or the client secret.

export const LENOG_INTEGRATION_SCOPE = "los:integration";
const EXPIRY_MARGIN_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

export type LenogIntegrationSettings = {
  issuer: string;
  clientId: string;
  clientSecret: string;
};

export function getLenogIntegrationSettings(): LenogIntegrationSettings | null {
  const issuer = process.env.SSO_ISSUER;
  const clientId = process.env.SSO_CLIENT_ID;
  const clientSecret = process.env.SSO_CLIENT_SECRET;
  if (!issuer || !clientId || !clientSecret) return null;
  return { issuer: issuer.replace(/\/+$/, ""), clientId, clientSecret };
}

export type LenogStatusResult =
  | { ok: true; issuer: string; system: { id: string; name: string }; time: string }
  | { ok: false; stage: "config" | "token" | "status"; httpStatus?: number; error: string; message: string };

// What each token-endpoint error means for this connection.
const TOKEN_ERROR_MESSAGES: Record<string, string> = {
  invalid_client: "Lenog rejected the TMS client ID or secret.",
  unauthorized_client:
    "Credentials accepted, but the data connection is not ticked for TMS in Lenog yet (Systems → Edit → Data connection).",
  invalid_scope: "Lenog rejected the requested scope.",
};

export class TokenError extends Error {
  constructor(
    readonly httpStatus: number | undefined,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type CachedToken = { accessToken: string; expiresAt: number };

export function createLenogIntegrationClient(
  getSettings: () => LenogIntegrationSettings | null = getLenogIntegrationSettings,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
) {
  let cached: (CachedToken & { key: string }) | null = null;

  async function fetchToken(settings: LenogIntegrationSettings): Promise<CachedToken> {
    const basic = Buffer.from(
      `${encodeURIComponent(settings.clientId)}:${encodeURIComponent(settings.clientSecret)}`,
    ).toString("base64");
    let res: Response;
    try {
      res = await fetchImpl(`${settings.issuer}/oidc/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({ grant_type: "client_credentials", scope: LENOG_INTEGRATION_SCOPE }).toString(),
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new TokenError(undefined, "network_error", "Could not reach the Lenog token endpoint.");
    }
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const code = typeof body?.error === "string" ? body.error : "token_error";
      throw new TokenError(res.status, code, TOKEN_ERROR_MESSAGES[code] ?? `Lenog token endpoint answered ${res.status}.`);
    }
    const accessToken = body?.access_token;
    const expiresIn = body?.expires_in;
    if (typeof accessToken !== "string" || !accessToken || typeof expiresIn !== "number") {
      throw new TokenError(res.status, "invalid_token_response", "Lenog token response was missing access_token or expires_in.");
    }
    return { accessToken, expiresAt: now() + expiresIn * 1000 };
  }

  async function getToken(settings: LenogIntegrationSettings, forceRefresh = false): Promise<string> {
    const key = `${settings.issuer}\n${settings.clientId}`;
    if (!forceRefresh && cached && cached.key === key && now() < cached.expiresAt - EXPIRY_MARGIN_MS) {
      return cached.accessToken;
    }
    cached = null;
    const token = await fetchToken(settings);
    cached = { ...token, key };
    return token.accessToken;
  }

  function call(settings: LenogIntegrationSettings, path: string, token: string): Promise<Response> {
    return fetchImpl(`${settings.issuer}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }

  // GET a Lenog integration path (e.g. "/integration/v1/links") with the cached token.
  // A 401 means Lenog no longer accepts the cached token: refetch it once.
  // Throws TokenError when no token can be obtained.
  async function get(settings: LenogIntegrationSettings, path: string): Promise<Response> {
    let res = await call(settings, path, await getToken(settings));
    if (res.status === 401) {
      res = await call(settings, path, await getToken(settings, true));
      if (res.status === 401) cached = null;
    }
    return res;
  }

  async function checkStatus(): Promise<LenogStatusResult> {
    const settings = getSettings();
    if (!settings) {
      return { ok: false, stage: "config", error: "not_configured", message: "SSO_ISSUER, SSO_CLIENT_ID and SSO_CLIENT_SECRET must be set." };
    }
    try {
      const res = await get(settings, "/integration/v1/status");
      const body = (await res.json().catch(() => null)) as Record<string, any> | null;
      if (res.status !== 200 || body?.ok !== true) {
        return {
          ok: false,
          stage: "status",
          httpStatus: res.status,
          error: typeof body?.error === "string" ? body.error : "status_error",
          message: `Lenog status endpoint answered ${res.status}.`,
        };
      }
      return {
        ok: true,
        issuer: String(body.issuer ?? ""),
        system: { id: String(body.system?.id ?? ""), name: String(body.system?.name ?? "") },
        time: String(body.time ?? ""),
      };
    } catch (err) {
      if (err instanceof TokenError) {
        return { ok: false, stage: "token", httpStatus: err.httpStatus, error: err.code, message: err.message };
      }
      return { ok: false, stage: "status", error: "network_error", message: "Could not reach the Lenog status endpoint." };
    }
  }

  return {
    checkStatus,
    get: (path: string) => {
      const settings = getSettings();
      if (!settings) throw new TokenError(undefined, "not_configured", "SSO_ISSUER, SSO_CLIENT_ID and SSO_CLIENT_SECRET must be set.");
      return get(settings, path);
    },
  };
}

export const lenogIntegrationClient = createLenogIntegrationClient();
