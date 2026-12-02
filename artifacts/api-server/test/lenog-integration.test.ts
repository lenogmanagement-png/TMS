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
import { safeReturnTo } from "../src/routes/lenog-auth";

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

const ODOS_CLIENT = "sys_odos";
const fakeHandlers = {
  tasks: (_req: express.Request, res: express.Response) => { res.json({ items: [], nextCursor: null, served: "tasks" }); },
  attendance: (_req: express.Request, res: express.Response) => { res.json({ items: [], nextCursor: null, served: "attendance" }); },
  "routine-work": (_req: express.Request, res: express.Response) => { res.json({ items: [], nextCursor: null }); },
  workload: (_req: express.Request, res: express.Response) => { res.json({ items: [], nextCursor: null }); },
};

async function startServer(t: TestContext) {
  const app = express();
  app.use("/api/lenog-integration/v1", createLenogIntegrationInboundRouter({
    getSettings: () => ({ issuer: ISSUER, clientId: CLIENT_ID }),
    getKey: () => jwks,
    allowlist: { [ODOS_CLIENT]: ["tasks"] },
    handlers: fakeHandlers,
    openTasksHandler: (req, res) => { res.json({ served: "open-tasks", sub: req.params.lenogSub, email: req.query.email ?? null }); },
  }));
  const base = await listen(t, app);
  return (path: string, authorization?: string) => fetch(`${base}/api/lenog-integration/v1${path}`, {
    headers: authorization ? { Authorization: authorization } : {},
    redirect: "manual",
  });
}

async function startInbound(t: TestContext) {
  const call = await startServer(t);
  return (authorization?: string) => call("/status", authorization);
}

type Overrides = {
  typ?: string; iss?: string; aud?: string; sub?: string | null; exp?: number | null;
  key?: CryptoKey; kid?: string; claims?: Record<string, unknown>;
};
function sign(o: Overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT(o.claims ?? {}).setProtectedHeader({ alg: "ES256", typ: o.typ ?? "los-integration+jwt", kid: o.kid ?? "lenog-1" })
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

// ---- Relay data requests (Lenog relay v2) ----

let jtiCounter = 0;
function relayClaims(overrides: Record<string, unknown> = {}) {
  return {
    caller: { id: 3, clientId: ODOS_CLIENT, name: "ODOS" },
    resource: "tasks",
    htm: "GET",
    htu: "/tasks?updatedSince=2026-10-01T00%3A00%3A00Z&limit=100",
    jti: `jti-${++jtiCounter}-${Date.now()}`,
    ...overrides,
  };
}
const TASKS_PATH = "/tasks?updatedSince=2026-10-01T00%3A00%3A00Z&limit=100";

test("relay: a bound, allowlisted request reaches the data handler", async (t) => {
  const call = await startServer(t);
  const res = await call(TASKS_PATH, `Bearer ${await sign({ claims: relayClaims() })}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal((await res.json()).served, "tasks");
  // No query: htu is the bare path.
  const bare = await call("/tasks", `Bearer ${await sign({ claims: relayClaims({ htu: "/tasks" }) })}`);
  assert.equal(bare.status, 200);
});

test("relay: htu must match the received path and query byte-for-byte", async (t) => {
  const call = await startServer(t);
  for (const htu of [
    "/tasks?updatedSince=2026-10-01T00:00:00Z&limit=100", // decoded form
    "/tasks?limit=100&updatedSince=2026-10-01T00%3A00%3A00Z", // reordered
    "/tasks?updatedSince=2026-10-01T00%3A00%3A00Z&limit=500",
    "/tasks",
    "/api/lenog-integration/v1" + TASKS_PATH,
    "/attendance?updatedSince=2026-10-01T00%3A00%3A00Z&limit=100",
  ]) {
    await expectInvalid(await call(TASKS_PATH, `Bearer ${await sign({ claims: relayClaims({ htu }) })}`));
  }
});

test("relay: missing caller, resource, htm or jti, or a mismatched resource, is rejected", async (t) => {
  const call = await startServer(t);
  const bad = [
    { caller: undefined }, { caller: { id: 3, name: "ODOS" } }, { caller: "sys_odos" },
    { resource: undefined }, { resource: "attendance" },
    { htm: undefined }, { htm: "POST" },
    { jti: undefined }, { jti: "" },
  ];
  for (const overrides of bad) {
    await expectInvalid(await call(TASKS_PATH, `Bearer ${await sign({ claims: relayClaims(overrides) })}`));
  }
  // A token for /attendance can't be used on /tasks, and vice versa.
  const forAttendance = await sign({ claims: relayClaims({ resource: "attendance", htu: "/attendance" }) });
  await expectInvalid(await call("/tasks", `Bearer ${forAttendance}`));
});

test("relay: data endpoints still enforce every /status rule", async (t) => {
  const call = await startServer(t);
  await expectInvalid(await call(TASKS_PATH));
  await expectInvalid(await call(TASKS_PATH, `Bearer ${await sign({ claims: relayClaims(), typ: "JWT" })}`));
  await expectInvalid(await call(TASKS_PATH, `Bearer ${await sign({ claims: relayClaims(), sub: "odos" })}`));
  await expectInvalid(await call(TASKS_PATH, `Bearer ${await sign({ claims: relayClaims(), key: foreignKey.privateKey })}`));
  await expectInvalid(await call(TASKS_PATH, `Bearer ${await sign({ claims: relayClaims(), exp: Math.floor(Date.now() / 1000) - 1 })}`));
});

test("relay: a replayed jti is rejected", async (t) => {
  const call = await startServer(t);
  const token = await sign({ claims: relayClaims() });
  assert.equal((await call(TASKS_PATH, `Bearer ${token}`)).status, 200);
  await expectInvalid(await call(TASKS_PATH, `Bearer ${token}`));
});

test("relay: callers are allowlisted by clientId and resource, never by name", async (t) => {
  const call = await startServer(t);
  const notListed = await sign({ claims: relayClaims({ resource: "attendance", htu: "/attendance" }) });
  let res = await call("/attendance", `Bearer ${notListed}`);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "forbidden_resource" });
  const impostor = await sign({ claims: relayClaims({ caller: { id: 3, clientId: "sys_other", name: "ODOS" } }) });
  res = await call(TASKS_PATH, `Bearer ${impostor}`);
  assert.equal(res.status, 403);
});

test("relay: unknown resources get a JSON 404, never a redirect", async (t) => {
  const call = await startServer(t);
  const res = await call("/contracts");
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: "not_found" });
});

// ---- Lenog's own per-person reads (Portal home page) ----

const OPEN_PATH = "/people/acc_123/open-tasks?email=alice%40example.com";
function selfClaims(overrides: Record<string, unknown> = {}) {
  return { resource: "open-tasks", htm: "GET", htu: OPEN_PATH, jti: `self-${++jtiCounter}-${Date.now()}`, ...overrides };
}

test("open tasks: a bound Lenog token reaches the handler for exactly that person", async (t) => {
  const call = await startServer(t);
  const res = await call(OPEN_PATH, `Bearer ${await sign({ claims: selfClaims() })}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { served: "open-tasks", sub: "acc_123", email: "alice@example.com" });
});

test("open tasks: a token for one person can't read another, and htu is byte-for-byte", async (t) => {
  const call = await startServer(t);
  for (const htu of [
    "/people/acc_999/open-tasks?email=alice%40example.com",
    "/people/acc_123/open-tasks?email=alice@example.com",
    "/people/acc_123/open-tasks",
  ]) {
    await expectInvalid(await call(OPEN_PATH, `Bearer ${await sign({ claims: selfClaims({ htu }) })}`));
  }
  // Token bound to acc_123 replayed on acc_999's path.
  const token = await sign({ claims: selfClaims() });
  await expectInvalid(await call("/people/acc_999/open-tasks?email=alice%40example.com", `Bearer ${token}`));
});

test("open tasks: relayed tokens (with a caller), wrong resource, missing jti or replay are rejected", async (t) => {
  const call = await startServer(t);
  for (const overrides of [
    { caller: { id: 3, clientId: ODOS_CLIENT, name: "ODOS" } },
    { resource: "tasks" }, { resource: undefined },
    { htm: "POST" }, { jti: undefined }, { jti: "" },
  ]) {
    await expectInvalid(await call(OPEN_PATH, `Bearer ${await sign({ claims: selfClaims(overrides) })}`));
  }
  await expectInvalid(await call(OPEN_PATH));
  await expectInvalid(await call(OPEN_PATH, `Bearer ${await sign({ claims: selfClaims(), key: foreignKey.privateKey })}`));
  await expectInvalid(await call(OPEN_PATH, `Bearer ${await sign({ claims: selfClaims(), aud: "lenog-integration:sys_other" })}`));
  const token = await sign({ claims: selfClaims() });
  assert.equal((await call(OPEN_PATH, `Bearer ${token}`)).status, 200);
  await expectInvalid(await call(OPEN_PATH, `Bearer ${token}`));
  // An open-tasks token can't be used on a relay data endpoint either.
  await expectInvalid(await call("/tasks", `Bearer ${await sign({ claims: selfClaims({ htu: "/tasks" }) })}`));
});

test("sign-in returnTo only allows a task page", () => {
  assert.equal(safeReturnTo("/tasks/3f2a-b9"), "/tasks/3f2a-b9");
  for (const bad of ["https://evil.example/tasks/1", "//evil.example", "/tasks/", "/tasks/1/../../admin", "/dashboard", "/tasks/a?x=1", ["/tasks/1"], undefined]) {
    assert.equal(safeReturnTo(bad), undefined, String(bad));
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
  app.use(createLenogIntegrationAdminRouter(
    async () => { checks += 1; return { ok: true, ...statusOk }; },
    async () => role,
    async () => { checks += 1; return { ok: false, error: "no_link", message: "none" }; },
  ));
  const base = await listen(t, app);
  return {
    post: (path = "/lenog-integration/test") => fetch(`${base}${path}`, { method: "POST" }),
    get checks() { return checks; },
  };
}

test("admin test: only Super Admins can run it", async (t) => {
  const anon = await startAdmin(t, null, false);
  assert.equal((await anon.post()).status, 401);
  assert.equal((await anon.post("/lenog-integration/odos-sync")).status, 401);
  for (const role of ["user", "admin", null]) {
    const s = await startAdmin(t, role);
    assert.equal((await s.post()).status, 403);
    assert.equal((await s.post("/lenog-integration/odos-sync")).status, 403);
    assert.equal(s.checks, 0);
  }
  const sa = await startAdmin(t, "super_admin");
  const res = await sa.post();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), statusOk);
  assert.equal(sa.checks, 1);
  const sync = await sa.post("/lenog-integration/odos-sync");
  assert.equal(sync.status, 200);
  assert.equal((await sync.json()).error, "no_link");
});
