import * as oidc from "openid-client";
import { Router, type IRouter, type Request, type Response } from "express";
import { db, usersTable, userPermissionsTable, sessionsTable } from "@workspace/db";
import { accessRequestsTable } from "@workspace/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  createSession,
  SESSION_COOKIE,
  type SessionData,
} from "../lib/auth";

// "Sign in with Lenog" — Lenog Operating System is the staff SSO hub (OIDC provider).
// Configured entirely through Replit Secrets; the routes answer 503 until they are set.
// Lenog only issues codes to users the superadmin granted access to THIS system, so
// that grant is the approval: we create/activate accounts ourselves but keep our own
// rejected/disabled blocks and never take roles from the token.
//
// NOTE: this deployment is a separate second instance, distinct from the original
// Task Management System at lenogtms.replit.app. It gets its own Lenog Client ID,
// its own access list and its own redirect URIs - never reuse that registration's.

const LENOG_STATE_TTL = 10 * 60 * 1000; // 10 minutes
// Lenog removes access centrally, so sessions it starts must end within 1 day.
const LENOG_SESSION_MAX_AGE = 24 * 60 * 60 * 1000;
const LOWEST_ROLE = "user";

const router: IRouter = Router();

type LenogSettings = {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

function getLenogSettings(): LenogSettings | null {
  const issuer = process.env.SSO_ISSUER;
  const clientId = process.env.SSO_CLIENT_ID;
  const clientSecret = process.env.SSO_CLIENT_SECRET;
  // Always explicit, never derived from the request host: behind Replit's proxy
  // req.protocol reports http, and Lenog rejects a http:// redirect_uri outright.
  const redirectUri = process.env.SSO_REDIRECT_URI;
  if (!issuer || !clientId || !clientSecret || !redirectUri) return null;
  return { issuer, clientId, clientSecret, redirectUri };
}

let lenogConfig: oidc.Configuration | null = null;

async function getLenogConfig(settings: LenogSettings): Promise<oidc.Configuration> {
  if (!lenogConfig) {
    lenogConfig = await oidc.discovery(
      new URL(settings.issuer),
      settings.clientId,
      undefined,
      oidc.ClientSecretBasic(settings.clientSecret),
    );
  }
  return lenogConfig;
}

type LenogState = { codeVerifier: string; nonce: string; returnTo?: string };

// Where to land after sign-in. Only a task page is allowed (the Lenog Portal links to
// tasks this way); anything else falls back to the dashboard, so this is never an
// open redirect.
const RETURN_TO_RE = /^\/tasks\/[A-Za-z0-9_-]{1,64}$/;
export function safeReturnTo(value: unknown): string | undefined {
  return typeof value === "string" && RETURN_TO_RE.test(value) ? value : undefined;
}

async function storeLenogState(state: string, data: LenogState) {
  await db.insert(sessionsTable).values({
    sid: `lenog:${state}`,
    sess: data as unknown as Record<string, unknown>,
    expire: new Date(Date.now() + LENOG_STATE_TTL),
  });
}

async function consumeLenogState(state: string): Promise<LenogState | null> {
  const [row] = await db
    .delete(sessionsTable)
    .where(eq(sessionsTable.sid, `lenog:${state}`))
    .returning();
  if (!row || row.expire < new Date()) return null;
  return row.sess as unknown as LenogState;
}

// The landing page reads ?lenog=<reason> to explain why sign-in did not complete.
function finish(res: Response, reason: "rejected" | "denied" | "disabled" | "error") {
  res.redirect(`/?lenog=${reason}`);
}

router.get("/auth/lenog/login", async (req: Request, res: Response) => {
  const settings = getLenogSettings();
  if (!settings) {
    res.status(503).send("Sign in with Lenog is not configured.");
    return;
  }

  let config: oidc.Configuration;
  try {
    config = await getLenogConfig(settings);
  } catch (err) {
    req.log.error({ err }, "Lenog OIDC discovery failed");
    finish(res, "error");
    return;
  }

  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);

  const returnTo = safeReturnTo(req.query.returnTo);
  await storeLenogState(state, { codeVerifier, nonce, ...(returnTo && { returnTo }) });

  const redirectTo = oidc.buildAuthorizationUrl(config, {
    redirect_uri: settings.redirectUri,
    scope: "openid email profile",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
    nonce,
  });

  res.redirect(redirectTo.href);
});

router.get("/auth/lenog/callback", async (req: Request, res: Response) => {
  const settings = getLenogSettings();
  if (!settings) {
    finish(res, "error");
    return;
  }

  const state = typeof req.query.state === "string" ? req.query.state : undefined;
  const stored = state ? await consumeLenogState(state) : null;

  // Lenog sends error=access_denied when the superadmin hasn't granted TMS access.
  // Never bounce back to Lenog here: it would redirect straight back and loop.
  if (typeof req.query.error === "string") {
    finish(res, req.query.error === "access_denied" ? "denied" : "error");
    return;
  }

  if (!state || !stored) {
    finish(res, "error");
    return;
  }

  let tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers;
  try {
    const config = await getLenogConfig(settings);
    const currentUrl = new URL(settings.redirectUri);
    currentUrl.search = new URL(req.url, "http://localhost").search;
    tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: stored.codeVerifier,
      expectedNonce: stored.nonce,
      expectedState: state,
      idTokenExpected: true,
    });
  } catch (err) {
    req.log.error({ err }, "Lenog authorization code grant failed");
    const denied = err instanceof oidc.ResponseBodyError && err.error === "access_denied";
    finish(res, denied ? "denied" : "error");
    return;
  }

  const claims = tokens.claims();
  const sub = typeof claims?.sub === "string" ? claims.sub : null;
  const email = typeof claims?.email === "string" ? claims.email.trim().toLowerCase() : null;
  if (!claims || !sub || !email || claims.email_verified !== true) {
    req.log.warn("Lenog ID token is missing sub or a verified email");
    finish(res, "error");
    return;
  }
  const name = typeof claims.name === "string" ? claims.name.trim() : "";

  let user: typeof usersTable.$inferSelect | undefined;
  try {
    // Link by Lenog sub first, then by email (case-insensitive). Roles never come from the token.
    [user] = await db.select().from(usersTable).where(eq(usersTable.lenogSub, sub));

    if (!user) {
      const [byEmail] = await db
        .select()
        .from(usersTable)
        .where(sql`lower(${usersTable.email}) = ${email}`);

      if (byEmail) {
        if (byEmail.lenogSub && byEmail.lenogSub !== sub) {
          req.log.warn({ userId: byEmail.id }, "Email already linked to a different Lenog account");
          finish(res, "error");
          return;
        }
        [user] = await db
          .update(usersTable)
          .set({ lenogSub: sub })
          .where(eq(usersTable.id, byEmail.id))
          .returning();
      } else {
        // Unknown to TMS: create an active account with the lowest role (no department yet).
        const [firstName, ...rest] = name.split(/\s+/).filter(Boolean);
        user = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(usersTable)
            .values({
              email,
              firstName: firstName ?? null,
              lastName: rest.join(" ") || null,
              lenogSub: sub,
            })
            .returning();
          await tx
            .insert(userPermissionsTable)
            .values({ userId: created.id, canCreate: false, role: LOWEST_ROLE, isDisabled: false });
          return created;
        });
      }
    }
  } catch (err) {
    req.log.error({ err }, "Linking Lenog user failed");
    finish(res, "error");
    return;
  }

  if (!user) {
    finish(res, "error");
    return;
  }

  const userId = user.id;

  const [permRow] = await db
    .select({ isDisabled: userPermissionsTable.isDisabled })
    .from(userPermissionsTable)
    .where(eq(userPermissionsTable.userId, userId));
  if (permRow?.isDisabled) {
    finish(res, "disabled");
    return;
  }

  if (user.approvalStatus === "pending") {
    const [latestRequest] = await db
      .select({ status: accessRequestsTable.status })
      .from(accessRequestsTable)
      .where(eq(accessRequestsTable.userId, userId))
      .orderBy(desc(accessRequestsTable.createdAt))
      .limit(1);
    if (latestRequest?.status === "rejected") {
      finish(res, "rejected");
      return;
    }

    // Lenog's access grant approves a pending account, the same as an admin approval.
    await db.transaction(async (tx) => {
      await tx.update(usersTable).set({ approvalStatus: "approved" }).where(eq(usersTable.id, userId));
      await tx
        .insert(userPermissionsTable)
        .values({ userId, canCreate: false, role: LOWEST_ROLE, isDisabled: false })
        .onConflictDoNothing();
      await tx
        .update(accessRequestsTable)
        .set({ status: "approved" })
        .where(and(eq(accessRequestsTable.userId, userId), eq(accessRequestsTable.status, "pending")));
    });
  }

  // Same session shape as email/password login, plus an absolute 1-day expiry:
  // authMiddleware drops a session past expires_at when it has no refresh token.
  const sessionData: SessionData = {
    user: {
      id: user.id,
      email: user.email ?? null,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      profileImageUrl: user.profileImageUrl ?? null,
      role: null,
    },
    access_token: "",
    expires_at: Math.floor((Date.now() + LENOG_SESSION_MAX_AGE) / 1000),
  };

  const sid = await createSession(sessionData);
  res.cookie(SESSION_COOKIE, sid, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: LENOG_SESSION_MAX_AGE,
  });
  res.redirect(safeReturnTo(stored.returnTo) ?? "/dashboard");
});

export default router;
