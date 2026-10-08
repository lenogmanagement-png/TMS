import assert from "node:assert/strict";
import { after, beforeEach, test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import { createDevAuthRouter } from "../src/routes/dev-auth";
import { getDevLoginCodeHash, isDevSessionValid } from "../src/lib/dev-login";

const TEST_CODE = "test-developer-code";
const originalCode = process.env.DEV_LOGIN_CODE;
beforeEach(() => { process.env.DEV_LOGIN_CODE = TEST_CODE; });
after(() => {
  if (originalCode === undefined) delete process.env.DEV_LOGIN_CODE;
  else process.env.DEV_LOGIN_CODE = originalCode;
});

const developer = {
  id: "dev-login", email: null, firstName: "Developer", lastName: null,
  profileImageUrl: null, role: "super_admin", isMasterDepartment: true,
  parentDeptId: null, subDeptId: null,
};

async function startApp(t: TestContext, allowed = true) {
  let sessionsCreated = 0;
  const app = express();
  app.use(express.json());
  app.use(createDevAuthRouter(async () => {
    sessionsCreated += 1;
    return allowed ? { user: developer, sid: "test-session-id" } : null;
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((err) => err ? reject(err) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  return {
    get sessionsCreated() { return sessionsCreated; },
    status: () => fetch(`${base}/auth/dev-login/status`),
    login: (body: unknown, extraHeaders = {}) => fetch(`${base}/auth/dev-login`, {
      method: "POST", headers: { "Content-Type": "application/json", ...extraHeaders }, body: JSON.stringify(body),
    }),
    base,
  };
}

test("unset secret disables login without issuing a session or exposing a code", async (t) => {
  delete process.env.DEV_LOGIN_CODE;
  const app = await startApp(t);
  const status = await app.status();
  assert.deepEqual(await status.json(), { enabled: false });
  assert.equal(status.headers.get("cache-control"), "no-store");
  const res = await app.login({ code: TEST_CODE });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(app.sessionsCreated, 0);
});

test("configured status exposes only availability", async (t) => {
  const app = await startApp(t);
  assert.deepEqual(await (await app.status()).json(), { enabled: true });
});

test("valid code issues a private one-hour session and the developer identity", async (t) => {
  const app = await startApp(t);
  const res = await app.login({ code: TEST_CODE }, { "X-Forwarded-Proto": "https" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { user: developer });
  const cookie = res.headers.get("set-cookie") ?? "";
  for (const expected of ["sid=test-session-id", "HttpOnly", "Secure", "SameSite=Lax", "Max-Age=3600", "Path=/"]) {
    assert.ok(cookie.includes(expected), `cookie includes ${expected}`);
  }
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(app.sessionsCreated, 1);
});

test("invalid, case-changed, and whitespace-changed codes cannot create sessions", async (t) => {
  const app = await startApp(t);
  for (const code of ["wrong", TEST_CODE.toUpperCase(), ` ${TEST_CODE}`, `${TEST_CODE} `]) {
    const res = await app.login({ code });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("set-cookie"), null);
  }
  assert.equal(app.sessionsCreated, 0);
});

test("the same configured code can be reused after a session expires", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const app = await startApp(t);
  const initialHash = getDevLoginCodeHash();
  for (let signIn = 0; signIn < 3; signIn += 1) {
    const res = await app.login({ code: TEST_CODE });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { user: developer });
    assert.equal(getDevLoginCodeHash(), initialHash);
    t.mock.timers.tick(60 * 60 * 1000 + 1);
  }
  assert.equal(app.sessionsCreated, 3);
});

test("malformed bodies cannot create sessions", async (t) => {
  const app = await startApp(t);
  for (const body of [{}, { code: 123 }, { code: "" }, { code: "x".repeat(4097) }]) {
    assert.equal((await app.login(body)).status, 400);
  }
  assert.equal(app.sessionsCreated, 0);
});

test("HTML form submissions are rejected", async (t) => {
  const app = await startApp(t);
  const res = await fetch(`${app.base}/auth/dev-login`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: TEST_CODE }),
  });
  assert.equal(res.status, 415);
  assert.equal(app.sessionsCreated, 0);
});

test("five failed attempts block more guesses, including a correct code", async (t) => {
  const app = await startApp(t);
  for (let i = 0; i < 5; i += 1) assert.equal((await app.login({ code: "wrong" })).status, 401);
  const res = await app.login({ code: TEST_CODE });
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("retry-after")) > 0);
  assert.equal(app.sessionsCreated, 0);
});

test("rate limit expires after fifteen minutes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const app = await startApp(t);
  for (let i = 0; i < 5; i += 1) await app.login({ code: "wrong" });
  t.mock.timers.tick(15 * 60 * 1000 + 1);
  assert.equal((await app.login({ code: TEST_CODE })).status, 200);
});

test("disabled developer accounts do not get a cookie", async (t) => {
  const app = await startApp(t, false);
  const res = await app.login({ code: TEST_CODE });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("set-cookie"), null);
});

test("changing or removing the secret revokes developer sessions only", () => {
  const hash = getDevLoginCodeHash();
  assert.ok(hash);
  assert.ok(isDevSessionValid(hash));
  process.env.DEV_LOGIN_CODE = "different-test-code";
  assert.equal(isDevSessionValid(hash), false);
  assert.ok(isDevSessionValid(undefined));
  delete process.env.DEV_LOGIN_CODE;
  assert.equal(isDevSessionValid(hash), false);
  assert.ok(isDevSessionValid(undefined));
});
