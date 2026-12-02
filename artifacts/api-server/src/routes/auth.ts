import * as oidc from "openid-client";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  GetCurrentAuthUserResponse,
  ExchangeMobileAuthorizationCodeBody,
  ExchangeMobileAuthorizationCodeResponse,
  LogoutMobileSessionResponse,
} from "@workspace/api-zod";
import { db, usersTable, userPermissionsTable, sessionsTable, departmentsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  clearSession,
  getOidcConfig,
  getSessionId,
  createSession,
  deleteSession,
  SESSION_COOKIE,
  SESSION_TTL,
  ISSUER_URL,
  type SessionData,
} from "../lib/auth";

const OIDC_STATE_TTL = 10 * 60 * 1000; // 10 minutes

const router: IRouter = Router();

function getOrigin(req: Request): string {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host =
    req.headers["x-forwarded-host"] || req.headers["host"] || "localhost";
  return `${proto}://${host}`;
}

function setSessionCookie(res: Response, sid: string) {
  res.cookie(SESSION_COOKIE, sid, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL,
  });
}

async function storeOidcState(state: string, data: { codeVerifier: string; nonce: string; returnTo: string }) {
  await db.insert(sessionsTable).values({
    sid: `oidc:${state}`,
    sess: data as unknown as Record<string, unknown>,
    expire: new Date(Date.now() + OIDC_STATE_TTL),
  }).onConflictDoUpdate({
    target: sessionsTable.sid,
    set: {
      sess: data as unknown as Record<string, unknown>,
      expire: new Date(Date.now() + OIDC_STATE_TTL),
    },
  });
}

async function consumeOidcState(state: string): Promise<{ codeVerifier: string; nonce: string; returnTo: string } | null> {
  const [row] = await db.select().from(sessionsTable).where(eq(sessionsTable.sid, `oidc:${state}`));
  if (!row || row.expire < new Date()) {
    if (row) await db.delete(sessionsTable).where(eq(sessionsTable.sid, `oidc:${state}`));
    return null;
  }
  await db.delete(sessionsTable).where(eq(sessionsTable.sid, `oidc:${state}`));
  return row.sess as unknown as { codeVerifier: string; nonce: string; returnTo: string };
}

function getSafeReturnTo(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }
  return value;
}

async function upsertUser(claims: Record<string, unknown>) {
  const userData = {
    id: claims.sub as string,
    email: (claims.email as string) || null,
    firstName: (claims.first_name as string) || null,
    lastName: (claims.last_name as string) || null,
    profileImageUrl: (claims.profile_image_url || claims.picture) as
      | string
      | null,
  };

  const [user] = await db
    .insert(usersTable)
    .values({ ...userData })
    .onConflictDoUpdate({
      target: usersTable.id,
      set: {
        ...userData,
        updatedAt: new Date(),
      },
    })
    .returning();
  return user;
}

router.get("/auth/user", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json(GetCurrentAuthUserResponse.parse({ user: null }));
    return;
  }

  const [perm] = await db
    .select({
      role: userPermissionsTable.role,
      parentDeptId: userPermissionsTable.parentDeptId,
      subDeptId: userPermissionsTable.subDeptId,
      isMasterDepartment: userPermissionsTable.isMasterDepartment,
    })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, req.user.id));

  // If the user's department has "All Department" enabled, treat them as master department
  let effectiveIsMaster = perm?.isMasterDepartment ?? false;
  if (!effectiveIsMaster && perm?.parentDeptId) {
    const [dept] = await db
      .select({ isAllDepartment: departmentsTable.isAllDepartment })
      .from(departmentsTable)
      .where(eq(departmentsTable.id, perm.parentDeptId));
    if (dept?.isAllDepartment) effectiveIsMaster = true;
  }

  const effectiveRole = perm?.role ?? req.user.role ?? "user";

  res.json(
    GetCurrentAuthUserResponse.parse({
      user: {
        ...req.user,
        role: effectiveRole,
        parentDeptId: perm?.parentDeptId ?? null,
        subDeptId: perm?.subDeptId ?? null,
        isMasterDepartment: effectiveIsMaster,
      },
    }),
  );
});

router.get("/login", async (req: Request, res: Response) => {
  const config = await getOidcConfig();
  const callbackUrl = `${getOrigin(req)}/api/callback`;

  const returnTo = getSafeReturnTo(req.query.returnTo);

  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);

  // Store PKCE params server-side keyed by state — avoids relying on cross-site cookies
  await storeOidcState(state, { codeVerifier, nonce, returnTo });

  const redirectTo = oidc.buildAuthorizationUrl(config, {
    redirect_uri: callbackUrl,
    scope: "openid email profile offline_access",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    prompt: "login consent",
    state,
    nonce,
  });

  res.redirect(redirectTo.href);
});

// Query params are not validated because the OIDC provider may include
// parameters not expressed in the schema.
router.get("/callback", async (req: Request, res: Response) => {
  const config = await getOidcConfig();
  const callbackUrl = `${getOrigin(req)}/api/callback`;

  const incomingState = typeof req.query.state === "string" ? req.query.state : undefined;

  if (!incomingState) {
    res.redirect("/api/login");
    return;
  }

  // Retrieve and consume the PKCE params stored server-side (single-use)
  const oidcState = await consumeOidcState(incomingState);
  if (!oidcState) {
    res.redirect("/api/login");
    return;
  }

  const { codeVerifier, nonce, returnTo: storedReturnTo } = oidcState;

  const currentUrl = new URL(
    `${callbackUrl}?${new URL(req.url, `http://${req.headers.host}`).searchParams}`,
  );

  let tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers;
  try {
    tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: codeVerifier,
      expectedNonce: nonce,
      expectedState: incomingState,
      idTokenExpected: true,
    });
  } catch (err) {
    req.log.error({ err }, "OIDC authorization code grant failed");
    res.redirect("/api/login");
    return;
  }

  const returnTo = getSafeReturnTo(storedReturnTo);

  const claims = tokens.claims();
  if (!claims) {
    res.redirect("/api/login");
    return;
  }

  const dbUser = await upsertUser(
    claims as unknown as Record<string, unknown>,
  );

  const now = Math.floor(Date.now() / 1000);
  const sessionData: SessionData = {
    user: {
      id: dbUser.id,
      email: dbUser.email,
      firstName: dbUser.firstName,
      lastName: dbUser.lastName,
      profileImageUrl: dbUser.profileImageUrl,
      role: null, // roles live in user_permissions
    },
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: tokens.expiresIn() ? now + tokens.expiresIn()! : claims.exp,
  };

  const sid = await createSession(sessionData);
  setSessionCookie(res, sid);
  res.redirect(returnTo);
});

router.get("/logout", async (req: Request, res: Response) => {
  const config = await getOidcConfig();
  const origin = getOrigin(req);

  const sid = getSessionId(req);
  await clearSession(res, sid);

  const endSessionUrl = oidc.buildEndSessionUrl(config, {
    client_id: process.env.REPL_ID!,
    post_logout_redirect_uri: origin,
  });

  res.redirect(endSessionUrl.href);
});

router.post(
  "/mobile-auth/token-exchange",
  async (req: Request, res: Response) => {
    const parsed = ExchangeMobileAuthorizationCodeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Missing or invalid required parameters" });
      return;
    }

    const { code, code_verifier, redirect_uri, state, nonce } = parsed.data;

    try {
      const config = await getOidcConfig();

      const callbackUrl = new URL(redirect_uri);
      callbackUrl.searchParams.set("code", code);
      callbackUrl.searchParams.set("state", state);
      callbackUrl.searchParams.set("iss", ISSUER_URL);

      const tokens = await oidc.authorizationCodeGrant(config, callbackUrl, {
        pkceCodeVerifier: code_verifier,
        expectedNonce: nonce ?? undefined,
        expectedState: state,
        idTokenExpected: true,
      });

      const claims = tokens.claims();
      if (!claims) {
        res.status(401).json({ error: "No claims in ID token" });
        return;
      }

      const dbUser = await upsertUser(
        claims as unknown as Record<string, unknown>,
      );

      const now = Math.floor(Date.now() / 1000);
      const sessionData: SessionData = {
        user: {
          id: dbUser.id,
          email: dbUser.email,
          firstName: dbUser.firstName,
          lastName: dbUser.lastName,
          profileImageUrl: dbUser.profileImageUrl,
          role: null, // roles live in user_permissions
        },
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: tokens.expiresIn() ? now + tokens.expiresIn()! : claims.exp,
      };

      const sid = await createSession(sessionData);
      res.json(ExchangeMobileAuthorizationCodeResponse.parse({ token: sid }));
    } catch (err) {
      req.log.error({ err }, "Mobile token exchange error");
      res.status(500).json({ error: "Token exchange failed" });
    }
  },
);

router.post("/mobile-auth/logout", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  if (sid) {
    await deleteSession(sid);
  }
  res.json(LogoutMobileSessionResponse.parse({ success: true }));
});

export default router;
