import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";

const user = { id: "alex", name: "Alex Morgan", firstName: "Alex", lastName: "Morgan", email: "alex@example.com", role: "super_admin" };
const plan = (id: string, progress: number, status?: string) => ({
  id, apId: `OPS-AP-${id}`, okrId: "OPS-OKR-001", description: `Plan ${id}`,
  assignee: "alex", dueDate: "2020-01-15", priority: "Medium", weightage: 25,
  progress, ...(status ? { status } : {}), remarks: [],
});

async function mockPlans(page: Page) {
  const data: Record<string, unknown> = {
    ap_rows: [plan("001", 40), { ...plan("002", 100), priority: "High" }, plan("003", 75, "On Hold")],
    okr_rows: [{ id: "okr-1", okrId: "OPS-OKR-001", objective: "Operations", linkedDso: "", weightage: 100, progress: 0, remarks: "" }],
    dso_rows: [], sg_rows: [],
  };
  const writes: Record<string, unknown>[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/strategic-data/") && route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      data[path.split("/").at(-1)!] = body.value;
      writes.push(body);
      return route.fulfill({ json: { ok: true } });
    }
    const responses: Record<string, unknown> = {
      "/api/auth/user": { user }, "/api/users/me": user,
      "/api/role-access": { super_admin: { management: true, strategic_management: true } },
      "/api/users": { users: [user] }, "/api/users/permissions": { permissions: {} },
      "/api/departments": { departments: [] }, "/api/notifications": { notifications: [] },
      "/api/tasks": { tasks: [] }, "/api/app-version": { version: "test" },
      "/api/users/impersonation-status": { isImpersonating: false },
      "/api/strategic-data": data, "/api/ap-progress-history": [],
    };
    return route.fulfill({ json: responses[path] ?? {} });
  });
  await page.goto("/strategic-goal-tracker/action-plan");
  await expect(page.getByTestId("action-plan-row")).toHaveCount(3);
  return { data, writes };
}

const row = (page: Page, id: string) => page.locator(`[data-ap-row-id="${id}"]`);
async function selectStatus(page: Page, id: string, status: string) {
  await row(page, id).getByRole("combobox").click();
  await page.getByRole("option", { name: status, exact: true }).click();
}

function blankCells(page: Page, id: string) {
  return [row(page, id).locator("td").nth(3), row(page, id).locator("td").nth(8)];
}

test("status precedes progress; On Hold blanks cells, persists, and restores values on resume", async ({ page }) => {
  const { writes } = await mockPlans(page);
  const headers = await page.getByRole("columnheader").filter({ visible: true }).allTextContents();
  expect(headers.findIndex((header) => header.trim() === "Status") + 1)
    .toBe(headers.findIndex((header) => header.trim() === "Progress (%)"));
  await expect(row(page, "001").getByRole("combobox")).toHaveText("Ongoing");
  await expect(row(page, "002").getByRole("combobox")).toHaveText("Completed");
  await expect(row(page, "001")).toHaveAttribute("data-deadline-status", "overdue");
  await selectStatus(page, "001", "On Hold");
  for (const cell of blankCells(page, "001")) {
    await expect(cell).toBeEmpty();
    await expect(cell.locator("input,button")).toHaveCount(0);
  }
  await expect(row(page, "001")).toHaveAttribute("data-deadline-status", "none");
  await expect.poll(() => writes.some((write) => (write.value as any[]).some((item) => item.id === "001" && item.status === "On Hold"))).toBe(true);
  await page.reload();
  for (const cell of blankCells(page, "001")) await expect(cell).toBeEmpty();
  await selectStatus(page, "001", "Ongoing");
  await expect(row(page, "001").getByRole("spinbutton")).toHaveValue("40");
  await expect(row(page, "001").locator("td").nth(3)).toContainText("2020");
  await selectStatus(page, "001", "Completed");
  await expect(row(page, "001").getByRole("combobox")).toHaveText("Completed");
});

test("status filtering and Excel export leave held due date and progress blank", async ({ page }) => {
  await mockPlans(page);
  const statusFilter = page.getByRole("button", { name: "Filter by status" });
  await statusFilter.click();
  await page.getByRole("checkbox", { name: "On Hold", exact: true }).check();
  await statusFilter.click();
  await expect(page.getByTestId("action-plan-row")).toHaveCount(1);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const download = await downloadPromise;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile((await download.path())!));
  const sheet = workbook.getWorksheet("Action Plan")!;
  const headers = (sheet.getRow(1).values as string[]).slice(1);
  const exported: Record<string, unknown>[] = [];
  sheet.eachRow((row, index) => {
    if (index > 1) exported.push(Object.fromEntries(headers.map((header, column) => [header, row.getCell(column + 1).value ?? ""])));
  });
  expect(exported).toHaveLength(1);
  expect(exported[0]).toMatchObject({ "AP ID": "OPS-AP-003", Status: "On Hold", "Due Date": "", "Progress (%)": "" });
});

test("searchable filters retain selections and combine across categories", async ({ page }) => {
  const { writes } = await mockPlans(page);
  const statusFilter = page.getByRole("button", { name: "Filter by status" });
  await statusFilter.click();
  const search = page.getByRole("searchbox", { name: "Search status" });
  await search.fill(" HOLD ");
  await expect(page.getByRole("checkbox", { name: "Completed", exact: true })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "On Hold", exact: true }).check();
  await search.fill("comp");
  await page.getByRole("checkbox", { name: "Completed", exact: true }).check();
  await expect(statusFilter).toHaveText("2 selected");
  await expect(page.getByTestId("action-plan-row")).toHaveCount(2);
  await expect(row(page, "001")).toHaveCount(0);
  await search.clear();
  await expect(page.getByRole("checkbox", { name: "On Hold", exact: true })).toBeChecked();
  await statusFilter.click();

  const apIdFilter = page.getByRole("button", { name: "Filter by AP ID" });
  await apIdFilter.click();
  const apIdSearch = page.getByRole("searchbox", { name: "Search AP ID" });
  await apIdSearch.fill("001");
  await page.getByRole("checkbox", { name: "OPS-AP-001", exact: true }).check();
  await expect(page.getByTestId("action-plan-row")).toHaveCount(0);
  await apIdSearch.fill("003");
  await page.getByRole("checkbox", { name: "OPS-AP-003", exact: true }).check();
  await expect(apIdFilter).toHaveText("2 selected");
  await expect(page.getByTestId("action-plan-row")).toHaveCount(1);
  await expect(row(page, "003")).toBeVisible();
  await apIdFilter.click();
  await expect(page.getByRole("dialog", { name: "Filter by AP ID" })).toBeHidden();
  await statusFilter.click();
  await page.getByRole("dialog", { name: "Filter by status" })
    .getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByTestId("action-plan-row")).toHaveCount(2);
  await expect(row(page, "001")).toBeVisible();
  await expect(row(page, "003")).toBeVisible();
  await statusFilter.click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByTestId("action-plan-row")).toHaveCount(3);
  expect(writes).toHaveLength(0);
});

test("edit dialog blanks held fields and saves without requiring a due date", async ({ page }) => {
  const { data } = await mockPlans(page);
  await row(page, "001").getByTitle("Edit", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: "On Hold", exact: true }).click();
  for (const field of ["Due Date", "Progress (%)"]) {
    await expect(dialog.getByLabel(field, { exact: true })).toHaveValue("");
    await expect(dialog.getByLabel(field, { exact: true })).toBeDisabled();
  }
  await dialog.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  for (const cell of blankCells(page, "001")) await expect(cell).toBeEmpty();
  await expect.poll(() => (data.ap_rows as any[]).find((item) => item.id === "001").status).toBe("On Hold");

  await page.getByRole("button", { name: "Add Action Plan", exact: true }).click();
  await dialog.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "OPS-OKR-001", exact: true }).click();
  await dialog.locator("textarea").fill("Paused project without deadline");
  await dialog.getByRole("button", { name: "— Select —", exact: true }).click();
  await page.getByRole("option", { name: /Alex Morgan/ }).click();
  await dialog.getByRole("combobox", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: "On Hold", exact: true }).click();
  await dialog.getByRole("button", { name: "Add Action Plan", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("action-plan-row")).toHaveCount(4);
  const added = page.getByTestId("action-plan-row").filter({ hasText: "Paused project without deadline" });
  await expect(added.locator("td").nth(3)).toBeEmpty();
  await expect(added.locator("td").nth(8)).toBeEmpty();
});

test("CSV supports held and legacy plans and rejects unknown statuses", async ({ page }) => {
  await mockPlans(page);
  await page.getByRole("button", { name: "Bulk Upload", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "plans.csv", mimeType: "text/csv", buffer: Buffer.from(
      "okrId,description,assignee,dueDate,priority,weightage,status,progress\n" +
      "OPS-OKR-001,Held import,alex@example.com,,Medium,10,On Hold,\n" +
      "OPS-OKR-001,Legacy import,alex@example.com,2026-11-01,Medium,10,,100\n" +
      "OPS-OKR-001,Invalid import,alex@example.com,,Medium,10,Unknown,0\n"
    ),
  });
  await dialog.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(dialog.getByText(/status "Unknown" is invalid/)).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm Import (2 rows)", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("action-plan-row")).toHaveCount(5);
  const held = page.getByTestId("action-plan-row").filter({ hasText: "Held import" });
  await expect(held.getByRole("combobox")).toHaveText("On Hold");
  await expect(held.locator("td").nth(3)).toBeEmpty();
  await expect(held.locator("td").nth(8)).toBeEmpty();
  await expect(page.getByTestId("action-plan-row").filter({ hasText: "Legacy import" }).getByRole("combobox")).toHaveText("Completed");
});
