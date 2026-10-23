import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { SignJWT, UnsecuredJWT, createLocalJWKSet, exportJWK, generateKeyPair, base64url } from "jose";
import {
  createLenogIntegrationAdminRouter,
  createLenogIntegrationInboundRouter,
} from "../src/routes/lenog-integration";
import { createLenogIntegrationClient } from "../src/lib/lenog-integration";

const ISSUER = "https://lenog.example/api";
const CLIENT_ID = "sys_test";
const CLIENT_SECRET = "test-secret";
const AUD = `lenog-integration:${CLIENT_ID}`;

const lenogKey = await generateKeyPair("ES256");
const foreignKey = await generateKeyPair("ES256");
const lenogJwk = { ...(await exportJWK(lenogKey.publicKey)), kid: "lenog-1", alg: "ES256", use: "sig" };
const jwks = createLocalJWKSet({ keys: [lenogJwk] });

async function listen(t: TestContext, app: express.Express) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((err) => err ? reject(err) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

async function startInbound(t: TestContext) {
  const app = express();
  app.use("/api/lenog-integration/v1", createLenogIntegrationInboundRouter({
    getSettings: () => ({ issuer: ISSUER, clientId: CLIENT_ID }),
    getKey: () => jwks,
  }));
  const base = await listen(t, app);
  return (authorization?: string) => fetch(`${base}/api/lenog-integration/v1/status`, {
    headers: authorization ? { Authorization: authorization } : {},
    redirect: "manual",
  });
}

type Overrides = {
  typ?: string; iss?: string; aud?: string; sub?: string | null; exp?: number | null;
  key?: CryptoKey; kid?: string;
};
function sign(o: Overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT({}).setProtectedHeader({ alg: "ES256", typ: o.typ ?? "los-integration+jwt", kid: o.kid ?? "lenog-1" })
    .setIssuer(o.iss ?? ISSUER).setAudience(o.aud ?? AUD).setIssuedAt(now);
  if (o.sub !== null) jwt.setSubject(o.sub ?? "lenog");
  if (o.exp !== null) jwt.setExpirationTime(o.exp ?? now + 60);
  return jwt.sign(o.key ?? lenogKey.privateKey);
}

async function expectInvalid(res: Response) {
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: "invalid_token" });
  assert.equal(res.headers.get("cache-control"), "no-store");
}

test("inbound: valid Lenog token answers 200 ok with no-store", async (t) => {
  const call = await startInbound(t);
  const res = await call(`Bearer ${await sign()}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  assert.deepEqual(await res.json(), { ok: true, system: "TMS" });
});

test("inbound: missing or malformed Authorization is rejected", async (t) => {
  const call = await startInbound(t);
  await expectInvalid(await call());
  await expectInvalid(await call("Basic abc"));
  await expectInvalid(await call("Bearer not-a-jwt"));
});

test("inbound: wrong typ, aud, iss or sub is rejected", async (t) => {
  const call = await startInbound(t);
  await expectInvalid(await call(`Bearer ${await sign({ typ: "JWT" })}`));
  await expectInvalid(await call(`Bearer ${await sign({ aud: CLIENT_ID })}`));
  await expectInvalid(await call(`Bearer ${await sign({ aud: "lenog-integration:sys_other" })}`));
  await expectInvalid(await call(`Bearer ${await sign({ iss: `${ISSUER}/` })}`));
  await expectInvalid(await call(`Bearer ${await sign({ iss: "https://evil.example/api" })}`));
  await expectInvalid(await call(`Bearer ${await sign({ sub: "someone-else" })}`));
  await expectInvalid(await call(`Bearer ${await sign({ sub: null })}`));
});

test("inbound: expired token and token without exp are rejected", async (t) => {
  const call = await startInbound(t);
  await expectInvalid(await call(`Bearer ${await sign({ exp: Math.floor(Date.now() / 1000) - 5 })}`));
  await expectInvalid(await call(`Bearer ${await sign({ exp: null })}`));
});

test("inbound: token signed by a foreign key is rejected", async (t) => {
  const call = await startInbound(t);
  await expectInvalid(await call(`Bearer ${await sign({ key: foreignKey.privateKey })}`));
  await expectInvalid(await call(`Bearer ${await sign({ key: foreignKey.privateKey, kid: "unknown" })}`));
});

test("inbound: alg none and HS256 are rejected", async (t) => {
  const call = await startInbound(t);
  const claims = { iss: ISSUER, aud: AUD, sub: "lenog", exp: Math.floor(Date.now() / 1000) + 60 };
  const none = new UnsecuredJWT(claims).encode();
  await expectInvalid(await call(`Bearer ${none}`));
  const header = base64url.encode(JSON.stringify({ alg: "none", typ: "los-integration+jwt" }));
  await expectInvalid(await call(`Bearer ${header}.${none.split(".")[1]}.`));
  // HS256 keyed with the public JWK (classic alg-confusion attempt) and with a random secret.
  for (const secret of [new TextEncoder().encode(JSON.stringify(lenogJwk)), new TextEncoder().encode("x".repeat(32))]) {
    const hs = await new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "los-integration+jwt", kid: "lenog-1" }).sign(secret);
    await expectInvalid(await call(`Bearer ${hs}`));
  }
});

// ---- Outbound (TMS → Lenog) ----

type Call = { url: string; init?: RequestInit };
function fakeLenog(handlers: { token: (n: number) => Response; status: (token: string, n: number) => Response }) {
  const calls: Call[] = [];
  let tokenCalls = 0;
  let statusCalls = 0;
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url) === `${ISSUER}/oidc/token`) return handlers.token(++tokenCalls);
    if (String(url) === `${ISSUER}/integration/v1/status`) {
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      return handlers.status(auth.replace(/^Bearer /, ""), ++statusCalls);
    }
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  return { fetchImpl, calls, get tokenCalls() { return tokenCalls; }, get statusCalls() { return statusCalls; } };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const settings = () => ({ issuer: ISSUER, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
const statusOk = { ok: true, issuer: ISSUER, system: { id: "sys_test", name: "TMS" }, time: "2026-10-23T00:00:00Z" };

test("outbound: client_credentials request shape, then status with Bearer", async () => {
  const lenog = fakeLenog({
    token: (n) => json(200, { access_token: `tok-${n}`, token_type: "Bearer", expires_in: 600, scope: "los:integration" }),
    status: (token) => token === "tok-1" ? json(200, statusOk) : json(401, { error: "invalid_token" }),
  });
  const client = createLenogIntegrationClient(settings, lenog.fetchImpl);
  assert.deepEqual(await client.checkStatus(), statusOk);
  const tokenReq = lenog.calls[0];
  assert.equal(tokenReq.init?.method, "POST");
  const headers = new Headers(tokenReq.init?.headers);
  assert.equal(headers.get("authorization"), `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`);
  assert.equal(headers.get("content-type"), "application/x-www-form-urlencoded");
  const body = new URLSearchParams(String(tokenReq.init?.body));
  assert.equal(body.get("grant_type"), "client_credentials");
  assert.equal(body.get("scope"), "los:integration");
  assert.equal(body.get("client_secret"), null);
});

test("outbound: token is cached until 60 s before expiry", async () => {
  let clock = 1_000_000;
  const lenog = fakeLenog({
    token: (n) => json(200, { access_token: `tok-${n}`, token_type: "Bearer", expires_in: 600 }),
    status: () => json(200, statusOk),
  });
  const client = createLenogIntegrationClient(settings, lenog.fetchImpl, () => clock);
  await client.checkStatus();
  clock += 539_000; // 61 s before expiry: still cached
  await client.checkStatus();
  assert.equal(lenog.tokenCalls, 1);
  clock += 1_000; // exactly 60 s before expiry: refetch
  await client.checkStatus();
  assert.equal(lenog.tokenCalls, 2);
  assert.equal(lenog.statusCalls, 3);
});

test("outbound: a 401 from the status API refetches the token once", async () => {
  const lenog = fakeLenog({
    token: (n) => json(200, { access_token: `tok-${n}`, token_type: "Bearer", expires_in: 600 }),
    status: (token) => token === "tok-2" ? json(200, statusOk) : json(401, { error: "invalid_token" }),
  });
  const client = createLenogIntegrationClient(settings, lenog.fetchImpl);
  assert.equal((await client.checkStatus()).ok, true);
  assert.equal(lenog.tokenCalls, 2);
  assert.equal(lenog.statusCalls, 2);
});

test("outbound: a second 401 is reported, not retried again", async () => {
  const lenog = fakeLenog({
    token: (n) => json(200, { access_token: `tok-${n}`, token_type: "Bearer", expires_in: 600 }),
    status: () => json(401, { error: "invalid_token" }),
  });
  const client = createLenogIntegrationClient(settings, lenog.fetchImpl);
  const result = await client.checkStatus();
  assert.deepEqual({ ...result, message: undefined }, { ok: false, stage: "status", httpStatus: 401, error: "invalid_token", message: undefined });
  assert.equal(lenog.tokenCalls, 2);
  assert.equal(lenog.statusCalls, 2);
});

test("outbound: token endpoint errors are mapped and nothing secret is returned", async () => {
  for (const [status, error] of [[401, "invalid_client"], [400, "unauthorized_client"], [400, "invalid_scope"]] as const) {
    const lenog = fakeLenog({ token: () => json(status, { error }), status: () => json(200, statusOk) });
    const result = await createLenogIntegrationClient(settings, lenog.fetchImpl).checkStatus();
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.stage, "token");
    assert.equal(result.error, error);
    assert.equal(result.httpStatus, status);
    assert.equal(lenog.statusCalls, 0);
    assert.ok(!JSON.stringify(result).includes(CLIENT_SECRET));
  }
});

test("outbound: missing configuration is reported without calling Lenog", async () => {
  const lenog = fakeLenog({ token: () => json(500, {}), status: () => json(500, {}) });
  const result = await createLenogIntegrationClient(() => null, lenog.fetchImpl).checkStatus();
  assert.equal(result.ok, false);
  assert.equal(lenog.calls.length, 0);
});

// ---- Admin test endpoint ----

async function startAdmin(t: TestContext, role: string | null, user = true) {
  let checks = 0;
  const app = express();
  app.use((req, _res, next) => {
    (req as any).log = { info() {}, error() {}, warn() {} };
    if (user) (req as any).user = { id: "u1" };
    next();
  });
  app.use(createLenogIntegrationAdminRouter(async () => { checks += 1; return { ok: true, ...statusOk }; }, async () => role));
  const base = await listen(t, app);
  return { post: () => fetch(`${base}/lenog-integration/test`, { method: "POST" }), get checks() { return checks; } };
}

test("admin test: only Super Admins can run it", async (t) => {
  const anon = await startAdmin(t, null, false);
  assert.equal((await anon.post()).status, 401);
  for (const role of ["user", "admin", null]) {
    const s = await startAdmin(t, role);
    assert.equal((await s.post()).status, 403);
    assert.equal(s.checks, 0);
  }
  const sa = await startAdmin(t, "super_admin");
  const res = await sa.post();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), statusOk);
  assert.equal(sa.checks, 1);
});
