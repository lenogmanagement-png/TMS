import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import express from "express";
import nodemailer from "nodemailer";
import { Storage } from "@google-cloud/storage";
import { createExportWorkbook } from "@workspace/task-bulk/export";

test("Excel exports preserve column order, values, blanks, and literal formula-like text", async () => {
  const rows = [
    { "AP ID": "OPS-AP-001", Status: "On Hold", "Due Date": "", "Progress (%)": "", Remarks: "=1+1" },
    { "AP ID": "OPS-AP-002", Status: "Ongoing", "Due Date": "2026-12-01", "Progress (%)": 0, Remarks: "Line 1\nLine 2" },
  ];
  const workbook = createExportWorkbook(rows, "Action Plan");
  await workbook.xlsx.load(await workbook.xlsx.writeBuffer());
  const sheet = workbook.getWorksheet("Action Plan");
  assert.deepEqual(sheet.getRow(1).values.slice(1), Object.keys(rows[0]));
  assert.deepEqual(sheet.getRow(2).values.slice(1), Object.values(rows[0]));
  assert.deepEqual(sheet.getRow(3).values.slice(1), Object.values(rows[1]));
  assert.equal(sheet.getCell("E2").type, 3); // String, not Formula.
  assert.equal(sheet.getCell("E2").formula, undefined);
});

test("Excel export handles empty results and additional columns without corrupting the workbook", async () => {
  const empty = createExportWorkbook([], "Master List");
  await empty.xlsx.load(await empty.xlsx.writeBuffer());
  assert.equal(empty.getWorksheet("Master List").rowCount, 0);
  const workbook = createExportWorkbook([{ Description: "First" }, { Description: "Second", Priority: "High" }], "Master List");
  await workbook.xlsx.load(await workbook.xlsx.writeBuffer());
  const sheet = workbook.getWorksheet("Master List");
  assert.deepEqual(sheet.getRow(1).values.slice(1), ["Description", "Priority"]);
  assert.equal(sheet.getCell("B2").value, null);
  assert.equal(sheet.getCell("B3").value, "High");
});

test("ExcelJS resolves a patched CommonJS-compatible UUID implementation", () => {
  const require = createRequire(import.meta.url);
  const excelRequire = createRequire(require.resolve("exceljs", {
    paths: [new URL("../../../lib/task-bulk/", import.meta.url).pathname],
  }));
  const uuid = excelRequire("uuid");
  assert.equal(uuid.validate(uuid.v4()), true);
  assert.throws(() => uuid.v5("example", uuid.v5.DNS, new Uint8Array(8)), RangeError);
});

test("upgraded Nodemailer composes reset emails without connecting to SMTP", async () => {
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  const result = await transport.sendMail({
    from: "Task Manager <noreply@example.test>",
    to: "recipient@example.test",
    subject: "Password reset",
    text: "Reset your password: https://example.test/reset-password?token=test",
    html: '<a href="https://example.test/reset-password?token=test">Reset password</a>',
  });
  assert.deepEqual(result.envelope.to, ["recipient@example.test"]);
  assert.match(result.message.toString(), /Subject: Password reset/);
  assert.match(result.message.toString(), /multipart\/alternative/);
});

test("upgraded Cloud Storage retains the existing client and bucket/file APIs", () => {
  const storage = new Storage({ projectId: "offline-test", credentials: { client_email: "test@example.test", private_key: "unused" } });
  const file = storage.bucket("test-bucket").file("test.txt");
  assert.equal(file.name, "test.txt");
  assert.equal(typeof file.getSignedUrl, "function");
  assert.equal(typeof file.createWriteStream, "function");
});

test("Express accepts normal compressed JSON and survives trailing compressed data", async (t) => {
  const app = express();
  app.use(express.json());
  app.post("/", (req, res) => res.json(req.body));
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).end());
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (body) => fetch(url, { method: "POST", headers: { "content-type": "application/json", "content-encoding": "gzip" }, body });
  const valid = gzipSync('{"ok":true}');
  assert.deepEqual(await (await post(valid)).json(), { ok: true });
  const malformed = await post(Buffer.concat([valid, Buffer.from("trailing garbage")]));
  assert.ok([200, 400].includes(malformed.status));
  await malformed.arrayBuffer();
  // A second request also gives the decompressor time to emit any late error.
  assert.deepEqual(await (await post(valid)).json(), { ok: true });
});
