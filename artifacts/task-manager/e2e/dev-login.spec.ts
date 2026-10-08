import { test, expect, type Page } from "@playwright/test";

async function mockSignedInApp(page: Page) {
  const user = {
    id: "test-user", firstName: "Alex", lastName: "User", email: "alex@example.test",
    profileImageUrl: null, role: "user", parentDeptId: "test-dept", subDeptId: null,
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const responses: Record<string, unknown> = {
      "/api/auth/user": { user },
      "/api/role-access": { user: { parking_lot: true, settings: false } },
      "/api/users": { users: [] },
      "/api/users/permissions": { permissions: {} },
      "/api/departments": { departments: [{ id: "test-dept", name: "Operations", parentId: null }] },
      "/api/tasks": { tasks: [], total: 0 },
      "/api/notifications": { notifications: [] },
      "/api/users/impersonation-status": { isImpersonating: false, originalUser: null },
      "/api/access-requests/mine": { request: null },
      "/api/app-version": { version: "test" },
      "/api/ap-progress-history": [],
    };
    return route.fulfill({ json: responses[path] ?? {} });
  });
}

test("developer form is always available and masks the code", async ({ page }) => {
  let availabilityChecks = 0;
  await page.route("**/api/auth/dev-login/status", (route) => {
    availabilityChecks += 1;
    return route.fulfill({ json: { enabled: false } });
  });
  await page.goto("/dev-login");
  await expect(page.getByRole("heading", { name: "Developer login" })).toBeVisible();
  await expect(page.getByTestId("button-submit-dev-login")).toBeEnabled();
  await expect(page.getByText("Enter your secret code to sign in as Super Admin. Use the same code each time.")).toBeVisible();
  const code = page.getByLabel("Developer code", { exact: true });
  await expect(code).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show developer code" }).click();
  await expect(code).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide developer code" }).click();
  await expect(code).toHaveAttribute("type", "password");
  expect(availabilityChecks).toBe(0);
  await page.getByTestId("link-back-sign-in").click();
  await expect(page).toHaveURL(/\/$/);
});

test("invalid code shows the server error and allows another attempt", async ({ page }) => {
  await page.route("**/api/auth/dev-login", (route) => route.fulfill({ status: 401, json: { error: "Invalid developer login code." } }));
  await page.goto("/dev-login");
  await page.getByTestId("input-dev-login-code").fill("test-wrong-code");
  await page.getByTestId("button-submit-dev-login").click();
  await expect(page.getByRole("alert")).toHaveText("Invalid developer login code.");
  await expect(page).toHaveURL(/\/dev-login$/);
  await page.getByTestId("input-dev-login-code").fill("test-next-code");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("button-submit-dev-login")).toBeEnabled();
});

test("the same code can be submitted again for a fresh sign-in", async ({ page }) => {
  let signIns = 0;
  await page.route("**/api/auth/dev-login", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ code: "test-valid-code" });
    expect(route.request().url()).not.toContain("test-valid-code");
    signIns += 1;
    await route.fulfill({ json: { user: { id: "dev-login" } } });
  });
  await page.route("**/dashboard", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Developer dashboard</h1>" }));
  for (let signIn = 0; signIn < 2; signIn += 1) {
    await page.goto("/dev-login");
    await page.getByTestId("input-dev-login-code").fill("test-valid-code");
    await page.getByTestId("button-submit-dev-login").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Developer dashboard" })).toBeVisible();
  }
  expect(signIns).toBe(2);
});

test("server configuration errors leave the form ready to try the same code again", async ({ page }) => {
  let configured = false;
  await page.route("**/api/auth/dev-login", (route) => configured
    ? route.fulfill({ json: { user: { id: "dev-login" } } })
    : route.fulfill({ status: 503, json: { error: "Developer login is not configured yet. Add DEV_LOGIN_CODE in Secrets and restart the app." } }));
  await page.route("**/dashboard", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Developer dashboard</h1>" }));
  await page.goto("/dev-login");
  await page.getByTestId("input-dev-login-code").fill("test-valid-code");
  await page.getByTestId("button-submit-dev-login").click();
  await expect(page.getByRole("alert")).toContainText("DEV_LOGIN_CODE");
  await expect(page.getByTestId("button-submit-dev-login")).toBeEnabled();
  configured = true;
  await page.getByTestId("button-submit-dev-login").click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("sign-in goes directly to the API even when the status endpoint is unavailable", async ({ page }) => {
  let availabilityChecks = 0;
  await page.route("**/api/auth/dev-login/status", (route) => {
    availabilityChecks += 1;
    return route.abort("failed");
  });
  await page.route("**/api/auth/dev-login", (route) => route.fulfill({ json: { user: { id: "dev-login" } } }));
  await page.route("**/dashboard", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Developer dashboard</h1>" }));
  await page.goto("/dev-login");
  await page.getByTestId("input-dev-login-code").fill("test-valid-code");
  await page.getByTestId("button-submit-dev-login").click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(availabilityChecks).toBe(0);
});

test("developer links stay available in sign-in, registration, and password recovery", async ({ page }) => {
  await page.route("**/api/auth/user", (route) => route.fulfill({ json: { user: null } }));
  await page.goto("/");
  const headerLink = page.getByTestId("link-dev-login-header");
  const cardLink = page.getByTestId("link-dev-login");
  await expect(headerLink).toBeInViewport();
  await expect(cardLink).toBeVisible();
  await page.getByTestId("tab-register").click();
  await expect(page.getByTestId("form-register")).toBeVisible();
  await expect(headerLink).toBeInViewport();
  await expect(cardLink).toBeVisible();
  await page.getByTestId("tab-login").click();
  await expect(page.getByTestId("form-login")).toBeVisible();
  await page.getByTestId("link-forgot-password").click();
  await expect(page.locator("#forgot-email")).toBeVisible();
  await expect(headerLink).toBeInViewport();
  await expect(cardLink).toBeVisible();
  await headerLink.click();
  await expect(page).toHaveURL(/\/dev-login$/);
  await expect(page.getByTestId("button-submit-dev-login")).toBeEnabled();
});

test("signed-in users can reach developer login from the app menu", async ({ page, isMobile }) => {
  await mockSignedInApp(page);
  await page.goto("/parking-lot");
  await expect(page.getByRole("heading", { name: "Parking Lot", exact: true })).toBeVisible();
  if (isMobile) {
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.getByRole("dialog")).toHaveAttribute("data-state", "open");
  } else {
    await page.getByRole("button", { name: /^Alex User/ }).click();
  }
  const link = page.getByTestId("nav-dev-login");
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/dev-login$/);
  await expect(page.getByTestId("button-submit-dev-login")).toBeEnabled();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Developer login" })).toBeVisible();
});

test("empty code gets a validation message without submitting to the server", async ({ page }) => {
  let submissions = 0;
  await page.route("**/api/auth/dev-login", (route) => {
    submissions += 1;
    return route.fulfill({ status: 400, json: { error: "Enter your developer login code." } });
  });
  await page.goto("/dev-login");
  await page.getByTestId("button-submit-dev-login").click();
  await expect(page.getByRole("alert")).toHaveText("Enter your developer login code.");
  expect(submissions).toBe(0);
});
