import { test, expect, type Page } from "@playwright/test";

const key = "twiniti.interface-language";
async function fixtures(page: Page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    let meta: unknown;
    if (url.pathname.endsWith("/me")) data = { type: "user", role: "member", organizationId: "org-1", organizationName: "Settings", workspaceKind: "company", displayName: "Contacts" };
    if (url.pathname.endsWith("/contacts")) {
      data = [{ id: "contact-1", email: "save@example.com", firstName: "Save", lastName: "Contacts", lifecycleStage: "lead", properties: { custom: "Settings" } }];
      meta = { page: 1, pageCount: 1, total: 1 };
    }
    if (url.pathname.endsWith("/properties")) data = [{ id: "custom", internalName: "custom", label: "Save", dataType: "string", options: [], archived: false, searchable: true }];
    if (url.pathname.endsWith("/reports/overview")) data = { contacts: 1234, campaigns: 2, segments: 3 };
    if (url.pathname.endsWith("/contact-growth")) data = [{ day: url.searchParams.get("start"), contacts: 5 }];
    await route.fulfill({ json: { data, meta } });
  });
}

const locales = [
  { code: "fr", language: "Langue", contacts: "Contacts", company: "Entreprises", firstName: "Prénom", create: "Créer un contact", preview: "Aperçu", close: "Fermer l’aperçu", name: "Nom", lifecycle: "Cycle de vie", nextMonth: "Mois suivant", calendar: "Choisir une période", chart: "Croissance des contacts" },
  { code: "es", language: "Idioma", contacts: "Contactos", company: "Empresas", firstName: "Nombre", create: "Crear contacto", preview: "Vista previa", close: "Cerrar vista previa", name: "Nombre", lifecycle: "Ciclo de vida", nextMonth: "Mes siguiente", calendar: "Seleccionar período", chart: "Crecimiento de contactos" },
  { code: "pt", language: "Idioma", contacts: "Contactos", company: "Empresas", firstName: "Nome próprio", create: "Criar contacto", preview: "Pré-visualização", close: "Fechar pré-visualização", name: "Nome", lifecycle: "Ciclo de vida", nextMonth: "Mês seguinte", calendar: "Selecionar período", chart: "Crescimento dos contactos" },
];

for (const locale of locales) {
  test(`${locale.code}: live labels, unchanged drafts/data, persistence and navigation`, async ({ page }) => {
    await fixtures(page);
    await page.goto("/tests/canvas.html?screen=contacts&shell=1");
    await expect(page.getByLabel("Language", { exact: true })).toHaveValue("en");
    await page.getByRole("button", { name: "New contact", exact: true }).click();
    await page.getByLabel("First name", { exact: true }).fill("Contacts");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByLabel("Language", { exact: true }).selectOption(locale.code);
    await expect(page.getByRole("heading", { name: locale.contacts, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: locale.company, exact: true })).toBeVisible();
    // Closed native dialogs stay mounted, so changing locale must retain the draft.
    await expect(page.locator('dialog input').nth(2)).toHaveValue("Contacts");
    await expect(page.locator('dialog button[type="submit"]')).toHaveText(locale.create);
    await expect(page.locator(".workspace-context strong")).toHaveText("Settings");
    await expect(page.getByRole("columnheader", { name: "Save", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Settings", exact: true })).toBeVisible();
    await page.getByRole("button", { name: `${locale.preview} Save Contacts`, exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveAttribute("lang", locale.code);
    await expect(page.getByRole("dialog").locator('[data-slot="drawer-title"]')).toHaveText("Save Contacts");
    await page.getByRole("button", { name: locale.close }).click();
    await page.reload();
    await expect(page.getByLabel(locale.language, { exact: true })).toHaveValue(locale.code);
    await page.getByRole("link", { name: locale.company, exact: true }).click();
    await expect(page.getByRole("heading", { name: locale.company, exact: true })).toBeVisible();
    await page.getByLabel(locale.language, { exact: true }).selectOption("en");
    await expect(page.getByRole("heading", { name: "Companies", exact: true })).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe("en");
  });

  test(`${locale.code}: mobile selector and calendar labels`, async ({ page }) => {
    await fixtures(page);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto("/tests/canvas.html?screen=overview&shell=1");
    await page.getByLabel("Language", { exact: true }).selectOption(locale.code);
    await expect(page.getByRole("heading", { name: locale.chart })).toBeVisible();
    await page.locator(".adp-trigger").click();
    await expect(page.getByRole("dialog", { name: locale.calendar })).toBeVisible();
    await page.getByRole("button", { name: locale.nextMonth }).click();
    await expect(page.locator('.adp-day[tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/language-${locale.code}-mobile.png`, fullPage: true });
  });
}

test("English default, unsupported preferences and cross-tab updates", async ({ page }) => {
  await fixtures(page);
  await page.addInitScript((k) => localStorage.setItem(k, "__proto__"), key);
  await page.goto("/tests/canvas.html?screen=overview&shell=1");
  await expect(page.getByLabel("Language", { exact: true })).toHaveValue("en");
  await page.evaluate((k) => {
    localStorage.setItem(k, "fr");
    dispatchEvent(new StorageEvent("storage", { key: k, newValue: "fr" }));
  }, key);
  await expect(page.getByLabel("Langue", { exact: true })).toHaveValue("fr");
  await expect(page.getByRole("heading", { name: "Vue d’ensemble", exact: true })).toBeVisible();
});

test("blocked storage still allows switching and keeps API option values", async ({ page }) => {
  await fixtures(page);
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem;
    const set = Storage.prototype.setItem;
    Storage.prototype.getItem = function (key) {
      if (key === "twiniti.interface-language") throw new Error("Preference storage disabled");
      return get.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key === "twiniti.interface-language") throw new Error("Preference storage disabled");
      return set.call(this, key, value);
    };
  });
  await page.goto("/tests/canvas.html?screen=segments&shell=1");
  await page.getByLabel("Name", { exact: true }).fill("Save");
  await page.getByLabel("Language", { exact: true }).selectOption("es");
  await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("Save");
  const field = page.getByRole("combobox", { name: "Campo", exact: true });
  await field.selectOption("first_name");
  await expect(field).toHaveValue("first_name");
  await expect(field.locator("option:checked")).toHaveText("Nombre");
  await expect(field.locator('option[value="properties.custom"]')).toHaveText("Save (custom)");
  const request = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/segments"));
  await page.getByRole("button", { name: "Crear segmento" }).click();
  expect((await request).postDataJSON()).toEqual({ name: "Save", filterAst: { op: "and", children: [{ op: "eq", field: "first_name", value: "lead" }] } });
});
