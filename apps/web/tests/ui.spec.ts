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
  for (const path of [
    "/dashboard",
    "/dashboard/templates",
    "/dashboard/settings",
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
  await page
    .getByRole("button", { name: "Load templates", exact: true })
    .click();
  await page
    .getByLabel("Saved template", { exact: true })
    .selectOption("welcome");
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
  await page.goto("/dashboard/templates");
  await page.getByLabel("Template library").selectOption("local");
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
  await page
    .getByLabel("Saved template", { exact: true })
    .selectOption("local-welcome");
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
  await expect(
    other.getByLabel("Saved template").locator("option"),
  ).toHaveCount(1);
  await fresh.close();
  await page.getByRole("button", { name: "Delete local template" }).click();
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Local {{name}}",
  );
  await expect(page.getByLabel("Saved template").locator("option")).toHaveCount(
    1,
  );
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
test("appearance popover supports three modes, persistence, system following and keyboard", async ({
  page,
}) => {
  await page.goto("/");
  await page.emulateMedia({ colorScheme: "light" });
  const root = page.locator(".relay-landing");
  const surface = () =>
    root.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--a360-surface"),
    );
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  for (const name of ["System", "Light", "Dark"]) {
    await expect(page.getByRole("radio", { name, exact: true })).toBeVisible();
  }
  await page.getByRole("radio", { name: "Dark", exact: true }).click();
  await expect(root).toHaveAttribute("data-accord-theme", "dark");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Appearance", exact: true }),
  ).toBeFocused();
  await page.reload();
  await expect(root).toHaveAttribute("data-accord-theme", "dark");
  await page
    .getByRole("button", { name: "Appearance", exact: true })
    .press("Enter");
  await page.getByRole("radio", { name: "System", exact: true }).click();
  const light = await surface();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(surface).not.toBe(light);
  await page.getByRole("radio", { name: "System", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("radio", { name: "Light", exact: true }),
  ).toHaveAttribute("data-state", "checked");
  await expect.poll(surface).toBe(light);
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
