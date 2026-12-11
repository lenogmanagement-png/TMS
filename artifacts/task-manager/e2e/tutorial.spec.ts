/**
 * Plays every TMS tutorial lesson start to finish in a real browser, the way a
 * learner would, in both frontends, and fails if any step cannot be passed.
 * Run it before publishing so a screen change that breaks a lesson is caught
 * here, not by a new hire:
 *
 *   pnpm --filter @workspace/task-manager run test:tutorial
 *
 * It needs no database and no API server. The browser answers the few real
 * calls the tutorial makes (who am I, tutorial progress) with a stand-in
 * account; every other /api call during a lesson must be answered by the
 * tutorial's in-browser sandbox. A write that reaches the network during a
 * lesson fails the test, because in production it would have reached the
 * real server.
 *
 * TUTORIAL_SHOTS=<folder> saves one screenshot per step.
 * TUTORIAL_ONLY=<id,id> plays only those lessons.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

const shotsDir = process.env.TUTORIAL_SHOTS;
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

/** A regular staff account. Its own department has no tasks: every lesson must bring its own data. */
const USER = {
  id: "tutorial-tester",
  email: "tutorial.tester@example.invalid",
  firstName: "Tutorial",
  lastName: "Tester",
  profileImageUrl: null,
  role: "user",
  parentDeptId: "real-dept",
  subDeptId: null,
  isMasterDepartment: false,
};
const LEARNER = "Tutorial Tester";

/** Real localStorage keys the app may own; a lesson must leave them untouched. */
const SENTINEL = { key: "ap_rows", value: '[{"apId":"REAL-AP-001"}]' };

function localDate(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const card = (p: Page) => p.getByTestId("tutorial-card");
const next = (p: Page) => card(p).getByTestId("tutorial-next").click();
const choose = (i: number) => (p: Page) => card(p).getByTestId(`tutorial-choice-${i}`).click();
const dialog = (p: Page) => p.locator('[role="dialog"]:not([data-tutorial-ui]):not([data-tutorial-ui] *):not([data-testid="tutorial-picker"]):not([data-testid="tutorial-card"])').last();

async function pick(p: Page, trigger: Locator, option: string) {
  await trigger.click();
  await p.getByRole("option", { name: option, exact: true }).click();
}

/** Opens a sidebar link, expanding its group first when the link is hidden. */
async function nav(p: Page, link: string, group?: string) {
  const l = p.locator(link).first();
  if (group && !(await l.isVisible())) await p.locator(group).first().click();
  await l.click();
}

/** Downloads the practice file a step offers and returns its path. */
async function practiceFile(p: Page): Promise<string> {
  const download = p.waitForEvent("download");
  await card(p).getByTestId("tutorial-action").click();
  const file = await (await download).path();
  if (!file) throw new Error("Practice file did not download");
  return file;
}

async function uploadAndValidate(p: Page, file: string) {
  await dialog(p).locator('input[type="file"]').setInputFiles({
    name: path.basename(file) + ".xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: (await import("node:fs")).readFileSync(file),
  });
  await dialog(p).getByRole("button", { name: "Validate", exact: true }).click();
  await expect(dialog(p).getByText("Validation Preview", { exact: true })).toBeVisible();
}

type Play = (p: Page) => Promise<unknown>;
const PLAYS: Record<string, Record<string, Play>> = {
  basics: {
    welcome: next,
    "due-reminder": (p) => p.getByTestId("due-task-popup").getByRole("link", { name: "View my tasks" }).click(),
    "sidebar-dashboard": (p) => p.locator('[data-testid="nav-dashboard"]:visible').click(),
    "read-dashboard": async (p) => {
      // A wrong pick is refused with a reason before the right one passes.
      await choose(0)(p);
      await expect(card(p).getByTestId("tutorial-errors")).toBeVisible();
      await choose(1)(p);
    },
    "open-bell": (p) => p.locator('button[aria-label="Notifications"]:visible').click(),
    "mark-read": (p) => p.getByRole("button", { name: "Mark all read" }).click(),
    header: next,
    "open-profile-menu": async (p) => {
      await p.keyboard.press("Escape");
      await p.locator('button[aria-label="User profile menu"]:visible').click();
    },
    "open-profile": (p) => p.getByTestId("nav-account-details").click(),
    "wrap-up": next,
  },
  "master-list": {
    intro: next,
    "open-master-list": (p) => p.locator('[data-testid="nav-tasks"]:visible').click(),
    "open-add": (p) => p.getByRole("button", { name: "Add New Task" }).click(),
    "save-task": async (p) => {
      const d = dialog(p);
      await d.getByTestId("input-description").fill("Check fire extinguishers at Block B");
      await pick(p, d.getByTestId("select-sub-department"), "DEMO Field Services");
      await pick(p, d.getByTestId("select-pic"), LEARNER);
      await pick(p, d.getByTestId("select-priority"), "High");
      await d.getByTestId("input-due-date").fill(localDate(7));
      await d.getByTestId("button-submit-task").click();
    },
    "set-status": async (p) => {
      // A wrong save is refused by the sandbox, as a real server would, and explained on the card.
      const current = p.getByTestId("task-card-tut00001-vendor-report").locator('button[role="combobox"]').last();
      await pick(p, current, "Completed");
      await expect(card(p).getByTestId("tutorial-errors")).toContainText("Delayed");
      await pick(p, current, "Delayed");
    },
    "add-remark": async (p) => {
      await p.getByTestId("task-card-tut00001-vendor-report").locator("button:has(.lucide-message-square)").click();
      await p.getByPlaceholder("Add a new remark…").fill("Vendor C sent the missing score today.");
      await p.getByRole("button", { name: "Add Remark" }).click();
    },
    "open-detail": async (p) => {
      await p.getByRole("button", { name: "Close" }).first().click();
      const row = p.getByTestId("task-card-tut00003-site-audit");
      await row.hover();
      await row.locator('a[href="/tasks/tut00003-site-audit"]').click();
    },
    "save-detail": async (p) => {
      await p.getByTestId("input-estimated-hours").fill("8");
      await p.getByTestId("button-submit-task").click();
    },
    search: async (p) => {
      await p.locator('[data-testid="nav-tasks"]:visible').click();
      await p.getByTestId("input-search-tasks").fill("pump");
    },
    "who-owns": choose(1),
    "wrap-up": next,
  },
  "my-tasks": {
    "open-my-tasks": (p) => p.locator('a[href="/dashboard?tab=my-tasks"]:visible').click(),
    complete: (p) => p.locator("tr", { hasText: "Site safety audit" }).getByRole("button", { name: "Complete" }).click(),
    "sub-task": async (p) => {
      await p.locator("tr", { hasText: "Monthly vendor performance report" }).getByRole("button", { name: "Create Sub-Task" }).click();
      await dialog(p).getByPlaceholder("Add details...").fill("Collect scores from Vendor A");
      await dialog(p).getByRole("button", { name: "Create Sub-Task" }).click();
    },
    "open-actions-tab": async (p) => {
      await p.keyboard.press("Escape");
      await p.getByRole("tab", { name: "Open Actions" }).click();
    },
    "read-actions": choose(1),
    "performance-tab": (p) => p.getByRole("tab", { name: "Performance" }).click(),
    "wrap-up": next,
  },
  "bulk-upload": {
    intro: next,
    "open-bulk": (p) => p.getByRole("button", { name: "Bulk-Upload", exact: true }).click(),
    template: next,
    "validate-mistake": async (p) => uploadAndValidate(p, await practiceFile(p)),
    "read-error": choose(1),
    "import-fixed": async (p) => {
      const file = await practiceFile(p);
      await dialog(p).getByRole("button", { name: "Re-upload" }).click();
      await uploadAndValidate(p, file);
      await dialog(p).getByRole("button", { name: /Confirm Import/ }).click();
    },
    "wrap-up": next,
  },
  workload: {
    "open-workload": (p) => nav(p, 'a[href="/workload-tracker"]:visible', '[data-testid="nav-workload-tracker"]:visible'),
    "read-total": choose(0),
    "open-routine": (p) => nav(p, 'a[href="/workload-tracker/routine-work"]:visible', '[data-testid="nav-workload-tracker"]:visible'),
    "open-add-routine": (p) => p.getByRole("button", { name: "Add routine work" }).click(),
    "save-routine": async (p) => {
      const d = dialog(p);
      await pick(p, d.locator("#routine-staff"), "Aisyah Rahman");
      await d.locator("#routine-title").fill("Weekly stock count");
      await d.locator("#routine-hours").fill("2");
      for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday"]) await d.getByLabel(day, { exact: true }).uncheck();
      await d.getByRole("button", { name: "Save routine work" }).click();
    },
    "open-calendar": (p) => nav(p, 'a[href="/workload-tracker/activity-calendar"]:visible', '[data-testid="nav-workload-tracker"]:visible'),
    "read-calendar": next,
    "wrap-up": next,
  },
  meeting: {
    "open-meeting-tracker": (p) => nav(p, '[data-testid="nav-meeting-tracker"]:visible', '[data-testid="nav-management-group"]:visible'),
    attendance: async (p) => {
      const rows = p.locator("li:has(> select)");
      const n = await rows.count();
      for (let i = 0; i < n; i++) {
        const row = rows.nth(i);
        const late = (await row.innerText()).includes("Aisyah Rahman");
        await row.locator("> select").selectOption(late ? "late" : "present");
      }
    },
    "open-parking": (p) => p.getByTestId("button-create-parked-task-mt").click(),
    "save-parking": async (p) => {
      await dialog(p).getByTestId("input-description").fill("Bigger safety signs at the main gate");
      await dialog(p).getByTestId("button-submit-task").click();
    },
    "open-minutes": (p) => p.getByRole("tab", { name: "Meeting Minutes" }).click(),
    "add-minute": (p) => p.getByRole("button", { name: "Add", exact: true }).click(),
    "minute-to-action": async (p) => {
      const row = p.locator("li[data-mm-id]", { has: p.locator('textarea[placeholder^="Decision"]') }).last();
      await row.locator("select").selectOption("Safety");
      await row.getByPlaceholder("Discussion / Key Update…").fill("Forklift near miss at the loading bay");
      await row.getByPlaceholder("Decision / Directive…").fill("Install a barrier at the loading bay");
      await row.locator("[data-owner-trigger]").click();
      await p.locator("[data-owner-dropdown]").getByText("Farid Hassan", { exact: true }).click();
      await p.mouse.click(5, 5);
      await row.locator('input[type="checkbox"]').check();
      await p.getByRole("button", { name: "Create Task", exact: true }).click();
      await p.getByRole("button", { name: /Confirm — Create 1 Task/ }).click();
    },
    "open-mat": (p) => p.getByRole("tab", { name: "Master Action Tracker" }).click(),
    "close-action": async (p) => {
      await p.getByRole("button", { name: "Edit", exact: true }).click();
      await pick(p, p.locator("li", { hasText: "ACT-001" }).locator('button[role="combobox"]').first(), "Closed");
      await p.getByRole("button", { name: "Done", exact: true }).click();
    },
    closure: async (p) => {
      await p.getByRole("tab", { name: /Attendance/ }).click();
      await p.getByRole("button", { name: "Meeting Closure" }).click();
    },
    "open-actions-page": (p) => p.locator('a[href="/open-actions"]:visible').click(),
    "wrap-up": next,
  },
  strategic: {
    intro: next,
    "open-sg": (p) => p.locator('[data-testid="nav-strategic-goal-tracker"]:visible').click(),
    "read-sg": choose(1),
    "open-dso": (p) => nav(p, '[data-testid="nav-dso"]:visible', 'button[aria-label="Expand Strategic Goal Tracker"]:visible'),
    "read-dso": choose(0),
    "open-ap": (p) => nav(p, '[data-testid="nav-action-plan"]:visible', 'button[aria-label="Expand Strategic Goal Tracker"]:visible'),
    "update-progress": async (p) => {
      const input = p.locator('[data-ap-row-id="tut-ap-1"] input[type="number"]');
      await input.fill("80");
      await input.press("Enter");
      await p.getByRole("button", { name: "Yes, update it" }).click();
    },
    "open-add-ap": (p) => p.getByRole("button", { name: "Add Action Plan" }).click(),
    "save-ap": async (p) => {
      const d = dialog(p);
      await pick(p, d.getByRole("combobox").first(), "OPS-OKR-002");
      await d.getByPlaceholder("Describe the action plan…").fill("Run checklist training for the field crew");
      await d.locator("button", { hasText: "— Select —" }).first().click();
      await p.getByRole("option", { name: USER.email }).first().click();
      await d.getByLabel("Due Date").fill(localDate(30));
      await d.getByPlaceholder("0–100").first().fill("100");
      await pick(p, d.getByRole("combobox").filter({ hasText: /Medium|Select priority|High|Low/ }).first(), "High");
      await d.getByRole("button", { name: "Add Action Plan" }).click();
    },
    "wrap-up": next,
  },
  dct: {
    intro: next,
    "open-dct": (p) => p.locator('[data-testid="nav-dct"]:visible').click(),
    "open-add": (p) => p.getByRole("button", { name: "Add DCT" }).first().click(),
    "save-dct": async (p) => {
      const d = dialog(p);
      await pick(p, d.locator("#dct-task-type"), "Current");
      await d.locator("#dct-parent-title, input[placeholder='Enter DCT title']").first().fill("Client visit readiness, Block C");
      const dept = d.getByRole("combobox").filter({ hasText: "Select department" });
      if (await dept.count()) await pick(p, dept.first(), "DEMO Operations");
      await d.locator("label", { hasText: "Check PPE stock levels" }).locator('input[type="checkbox"]').check();
      await d.locator("label", { hasText: "DEMO Pump maintenance schedule 2027" }).locator('input[type="checkbox"]').check();
      await d.locator('button[type="submit"]').last().click();
    },
    "read-progress": choose(1),
    "wrap-up": next,
  },
  organisation: {
    "open-org-chart": (p) => p.locator('[data-testid="nav-org-chart"]:visible').click(),
    "read-org-chart": choose(1),
    "open-departments": (p) => nav(p, '[data-testid="nav-departments"]:visible', '[data-testid="nav-parameters-group"]:visible'),
    "read-departments": choose(0),
    "open-job-role": (p) => nav(p, 'a[href="/parameters/job-role"]:visible', '[data-testid="nav-parameters-group"]:visible'),
    "read-job-role": choose(1),
    "wrap-up": next,
  },
  archive: {
    "open-complete": (p) => nav(p, '[data-testid="nav-archive-master-list"]:visible', '[data-testid="nav-archive"]:visible'),
    "read-complete": choose(1),
    "open-meeting-archive": async (p) => {
      const link = p.locator('a[href="/archive/management/attendance-pl"]:visible');
      if (!(await link.isVisible())) await p.locator('[data-testid="nav-archive"] ~ * button:visible, nav button:visible', { hasText: "Management" }).last().click();
      await link.click();
    },
    "read-meeting-archive": choose(1),
    "open-deleted": (p) => nav(p, '[data-testid="nav-archive-recently-deleted"]:visible', '[data-testid="nav-archive"]:visible'),
    restore: async (p) => {
      await p.locator("tr", { hasText: "Forklift" }).getByRole("button", { name: /Restore/ }).click();
      const confirm = p.getByRole("alertdialog").getByRole("button", { name: /Restore/ });
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
    },
    "wrap-up": next,
  },
};

/**
 * The page's real localStorage. Read through Playwright's own isolated script
 * world, where the tutorial's storage overlay does not apply, so it shows what
 * is really saved in the browser even while a lesson runs.
 */
async function realStorage(p: Page): Promise<Map<string, string>> {
  const origin = new URL(p.url()).origin;
  const state = await p.context().storageState();
  const items = state.origins.find((o) => o.origin === origin)?.localStorage ?? [];
  return new Map(items.filter((i) => !i.name.startsWith("tms.tutorial.")).map((i) => [i.name, i.value]));
}
function storageChanges(was: Map<string, string>, now: Map<string, string>): string[] {
  return [...new Set([...was.keys(), ...now.keys()])].filter((k) => was.get(k) !== now.get(k));
}

async function shot(p: Page, project: string, lesson: string, name: string) {
  if (!shotsDir) return;
  await p.screenshot({ path: path.join(shotsDir, `${project}--${lesson}--${name}.png`) });
}

async function stepTitle(p: Page): Promise<string | null> {
  if (await card(p).getByTestId("tutorial-finished").isVisible().catch(() => false)) return null;
  return (await card(p).getByTestId("tutorial-step-title").innerText()).trim();
}

test("every tutorial lesson can be completed and nothing leaves the browser", async ({ page }, info) => {
  test.setTimeout(15 * 60_000);
  const project = info.project.name;
  const failures: string[] = [];
  const leaked: string[] = [];
  const progress: { lessonId: string; completedAt: string }[] = [];
  page.on("pageerror", (e) => failures.push(`Page error: ${e.message}`));

  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === "/api/auth/user") return route.fulfill({ json: { user: USER } });
    if (url.pathname === "/api/tutorial/progress") {
      if (req.method() === "POST") {
        const row = { lessonId: req.postDataJSON().lessonId, completedAt: new Date().toISOString() };
        progress.push(row);
        return route.fulfill({ json: row });
      }
      return route.fulfill({ json: progress });
    }
    const inLesson = await page.evaluate(() => document.cookie.includes("tms_tutorial=1")).catch(() => false);
    if (inLesson) leaked.push(`${req.method()} ${url.pathname}`);
    // Outside a lesson the real app calls the real API; give it something harmless.
    const responses: Record<string, unknown> = {
      "/api/role-access": { user: { dashboard: true, master_list: true } },
      "/api/tasks": { tasks: [] },
      "/api/departments": { departments: [{ id: "real-dept", name: "Real Department", parentId: null }] },
      "/api/users": { users: [USER] },
      "/api/users/permissions": { permissions: { [USER.id]: { canCreate: true, parentDeptId: "real-dept", subDeptId: null, role: "user" } } },
      "/api/notifications": { notifications: [] },
      "/api/users/impersonation-status": { isImpersonating: false },
      "/api/app-version": { version: "test" },
      "/api/access-requests/mine": { request: null },
      "/api/strategic-data": {},
    };
    return route.fulfill({ json: responses[url.pathname] ?? {} });
  });

  await page.goto("/dashboard");
  await page.addInitScript(({ key, value }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, SENTINEL);
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), SENTINEL);

  await page.getByTestId("tutorial-welcome").waitFor({ timeout: 30_000 });
  await shot(page, project, "00", "welcome-card");
  await page.getByTestId("tutorial-button").filter({ visible: true }).first().click();
  await page.getByTestId("tutorial-picker").waitFor();
  await shot(page, project, "00", "lesson-picker");
  await page.keyboard.press("Escape");

  const lessons = (await page.evaluate(() => (window as unknown as { __tmsTutorialLessons: unknown }).__tmsTutorialLessons)) as {
    id: string;
    steps: { id: string }[];
  }[];
  expect(lessons.length).toBeGreaterThan(0);
  const only = process.env.TUTORIAL_ONLY?.split(",").map((s) => s.trim()).filter(Boolean);
  const toPlay = only?.length ? lessons.filter((l) => only.includes(l.id)) : lessons;

  for (const lesson of toPlay) {
    const plays = PLAYS[lesson.id];
    try {
      if (!plays) throw new Error("no play script for this lesson");
      const storageBefore = await realStorage(page);
      await page.getByTestId("tutorial-button").filter({ visible: true }).first().click();
      await page.getByTestId(`start-${lesson.id}`).click();
      await card(page).waitFor();
      for (const [i, step] of lesson.steps.entries()) {
        const play = plays[step.id];
        if (!play) throw new Error(`no play script for step ${step.id}`);
        const counter = await card(page).getByTestId("tutorial-step-count").innerText();
        if (!counter.includes(`${i + 1} `)) throw new Error(`expected step ${i + 1}, card shows "${counter}"`);
        await page.waitForTimeout(500);
        await shot(page, project, lesson.id, `${String(i + 1).padStart(2, "0")}-${step.id}`);
        const before = await stepTitle(page);
        await play(page);
        const deadline = Date.now() + 15_000;
        for (;;) {
          if ((await stepTitle(page)) !== before) break;
          if (Date.now() > deadline) {
            const errors = await card(page).getByTestId("tutorial-errors").innerText().catch(() => "");
            throw new Error(`step ${step.id} did not pass${errors ? `: ${errors}` : ""}`);
          }
          await page.waitForTimeout(200);
        }
        console.log(`  ✓ [${project}] ${lesson.id} ${i + 1}/${lesson.steps.length} ${step.id}`);
      }
      await card(page).getByTestId("tutorial-finished").waitFor();
      const changedInLesson = storageChanges(storageBefore, await realStorage(page));
      if (changedInLesson.length) failures.push(`${lesson.id}: the lesson changed real saved browser data: ${changedInLesson.join(", ")}`);
      await page.waitForTimeout(300);
      await shot(page, project, lesson.id, "99-finished");
      const log = (await page.evaluate(() => (window as unknown as { __tmsTutorialSandbox?: { unknown?: string[] } }).__tmsTutorialSandbox)) ?? {};
      if (log.unknown?.length) failures.push(`${lesson.id}: screens called endpoints the sandbox has no data for: ${[...new Set(log.unknown)].join(", ")}`);
      // A dialog left open marks the rest of the page aria-hidden, so find the button by its text.
      await card(page).locator("button", { hasText: "Back to work" }).click();
      await page.waitForTimeout(500);
      if (await page.evaluate(() => document.cookie.includes("tms_tutorial=1"))) failures.push(`${lesson.id}: tutorial cookie left set after the lesson`);
    } catch (err) {
      await shot(page, project, lesson.id, "FAILED");
      failures.push(`${lesson.id}: ${(err as Error).message.split("\n")[0]}`);
      if (await card(page).isVisible().catch(() => false)) {
        await card(page).getByTestId("tutorial-exit").click().catch(() => {});
        await card(page).getByTestId("tutorial-exit-confirm").click().catch(() => {});
      }
      await page.goto("/dashboard");
    }
  }

  const writes = leaked.filter((l) => !l.startsWith("GET "));
  if (writes.length) failures.push(`Writes reached the network during a lesson: ${[...new Set(writes)].join(", ")}`);
  for (const l of toPlay) if (!progress.some((p) => p.lessonId === l.id)) failures.push(`${l.id}: completion was not recorded`);
  expect(failures, failures.join("\n")).toEqual([]);
});
