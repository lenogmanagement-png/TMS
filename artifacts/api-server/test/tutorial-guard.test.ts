import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { once } from "node:events";
import express from "express";
import cookieParser from "cookie-parser";
import { tutorialWriteGuard } from "../src/middlewares/tutorial";

/** An app with the guard in front of a few routes that would save something. */
async function startApp(t: TestContext) {
  const reached: string[] = [];
  const app = express();
  app.use(cookieParser());
  app.use(tutorialWriteGuard);
  app.all(/^\/api\/.*/, (req, res) => {
    reached.push(`${req.method} ${req.path}`);
    res.json({ ok: true });
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((err) => err ? reject(err) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const call = (method: string, path: string, inLesson = true) =>
    fetch(`${base}${path}`, { method, headers: inLesson ? { Cookie: "tms_tutorial=1" } : {} });
  return { call, reached };
}

test("a lesson's cookie refuses every write to the API, whatever the route", async (t) => {
  const app = await startApp(t);
  for (const [method, path] of [
    ["POST", "/api/tasks"],
    ["PATCH", "/api/tasks/abc"],
    ["DELETE", "/api/tasks/abc"],
    ["PUT", "/api/strategic-data/ap_rows"],
    ["POST", "/api/tasks/bulk?x=1"],
  ]) {
    const res = await app.call(method, path);
    assert.equal(res.status, 403, `${method} ${path}`);
    assert.match((await res.json()).error, /tutorial is running/);
  }
  assert.deepEqual(app.reached, []);
});

test("reads, tutorial progress and sign in still pass during a lesson", async (t) => {
  const app = await startApp(t);
  for (const [method, path] of [
    ["GET", "/api/tasks"],
    ["POST", "/api/tutorial/progress"],
    ["POST", "/api/auth/email-login"],
    ["POST", "/api/mobile-auth/logout"],
  ]) {
    assert.equal((await app.call(method, path)).status, 200, `${method} ${path}`);
  }
  assert.equal(app.reached.length, 4);
});

test("without the cookie nothing changes", async (t) => {
  const app = await startApp(t);
  assert.equal((await app.call("POST", "/api/tasks", false)).status, 200);
  assert.equal((await app.call("DELETE", "/api/tasks/abc", false)).status, 200);
});
