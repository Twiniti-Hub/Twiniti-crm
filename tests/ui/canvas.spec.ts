import { test, expect, type Page } from "@playwright/test";

async function fixtures(page: Page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    let meta: unknown;
    if (url.pathname.endsWith("/me")) data = { type: "user", role: "member", displayName: "Test member" };
    if (url.pathname.endsWith("/reports/overview")) data = { contacts: 1234, campaigns: 2, segments: 3 };
    if (url.pathname.endsWith("/contact-growth")) data = [{ day: url.searchParams.get("start"), contacts: 5 }, { day: url.searchParams.get("end"), contacts: 7 }];
    if (url.pathname.endsWith("/contacts")) {
      data = url.searchParams.get("query") ? [] : [{ id: "contact-1", email: "alex@example.com", phone: "+44 1234", firstName: "Alex", lastName: "Example", lifecycleStage: "lead", properties: { job_title: "Director" } }];
      meta = { page: 1, pageCount: 1, total: Array.isArray(data) ? data.length : 0 };
    }
    if (url.pathname.endsWith("/companies")) {
      data = url.searchParams.get("query") ? [] : [{ id: "company-1", name: "Example Company", domain: "example.com", industry: "Technology", lifecycleStage: "prospect" }];
      meta = { page: 1, pageCount: 1, total: Array.isArray(data) ? data.length : 0 };
    }
    if (url.pathname.endsWith("/properties")) data = [{ id: "job", internalName: "job_title", label: "Job title", dataType: "string", options: [], archived: false, searchable: true }];
    if (url.pathname.endsWith("/imports/contacts/csv")) data = { id: "import-1", status: "running", provider: "csv", stats: { total: 10, imported: 3, updated: 1, failed: 1 } };
    await route.fulfill({ json: { data, meta } });
  });
}

for (const width of [1280, 320]) {
  test(`overview: real numbers, date filtering, chart alternatives and layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: width === 320 ? "dark" : "light" });
    await fixtures(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/tests/canvas.html?screen=overview");
    await expect(page.getByText("1234", { exact: true })).toBeVisible();
    await expect(page.getByText("12", { exact: true })).toBeVisible();
    await page.getByText("View chart data as a table").click();
    await expect(page.getByRole("table")).toBeVisible();
    await page.locator(".adp-trigger").click();
    await expect(page.getByRole("dialog", { name: "Select date range" })).toBeVisible();
    const nextRequest = page.waitForRequest((request) => request.url().includes("contact-growth?"));
    const days = page.locator(".adp-day");
    await days.nth(10).click();
    await days.nth(12).click();
    await nextRequest;
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `test-results/canvas-overview-${width}.png`, fullPage: true });
  });

  for (const entity of ["contacts", "companies"]) {
    test(`${entity}: preview, focus restoration, filtering and navigation at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: width === 320 ? "dark" : "light" });
      await fixtures(page);
      await page.goto(`/tests/canvas.html?screen=${entity}`);
      const preview = page.getByRole("button", { name: entity === "contacts" ? "Preview Alex Example" : "Preview Example Company" });
      await preview.focus();
      await page.keyboard.press("Enter");
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      await expect(drawer.getByText(entity === "contacts" ? "Director" : "Technology", { exact: true })).toBeVisible();
      await expect(drawer).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await page.screenshot({ path: `test-results/canvas-${entity}-preview-${width}.png`, fullPage: true });
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
      await expect(preview).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const search = page.getByRole("textbox", { name: entity === "contacts" ? "Search by name, email, phone, or company" : "Search by company name or domain" });
      await search.fill("no-match");
      await search.press("Enter");
      await expect(page.getByText(`No matching ${entity}`, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Clear", exact: true }).click();
      await expect(preview).toBeVisible();
      await page.getByRole("link", { name: entity === "contacts" ? "alex@example.com" : "Example Company", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Full record" })).toBeVisible();
    });
  }
}

test("import progress uses processed rows including failures", async ({ page }) => {
  await fixtures(page);
  await page.goto("/tests/canvas.html?screen=import");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "contacts.csv", mimeType: "text/csv", buffer: Buffer.from("email\nalex@example.com\n") });
  await page.getByRole("button", { name: "Import contacts", exact: true }).click();
  await expect(page.getByRole("progressbar", { name: "Rows processed" })).toHaveAttribute("aria-valuenow", "50");
});

test("report errors are distinguishable from a successful empty period and can be retried", async ({ page }) => {
  await fixtures(page);
  let failing = true;
  await page.route("**/reports/contact-growth?**", (route) => route.fulfill(failing
    ? { status: 503, json: { error: { message: "Report temporarily unavailable" } } }
    : { json: { data: [] } }));
  await page.goto("/tests/canvas.html?screen=overview");
  await expect(page.getByRole("alert")).toContainText("Report temporarily unavailable");
  await expect(page.getByText("No contacts added in this period", { exact: true })).toHaveCount(0);
  failing = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByText("No contacts added in this period", { exact: true })).toBeVisible();
});

test("month navigation retains a keyboard-selectable calendar day", async ({ page }) => {
  await fixtures(page);
  await page.goto("/tests/canvas.html?screen=overview");
  await page.locator(".adp-trigger").click();
  const next = page.getByRole("button", { name: "Next month" });
  await next.focus();
  await next.press("Enter");
  await next.press("Enter");
  await expect(page.locator('.adp-day[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(page.locator('.adp-day[tabindex="0"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  const request = page.waitForRequest((req) => req.url().includes("contact-growth?"));
  await page.keyboard.press("Enter");
  await request;
});

for (const entity of ["contacts", "companies"]) {
  test(`${entity}: successful creation recovers a failed list request`, async ({ page }) => {
    await fixtures(page);
    let failing = true;
    await page.route(`**/api/v1/${entity}?**`, async (route) => {
      if (failing) await route.fulfill({ status: 503, json: { error: { message: "List temporarily unavailable" } } });
      else await route.fallback();
    });
    await page.goto(`/tests/canvas.html?screen=${entity}`);
    await expect(page.getByText("List temporarily unavailable", { exact: true })).toBeVisible();
    failing = false;
    await page.getByRole("button", { name: entity === "contacts" ? "New contact" : "New company", exact: true }).click();
    const dialog = page.locator("dialog[open]");
    if (entity === "contacts") await dialog.getByLabel("Email", { exact: true }).fill("alex@example.com");
    else await dialog.getByLabel("Name", { exact: true }).fill("Example Company");
    await dialog.locator('button[type="submit"]').click();
    await expect(page.getByRole("button", { name: entity === "contacts" ? "Preview Alex Example" : "Preview Example Company" })).toBeVisible();
  });
}
