import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { HEADERS, validateTaskRows } from "@workspace/task-bulk";
import { createTaskTemplate } from "@workspace/task-bulk/workbook";
const departments = [{ id: "ops", name: "Operations", parentId: null }, { id: "it", name: "IT Support", parentId: "ops" }];
const values = ["Repair mobile login", "high", "Operations", "IT Support", "pending", "in_progress", "30/04/2026"];
async function setup(page: Page, reject = false) {
  const writes: { path: string; body: any }[] = [];
  const user = { id: "owner", firstName: "Alex", lastName: "Morgan", email: "alex@example.test", role: "admin", parentDeptId: "ops", subDeptId: null };
  await page.route("https://fonts.googleapis.com/**", (r) => r.abort());
  await page.route("**/api/**", async (route) => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() === "POST") {
      const body = request.postDataJSON(); writes.push({ path, body });
      if (path === "/api/tasks/bulk") {
        if (reject) return route.fulfill({ status: 400, json: { error: "Department changed. No tasks were created.", rows: [{ rowNum: 2, description: values[0], department: "Operations", status: "failed", error: "Sub-Department: IT Support — choose a current option." }] } });
        const { results } = validateTaskRows(body.rows, departments);
        return route.fulfill({ status: 201, json: { rows: results, totalSuccess: results.length, totalFailed: 0 } });
      }
      if (path === "/api/tasks") return route.fulfill({ status: 201, json: { ...body, id: "new", userId: "owner", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } });
    }
    const responses: Record<string, unknown> = {
      "/api/auth/user": { user }, "/api/role-access": { admin: { dashboard: true, master_list: true } },
      "/api/tasks": { tasks: [] }, "/api/departments": { departments }, "/api/users": { users: [user] },
      "/api/users/permissions": { permissions: { owner: { canCreate: true, parentDeptId: "ops", subDeptId: null, role: "admin" } } },
      "/api/notifications": { notifications: [] }, "/api/users/impersonation-status": { isImpersonating: false },
      "/api/app-version": { version: "test" }, "/api/access-requests/mine": { request: null },
    };
    return route.fulfill({ json: responses[path] ?? {} });
  });
  await page.goto("/tasks");
  await page.getByRole("button", { name: "Bulk-Upload", exact: true }).click();
  return writes;
}
const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.map((v) => `"${v.replaceAll('"','""')}"`).join(",")).join("\r\n"));

test("download → fill actual workbook → preview every mapped field → confirm", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const writes = await setup(page);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Template" }).click();
  const download = await downloadPromise; expect(download.suggestedFilename()).toBe("bulk_upload_template.xlsx");
  const wb = await createTaskTemplate(departments);
  await wb.xlsx.load(await readFile((await download.path())!));
  expect(wb.getWorksheet("Tasks")!.getCell("G2").numFmt).toBe("dd/mm/yyyy");
  wb.getWorksheet("Tasks")!.getRow(2).values = values;
  wb.getWorksheet("Tasks")!.getCell("G2").value = new Date("2026-04-30T00:00:00Z");
  wb.getWorksheet("Tasks")!.getRow(4).values = ["Second task", "low", "Operations", "", "", "completed", ""];
  await page.locator('input[type="file"]').setInputFiles({ name: "filled.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
  await page.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(page.getByText("Validation Preview", { exact: true })).toBeVisible();
  await expect(page.getByText("Priority: high · Previous: pending · Current: in_progress · Due: 30/04/2026", { exact: true })).toBeVisible();
  await expect(page.getByText("Operations / IT Support", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "Confirm Import (2 rows)" }).click();
  await expect(page.getByText("Import Complete", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1); expect(writes[0].path).toBe("/api/tasks/bulk");
  expect(writes[0].body.rows).toEqual([{ rowNum: 2, values }, { rowNum: 4, values: ["Second task", "low", "Operations", "", "", "completed", ""] }]);
  expect(errors).toEqual([]);
});

test("invalid cells and missing headers block the entire file with actionable errors", async ({ page }) => {
  const writes = await setup(page);
  const bad = [...values]; bad[1] = "urgent"; bad[3] = "Wrong Sub"; bad[6] = "31/02/2026";
  await page.locator('input[type="file"]').setInputFiles({ name: "invalid.csv", mimeType: "text/csv", buffer: csv([[...HEADERS], values, bad]) });
  await page.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(page.getByText(/Priority: "urgent" — Choose/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Confirm Import/ })).toBeDisabled(); expect(writes).toHaveLength(0);
  await page.locator('input[type="file"]').setInputFiles({ name: "missing.csv", mimeType: "text/csv", buffer: csv([HEADERS.slice(0,6), values.slice(0,6)]) });
  await page.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(page.getByText(/Header row 1: Missing columns/)).toBeVisible(); expect(writes).toHaveLength(0);
});

test("server revalidation failure is visible and disables confirmation", async ({ page }) => {
  const writes = await setup(page, true);
  await page.locator('input[type="file"]').setInputFiles({ name: "valid.csv", mimeType: "text/csv", buffer: csv([[...HEADERS], values]) });
  await page.getByRole("button", { name: "Validate", exact: true }).click();
  await page.getByRole("button", { name: "Confirm Import (1 row)" }).click();
  await expect(page.getByText(/Sub-Department: IT Support — choose a current option/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Confirm Import/ })).toBeDisabled(); expect(writes).toHaveLength(1);
});

test("normal Add New Task form still submits through its existing endpoint", async ({ page }) => {
  const writes = await setup(page);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add New Task", exact: true }).click();
  await page.getByTestId("input-description").fill("Manual task after bulk upload");
  await page.getByTestId("button-submit-task").click();
  await expect(page.getByTestId("button-submit-task")).toHaveCount(0);
  expect(writes).toHaveLength(1); expect(writes[0].path).toBe("/api/tasks");
  expect(writes[0].body.description).toBe("Manual task after bulk upload");
});

test("detailed and summarized master lists export real Excel workbooks", async ({ page }) => {
  const writes = await setup(page);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks: [{
    id: "export-task", userId: "owner", title: "Spreadsheet export regression",
    description: "Spreadsheet export regression", status: "todo", priority: "high",
    departmentId: "it", picUserId: "owner", currentStatus: "in_progress",
    previousStatus: "pending", dueDate: "2099-04-30T00:00:00.000Z",
    createdAt: "2026-04-01T00:00:00.000Z", updatedAt: "2026-04-01T00:00:00.000Z",
  }] } }));
  await page.reload();
  await expect(page.getByText("Spreadsheet export regression").first()).toBeVisible();
  for (const summary of [false, true]) {
    if (summary) await page.getByRole("button", { name: "Summarize", exact: true }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(summary ? /^master_list_summarize_.*\.xlsx$/ : /^master_list_\d.*\.xlsx$/);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await readFile((await download.path())!));
    const sheet = workbook.getWorksheet(summary ? "Master List Summarize" : "Master List")!;
    const headers = (sheet.getRow(1).values as string[]).slice(1);
    const row = Object.fromEntries(headers.map((header, index) => [header, sheet.getRow(2).getCell(index + 1).value]));
    expect(row.Description).toBe("Spreadsheet export regression");
    expect(row.Department).toBe(summary ? "Operations / IT Support" : "Operations");
    if (!summary) expect(row["Sub-department"]).toBe("IT Support");
  }
  expect(writes).toHaveLength(0);
});
