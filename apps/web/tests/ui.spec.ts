import { test, expect, type Page } from "@playwright/test";
const workspace = "ws_" + "a".repeat(64);
async function fixture(page: Page, role = "owner") {
  const requests: { payload: any; key: string | undefined }[] = [];
  let fail = false;
  await page.route(/\/dashboard(?:\/[^?]*)?(?:\?.*)?$/, async (route) => {
    if (route.request().isNavigationRequest()) {
      const response = await page.request.get("/");
      return route.fulfill({ response });
    }
    return route.continue();
  });
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        authenticated: true,
        email: "editor@example.test",
        workspace,
        workspaces: [{ id: workspace, name: "Acme", role }],
      },
    }),
  );
  await page.route("**/api/dashboard/workspaces/*", (route) =>
    route.fulfill({
      json: {
        id: workspace,
        name: "Acme",
        role,
        branding: {
          logo_url: "",
          primary_color: "#224466",
          footer: "",
          default_sender: "",
        },
      },
    }),
  );
  await page.route("**/api/config", (route) =>
    route.fulfill({
      json: {
        mode: "simulate",
        channels: { email: true, sms: true, whatsapp: true },
      },
    }),
  );
  await page.route("**/api/v1/messages**", async (route) => {
    const request = route.request();
    const authorization = request.headers().authorization;
    if (authorization && authorization !== "Bearer fixture-key")
      return route.fulfill({ status: 401, json: { message: "invalid key" } });
    if (request.method() === "POST") {
      requests.push({
        payload: request.postDataJSON(),
        key: request.headers()["idempotency-key"],
      });
      return route.fulfill(
        fail
          ? {
              status: 503,
              json: {
                code: "unavailable",
                message: "Response could not be confirmed",
              },
            }
          : {
              status: 202,
              json: { message_id: "msg_fixture", status: "queued" },
            },
      );
    }
    return route.fulfill({
      json: {
        message_id: "msg_fixture",
        channel: "email",
        status: "submitted",
      },
    });
  });
  return {
    requests,
    setFailure: (v: boolean) => {
      fail = v;
    },
  };
}
async function connect(page: Page) {
  await page.getByRole("button", { name: "Connect API", exact: true }).click();
  await page
    .getByLabel("Relay360 API key", { exact: true })
    .fill("fixture-key");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Connect API", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "API connected", exact: true }),
  ).toBeVisible();
}
async function previewFixture(page: Page) {
  await page.route("**/api/v1/email-templates/preview", (route) => {
    const { template, values } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        subject: template.subject.replaceAll("{{name}}", values.name || ""),
        content: {
          type: template.format,
          body: template.body.replaceAll("{{name}}", values.name || ""),
        },
      },
    });
  });
}
test("all supported composition shapes use the right conditional fields and safe key forwarding", async ({
  page,
}) => {
  const { requests } = await fixture(page);
  await page.goto("/dashboard");
  await connect(page);
  for (const channel of ["email", "whatsapp", "sms"]) {
    const cases =
      channel === "email"
        ? [
            "text",
            "html",
            "template",
            "promotional",
            "promotional-html",
            "promotional-template",
          ]
        : channel === "whatsapp"
          ? ["order", "otp", "sale", "custom"]
          : ["sms"];
    for (const content of cases) {
      await page
        .getByRole("button", {
          name: new RegExp(
            `^${channel === "email" ? "Email" : channel === "whatsapp" ? "WhatsApp" : "SMS"}`,
          ),
        })
        .click();
      await page.getByRole("button", { name: "Load local example" }).click();
      if (channel === "email") {
        if (content.startsWith("promotional"))
          await page.getByLabel("Message purpose").selectOption("promotional");
        else await page.getByLabel("Content format").selectOption(content);
      }
      if (channel === "whatsapp") {
        await page.getByLabel("Template preset").selectOption(content);
        if (content === "custom") {
          await page.getByLabel("Template ID").fill("custom-approved");
          await page.getByLabel("Named parameters").fill('{"name":"Ada"}');
        }
        await expect(page.getByLabel("Message purpose")).toHaveCount(0);
      }
      await page.getByRole("button", { name: "Queue message" }).click();
      await expect(
        page.getByRole("heading", { name: "Message accepted" }),
      ).toBeVisible();
      const sent = requests.at(-1)!;
      expect(sent.payload.channel).toBe(channel);
      expect(sent.key).toBeTruthy();
      expect(JSON.stringify(sent.payload)).not.toContain("fixture-key");
      if (channel === "whatsapp") {
        expect(sent.payload).not.toHaveProperty("purpose");
        expect(sent.payload).toHaveProperty("template_id");
        expect(sent.payload.parameters).toBeTruthy();
      }
      if (channel === "sms")
        expect(Object.keys(sent.payload).sort()).toEqual([
          "body",
          "channel",
          "sender_id",
          "to",
        ]);
      await page.getByRole("button", { name: "New message" }).click();
    }
  }
  expect(requests).toHaveLength(11);
});
test("uncertain acceptance locks the draft and retry preserves exact payload/key without automatic send retries", async ({
  page,
}) => {
  const state = await fixture(page);
  state.setFailure(true);
  await page.goto("/dashboard");
  await connect(page);
  await page.getByRole("button", { name: "Load local example" }).click();
  await page.getByRole("button", { name: "Queue message" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Response could not be confirmed",
  );
  await expect(page.getByLabel("Subject", { exact: true })).toBeDisabled();
  expect(state.requests).toHaveLength(1);
  state.setFailure(false);
  await page.getByRole("button", { name: "Retry same request" }).click();
  await expect(
    page.getByRole("heading", { name: "Message accepted" }),
  ).toBeVisible();
  expect(state.requests[0]).toEqual(state.requests[1]);
});

test("public landing and anonymous frontend routes never render dashboard content", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Your application email/ }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".landing-cta")).toHaveAttribute(
    "href",
    "/auth/login",
  );
  await expect(page.locator(".relay-app")).toHaveCount(0);
  for (const path of [
    "/dashboard",
    "/dashboard/templates",
    "/dashboard/settings",
    "/dashboard/settings/members",
    "/dashboard/settings/branding",
    "/dashboard/settings/domains",
    "/dashboard/settings/keys",

    "/templates",
    "/not-a-page",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByLabel("Template body", { exact: true })).toHaveCount(
      0,
    );
  }
  const response = await request.get("/api/v1/email-templates");
  expect(response.status()).toBe(401);
});
test("signed-in home opens the same router and live dashboard reloads without local examples", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/config", (route) =>
    route.fulfill({ json: { mode: "live", channels: { email: true } } }),
  );
  await page.goto("/");
  await expect(page.locator(".landing-cta")).toHaveAttribute(
    "href",
    "/dashboard",
  );
  await page.locator(".landing-cta").click();
  await expect(page).toHaveURL(/\/dashboard$/);
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(
      page.getByText("Live provider dispatch is configured"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Load local example" }),
    ).toHaveCount(0);
    await expect(
      page.locator(
        'input[placeholder*="local-email"], input[placeholder="recipient@example.com"]',
      ),
    ).toHaveCount(0);
    await expect(page.locator('input[type="email"]').first()).toHaveValue("");
  }
  await page.goto("/dashboard/lookup");
  await page.reload();
  await expect(page.locator(".relay-app")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/lookup/);
});
test("workspace templates save using only the customer session and viewers remain read only", async ({
  page,
}) => {
  await fixture(page);
  await previewFixture(page);
  const templates: any[] = [];
  await page.route("**/api/v1/email-templates", (route) => {
    expect(route.request().headers().authorization).toBeUndefined();
    if (route.request().method() === "POST") {
      templates.splice(0, templates.length, route.request().postDataJSON());
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: templates });
  });
  await page.goto("/dashboard/templates");
  await expect(
    page.getByRole("button", { name: "Connect API", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Template name", { exact: true }).fill("welcome");
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("saved to workspace");
  await page.reload();
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page
    .locator(".template-list-item")
    .filter({ hasText: "welcome" })
    .click();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Hello {{name}}",
  );
  await page.route("**/api/dashboard/workspaces/*", (route) =>
    route.fulfill({
      json: {
        id: workspace,
        name: "Acme",
        role: "viewer",
        branding: {
          logo_url: "",
          primary_color: "#224466",
          footer: "",
          default_sender: "",
        },
      },
    }),
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Save template", exact: true }),
  ).toBeDisabled();
});
test("browser library saves, reopens and edits after reload without a key or tenant storage", async ({
  page,
  browser,
}) => {
  await fixture(page);
  await previewFixture(page);
  let privateCalls = 0;
  await page.route("**/api/v1/email-templates", (route) => {
    privateCalls++;
    return route.fulfill({
      status: 401,
      json: { message: "No sending credentials" },
    });
  });
  await page.addInitScript(() =>
    localStorage.setItem("relay360.template-library.v1", "local"),
  );
  await page.goto("/dashboard/templates");
  await page.getByLabel("Template name", { exact: true }).fill("local-welcome");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Local {{name}}");
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("saved in this browser");
  await page.reload();
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Local {{name}}",
  );
  await page.getByRole("button", { name: "New template", exact: true }).click();
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page
    .locator(".template-list-item")
    .filter({ hasText: "local-welcome" })
    .click();
  await page.getByLabel("Subject", { exact: true }).fill("Edited local");
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await page.reload();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Edited local",
  );
  expect(privateCalls).toBe(0);
  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  await fixture(other);
  await other.goto("/dashboard/templates");
  await other.getByLabel("Template library").selectOption("local");
  await expect(other.locator(".template-list-item")).toHaveCount(0);
  await fresh.close();
  await page.getByRole("button", { name: "Delete local template" }).click();
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Local {{name}}",
  );
  await expect(page.locator(".template-list-item")).toHaveCount(0);
});
test("three shared editor tabs preserve inputs and render the current unsaved request", async ({
  page,
}) => {
  await fixture(page);
  await previewFixture(page);
  await page.goto("/dashboard/templates");
  await expect(page.getByRole("tab")).toHaveText([
    "Build",
    "Preview",
    "Request body",
  ]);
  await expect(
    page.getByRole("heading", { name: "Use from your app" }),
  ).toHaveCount(0);
  await page.getByLabel("Template name", { exact: true }).fill("unsaved");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Current {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page.getByLabel("Example values (JSON)").fill('{"name":"Sam"}');
  await expect(page.getByText("Current Sam", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Request body", exact: true }).click();
  await expect(page.getByLabel("Email request body")).toContainText(
    "Current Sam",
  );
  await expect(page.getByLabel("Email request body")).toContainText(
    "sender_id",
  );
  await page
    .getByRole("tab", { name: "Request body", exact: true })
    .press("Home");
  await expect(
    page.getByRole("tab", { name: "Build", exact: true }),
  ).toBeFocused();
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Current {{name}}",
  );
  await page.getByRole("tab", { name: "Build", exact: true }).press("End");
  await expect(
    page.getByRole("tab", { name: "Request body", exact: true }),
  ).toBeFocused();
});
test("appearance popover supports system defaults, keyboard toggling and saved accents", async ({
  page,
}) => {
  await page.goto("/");
  await page.emulateMedia({ colorScheme: "light" });
  const root = page.locator(".relay-landing");
  const surface = () =>
    root.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--a360-surface"),
    );
  const light = await surface();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(surface).not.toBe(light);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(surface).toBe(light);
  const trigger = page.getByRole("button", { name: "Appearance", exact: true });
  const toggle = page.getByRole("switch", { name: "Dark mode" });
  const accent = page.getByRole("combobox", { name: "Accent" });
  await trigger.click();
  await toggle.press("Space");
  await expect(toggle).toBeChecked();
  await accent.selectOption("indigo");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.reload();
  await expect(root).toHaveAttribute("data-accord-theme", "dark");
  await expect(root).toHaveAttribute("data-accord-palette", "indigo");
  await trigger.press("Enter");
  await expect(accent).toHaveValue("indigo");
  await toggle.click();
  await expect(root).toHaveAttribute("data-accord-theme", "light");
});

test("browser storage failure does not claim a template was saved", async ({
  page,
}) => {
  await fixture(page);
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "relay360.local-templates.v1")
        throw new DOMException("Storage full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.goto("/dashboard/templates");
  await page.getByLabel("Template library").selectOption("local");
  await page.getByLabel("Template name", { exact: true }).fill("unsaved-copy");
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("relay360.local-templates.v1"),
    ),
  ).toBeNull();
});

test("templates are discovered automatically, filterable, and retry preserves the draft", async ({
  page,
}) => {
  await fixture(page);
  let unavailable = true;
  await page.route("**/api/v1/email-templates", (route) =>
    route.fulfill(
      unavailable
        ? { status: 503, json: { message: "Library temporarily unavailable" } }
        : {
            json: [
              {
                name: "account-welcome",
                subject: "Welcome aboard",
                format: "text",
                body: "Welcome {{name}}",
              },
              {
                name: "password-reset",
                subject: "Reset your password",
                format: "text",
                body: "Reset",
              },
            ],
          },
    ),
  );
  await page.goto("/dashboard/templates");
  await expect(page.getByRole("alert")).toContainText(
    "Library temporarily unavailable",
  );
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Keep this unsaved draft");
  unavailable = false;
  await page
    .getByRole("button", { name: "Refresh library", exact: true })
    .click();
  await expect(page.locator(".template-list-item")).toHaveCount(2);
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Keep this unsaved draft",
  );
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page.getByLabel("Search templates").fill("password");
  await expect(page.locator(".template-list-item")).toHaveCount(1);
  await page.locator(".template-list-item").click();
  await expect(page.getByLabel("Template name", { exact: true })).toHaveValue(
    "password-reset",
  );
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page.getByLabel("Search templates").fill("no-match");
  await expect(
    page.getByText("No matching templates", { exact: true }),
  ).toBeVisible();
});

test("library switches restore each draft and make browser storage explicit", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/v1/email-templates", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/dashboard/templates");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Workspace draft");
  await page.getByLabel("Template library").selectOption("local");
  await expect(
    page.getByText("Private to this browser", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Template body", { exact: true }).fill("Browser draft");
  await page.getByLabel("Template library").selectOption("workspace");
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Workspace draft",
  );
  await page.getByLabel("Template library").selectOption("local");
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Browser draft",
  );
});

test("refined templates stay usable in light, dark and narrow layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fixture(page);
  await page.route("**/api/v1/email-templates", (route) =>
    route.fulfill({
      json: [
        {
          name: "account-welcome",
          subject: "Welcome to your workspace",
          format: "text",
          body: "Hello {{name}},\n\nYour workspace is ready. Start building something great.\n\nThe team",
        },
        {
          name: "password-reset",
          subject: "Reset your password",
          format: "text",
          body: "Reset your password",
        },
        {
          name: "order-confirmation",
          subject: "Your order is confirmed",
          format: "html",
          body: "<p>Thank you for your order.</p>",
        },
      ],
    }),
  );
  await page.goto("/dashboard/templates");
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page.locator(".template-list-item").first().click();
  await expect(
    page.getByRole("button", { name: "Save template", exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    path: "/tmp/relay360-refined-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("switch", { name: "Dark mode" }).click();
  await page.getByRole("combobox", { name: "Accent" }).selectOption("indigo");
  await expect(page.locator(".relay-app")).toHaveAttribute(
    "data-accord-palette",
    "indigo",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".relay-app")).toHaveAttribute(
    "data-accord-theme",
    "dark",
  );
  await page.screenshot({
    path: "/tmp/relay360-refined-dark.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page
    .getByLabel("Template body", { exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole("button", { name: "Save template", exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    path: "/tmp/relay360-refined-mobile.png",
    fullPage: true,
  });
  await page.locator(".a360-main").evaluate((node) => {
    node.scrollTop = 0;
  });
  await expect(
    page.getByRole("button", { name: "Save template", exact: true }),
  ).toBeInViewport();
  const browse = page.getByRole("button", { name: /^Browse templates/ });
  await browse.click();
  const drawer = page.getByRole("dialog", { name: "Your templates" });
  await expect(drawer).toBeVisible();
  expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await expect(browse).toBeFocused();
  await page
    .getByRole("button", { name: "Open navigation", exact: true })
    .click();
  await expect(page.getByLabel("Switch workspace")).toBeVisible();
  await page
    .getByRole("button", { name: "Close navigation", exact: true })
    .click();
});

test("workspace switching stays in the sidebar when workspace access is expanded", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/dashboard/settings");
  const access = page.locator(".workspace-management");
  await access.locator("summary").click();
  await expect(access.getByLabel("New workspace name")).toBeVisible();
  await expect(access.getByLabel("Team invitation code")).toBeVisible();
  await expect(access.getByRole("combobox")).toHaveCount(0);
  const sidebar = page.getByRole("navigation", { name: "Main navigation" });
  await expect(sidebar.getByLabel("Switch workspace")).toHaveValue(workspace);
});

test("workspace switching clears the old library and restores workspace drafts", async ({
  page,
}) => {
  await fixture(page);
  const other = "ws_" + "b".repeat(64);
  let active = workspace;
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        authenticated: true,
        workspace: active,
        email: "editor@example.test",
        workspaces: [
          { id: workspace, name: "Acme", role: "owner" },
          { id: other, name: "Northstar", role: "viewer" },
        ],
      },
    }),
  );
  await page.route("**/auth/workspace", (route) => {
    active = route.request().postDataJSON().workspace;
    return route.fulfill({ json: {} });
  });
  await page.route("**/api/dashboard/workspaces/*", (route) =>
    route.fulfill({
      json: {
        id: active,
        name: active === workspace ? "Acme" : "Northstar",
        role: active === workspace ? "owner" : "viewer",
        branding: {
          logo_url: "",
          primary_color: "#224466",
          footer: "",
          default_sender: "",
        },
      },
    }),
  );
  await page.route("**/api/v1/email-templates", (route) =>
    route.fulfill({
      json: [
        {
          name: active === workspace ? "acme-only" : "northstar-only",
          subject: "Scoped email",
          format: "text",
          body: "Content",
        },
      ],
    }),
  );
  await page.goto("/dashboard/templates");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Acme unsaved draft");
  await page.getByLabel("Switch workspace").selectOption(other);
  await expect(page.locator(".template-list-item")).toHaveText(
    /northstar-only/,
  );
  await expect(page.locator(".template-list-item")).not.toHaveText(/acme-only/);
  await expect(
    page.getByRole("button", { name: "Save template", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Switch workspace").selectOption(workspace);
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Acme unsaved draft",
  );
  await expect(page.locator(".template-list-item")).toHaveText(/acme-only/);
  await page
    .getByRole("link", { name: "Compose message", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use saved template", exact: true })
    .click();
  await page.getByLabel("Saved workspace template").selectOption("acme-only");
  await page.getByLabel("Switch workspace").selectOption(other);
  await expect(page.getByLabel("Content format")).toHaveValue("text");
  await page
    .getByRole("button", { name: "Use saved template", exact: true })
    .click();
  await expect(
    page.getByLabel("Saved workspace template").locator("option"),
  ).toHaveText(["Choose a saved template", "northstar-only"]);
  await expect(page.getByLabel("Saved workspace template")).toHaveValue("");
});

test("sender guidance distinguishes domain ownership from transport readiness", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Set up your sending identity" }),
  ).toBeVisible();
  await page.route("**/api/dashboard/workspaces/*", (route) =>
    route.fulfill({
      json: {
        id: workspace,
        name: "Acme",
        role: "owner",
        branding: {
          logo_url: "",
          primary_color: "#224466",
          footer: "",
          default_sender: "hello@example.test",
        },
        domains: [{ domain: "example.test", verified: true }],
      },
    }),
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Domain ownership verified" }),
  ).toBeVisible();
  await expect(page.getByLabel("Sending identity")).toContainText(
    "operator-approved transport and sender",
  );
});

test("Compose selects workspace templates, renders values and sends the saved schema with session authority", async ({
  page,
}) => {
  const state = await fixture(page);
  await previewFixture(page);
  await page.route("**/api/v1/email-templates", (route) => {
    expect(route.request().headers().authorization).toBeUndefined();
    return route.fulfill({
      json: [
        {
          name: "account-confirmation",
          subject: "Confirm {{name}}",
          format: "text",
          body: "Hello {{name}}, confirm your account.",
        },
      ],
    });
  });
  await page.goto("/dashboard");
  await connect(page);
  await page.getByLabel("Subject", { exact: true }).fill("Keep raw subject");
  await page.getByLabel(/^Message body/).fill("Keep raw body");
  await page
    .getByRole("button", { name: "Use saved template", exact: true })
    .click();
  await page
    .getByLabel("Saved workspace template")
    .selectOption("account-confirmation");
  await expect(
    page.getByRole("button", { name: "Queue message", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("name", { exact: true }).fill("Alex");
  await expect(page.getByLabel("Rendered template preview")).toContainText(
    "Hello Alex, confirm your account.",
  );
  await expect(page.getByLabel("Subject", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "API connected", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".form-actions")).toContainText(
    "Using your workspace session",
  );
  await page.getByLabel("Content format").selectOption("text");
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Keep raw subject",
  );
  await expect(page.getByLabel(/^Message body/)).toHaveValue("Keep raw body");
  await page.getByLabel("Content format").selectOption("saved_template");
  await page.getByLabel("Sender ID", { exact: true }).fill("local-email");
  await page.getByLabel(/^Recipient email/).fill("fixture@relay360.test");
  let auth: string | undefined;
  page.on("request", (request) => {
    if (
      request.url().endsWith("/api/v1/messages") &&
      request.method() === "POST"
    )
      auth = request.headers().authorization;
  });
  await page
    .getByRole("button", { name: "Queue message", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Message accepted", exact: true }),
  ).toBeVisible();
  expect(state.requests).toHaveLength(1);
  expect(state.requests[0].payload).toEqual({
    channel: "email",
    sender_id: "local-email",
    to: "fixture@relay360.test",
    purpose: "transactional",
    content: {
      type: "saved_template",
      name: "account-confirmation",
      values: { name: "Alex" },
    },
  });
  expect(auth).toBeUndefined();
});

test("saved template library errors, empty state and invalid values prevent invalid sends", async ({
  page,
}) => {
  const state = await fixture(page);
  let stage = 0;
  await page.route("**/api/v1/email-templates", (route) =>
    route.fulfill(
      stage === 0
        ? { status: 503, json: { message: "Unavailable fixture" } }
        : {
            json:
              stage === 1
                ? []
                : [
                    {
                      name: "confirm",
                      subject: "Confirm",
                      format: "html",
                      body: '<a href="{{url:link}}">Confirm</a>',
                    },
                  ],
          },
    ),
  );
  await page.route("**/api/v1/email-templates/preview", (route) =>
    route.fulfill({
      status: 400,
      json: { message: "Invalid URL in template values" },
    }),
  );
  await page.goto("/dashboard");
  await page
    .getByRole("button", { name: "Use saved template", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Unavailable fixture");
  stage = 1;
  await page
    .getByRole("button", { name: "Refresh templates", exact: true })
    .click();
  await expect(
    page.getByText("No saved workspace templates yet", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/Browser-local drafts must be saved/),
  ).toBeVisible();
  stage = 2;
  await page
    .getByRole("button", { name: "Refresh templates", exact: true })
    .click();
  await page.getByLabel("Saved workspace template").selectOption("confirm");
  await page.getByLabel("link", { exact: true }).fill("javascript:alert(1)");
  await expect(page.getByRole("alert")).toContainText("Invalid URL");
  await expect(
    page.getByRole("button", { name: "Queue message", exact: true }),
  ).toBeDisabled();
  expect(state.requests).toHaveLength(0);
});

test("saved template viewers can preview but cannot queue, and exact uncertain retries keep name and values", async ({
  page,
  browser,
}) => {
  const state = await fixture(page);
  state.setFailure(true);
  await previewFixture(page);
  const library = (route: any) =>
    route.fulfill({
      json: [
        {
          name: "confirm",
          subject: "Hello {{name}}",
          format: "text",
          body: "Confirm {{name}}",
        },
      ],
    });
  await page.route("**/api/v1/email-templates", library);
  await page.goto("/dashboard");
  await page
    .getByRole("button", { name: "Use saved template", exact: true })
    .click();
  await page.getByLabel("Saved workspace template").selectOption("confirm");
  await page.getByLabel("name", { exact: true }).fill("Alex");
  await page.getByLabel("Sender ID", { exact: true }).fill("local-email");
  await page.getByLabel(/^Recipient email/).fill("fixture@relay360.test");
  await page
    .getByRole("button", { name: "Queue message", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Response could not be confirmed",
  );
  await expect(page.getByLabel("name", { exact: true })).toBeDisabled();
  state.setFailure(false);
  await page
    .getByRole("button", { name: "Retry same request", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Message accepted", exact: true }),
  ).toBeVisible();
  expect(state.requests[0]).toEqual(state.requests[1]);
  const context = await browser.newContext();
  const viewer = await context.newPage();
  await fixture(viewer, "viewer");
  await previewFixture(viewer);
  await viewer.route("**/api/v1/email-templates", library);
  await viewer.goto("/dashboard");
  await viewer
    .getByRole("button", { name: "Use saved template", exact: true })
    .click();
  await viewer.getByLabel("Saved workspace template").selectOption("confirm");
  await viewer.getByLabel("name", { exact: true }).fill("Reader");
  await expect(viewer.getByLabel("Rendered template preview")).toContainText(
    "Confirm Reader",
  );
  await expect(
    viewer.getByRole("button", { name: "Queue message", exact: true }),
  ).toBeDisabled();
  await context.close();
});

test("request preview opens on demand without submitting or resetting the draft", async ({
  page,
}) => {
  const { requests } = await fixture(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Load local example" }).click();
  const subject = page.getByLabel("Subject", { exact: true });
  await subject.fill("Keep this subject");
  const trigger = page.getByRole("button", { name: "Request preview" });
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await trigger.click();
    const drawer = page.getByRole("dialog", { name: "Request preview" });
    await expect(drawer.locator("pre")).toContainText("Keep this subject");
    expect(
      await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(trigger).toBeFocused();
    await expect(subject).toHaveValue("Keep this subject");
  }
  expect(requests).toHaveLength(0);
});

test("workspace submenu opens independent settings pages", async ({ page }) => {
  await fixture(page);
  await page.goto("/dashboard/settings");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(page.locator(".workspace-tile")).toHaveCount(4);
  await expect(page.getByLabel("Default sender email")).toHaveCount(0);
  await page.screenshot({ path: "/tmp/relay-workspace-overview.png" });
  for (const [path, title] of [
    ["members", "Workspace members"],
    ["branding", "Email branding"],
    ["domains", "Sending domains"],
    ["keys", "Programmatic API keys"],
  ]) {
    await nav.getByRole("link", { name: title, exact: true }).click();
    await expect(page).toHaveURL(new RegExp("/settings/" + path + "$"));
    await expect(nav.locator('[aria-current="page"]')).toHaveText(title);
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(page.locator(".workspace-settings > .a360-card")).toHaveCount(
      1,
    );
    await page.reload();
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("link", { name: "Sending domains", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Sending domains" }),
  ).toBeVisible();
});
test("viewers only see read-only branding and cannot enter management pages", async ({
  page,
}) => {
  await fixture(page, "viewer");
  await page.goto("/dashboard/settings/branding");
  await expect(page.getByLabel("Default sender email")).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "Programmatic API keys" }),
  ).toHaveCount(0);
  for (const path of ["keys", "members", "domains"]) {
    await page.goto("/dashboard/settings/" + path);
    await expect(page.getByRole("alert")).toContainText(
      "Workspace access is not permitted.",
    );
    await expect(page.locator(".workspace-settings form")).toHaveCount(0);
  }
});
