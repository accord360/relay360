import { test, expect, type Page } from "@playwright/test";
async function fixture(page: Page) {
  const requests: { payload: any; key: string | undefined }[] = [];
  let fail = false;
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
    if (request.headers().authorization !== "Bearer fixture-key")
      return route.fulfill({
        status: 401,
        json: {
          code: "unauthenticated",
          message: "missing or invalid API key",
        },
      });
    if (request.method() === "POST") {
      requests.push({
        payload: request.postDataJSON(),
        key: request.headers()["idempotency-key"],
      });
      if (fail)
        return route.fulfill({
          status: 503,
          json: {
            code: "unavailable",
            message: "Response could not be confirmed",
          },
        });
      return route.fulfill({
        status: 202,
        json: { message_id: "msg_fixture", status: "queued" },
      });
    }
    if (request.url().endsWith("/msg_fixture"))
      return route.fulfill({
        json: {
          message_id: "msg_fixture",
          channel: "email",
          status: "submitted",
        },
      });
    return route.fulfill({
      status: 404,
      json: { code: "not_found", message: "message not found" },
    });
  });
  return {
    requests,
    setFailure: (value: boolean) => {
      fail = value;
    },
  };
}
async function connect(page: Page) {
  await page
    .getByRole("button", { name: "Connect API", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Relay360 API key", { exact: true })
    .fill("fixture-key");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Connect API", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "API connected" }),
  ).toBeVisible();
}
test("all supported composition shapes use the right conditional fields and safe key forwarding", async ({
  page,
}) => {
  const { requests } = await fixture(page);
  await page.goto("/");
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
  await page.goto("/");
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
test("status lookup, errors, disconnect and reload clear credentials and query results", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/");
  await connect(page);
  await page.getByRole("link", { name: "Message lookup", exact: true }).click();
  await page.getByLabel("Message ID", { exact: true }).fill("msg_fixture");
  await page.getByRole("button", { name: "Look up message" }).click();
  await expect(
    page.getByRole("heading", { name: "Submitted", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Recipient delivery has not been confirmed.", {
      exact: false,
    }),
  ).toBeVisible();
  await page.getByLabel("Message ID", { exact: true }).fill("msg_missing");
  await page.getByRole("button", { name: "Look up message" }).click();
  await expect(page.getByRole("alert")).toContainText("message not found");
  await page.getByRole("button", { name: "Disconnect API" }).click();
  await expect(
    page.getByRole("heading", { name: "Submitted", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
  await connect(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "API connected" })).toHaveCount(
    0,
  );
  expect(
    await page.evaluate(() => [
      localStorage.length,
      sessionStorage.length,
      document.cookie,
    ]),
  ).toEqual([0, 0, ""]);
});
test("mobile navigation, dark theme and form layout remain usable without overflow", async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("link", { name: "API guide", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "A clear path for every message" }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("dark");
  await expect(page.locator('[data-accord-theme="dark"]')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("invalid API key and malformed template JSON produce useful errors without sending", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Connect API", exact: true })
    .first()
    .click();
  await page.getByLabel("Relay360 API key", { exact: true }).fill("wrong-key");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Connect API", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "missing or invalid API key",
  );
  await page.getByRole("button", { name: "Close connection dialog" }).click();
  await connect(page);
  await page.getByRole("button", { name: "Load local example" }).click();
  await page.getByLabel("Content format").selectOption("template");
  await page.getByLabel("Named parameters").fill("{bad json}");
  await page.getByRole("button", { name: "Queue message" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(state.requests).toHaveLength(0);
});
test("desktop and mobile presentation use the shared console and theme", async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/");
  await page.getByRole("button", { name: "Load local example" }).click();
  await expect(page.locator(".a360-console")).toBeVisible();
  await expect(page.locator('[data-slot="card"]').first()).toBeVisible();
  await page.screenshot({ path: "/tmp/relay360-dashboard-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".a360-topbar")).toHaveCount(1);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.screenshot({ path: "/tmp/relay360-dashboard-mobile.png" });
});

test("default availability hides phone composition workflows", async ({
  page,
}) => {
  await page.route("**/api/config", (route) =>
    route.fulfill({
      json: {
        mode: "simulate",
        channels: { email: true, sms: false, whatsapp: false },
      },
    }),
  );
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Email/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^SMS/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^WhatsApp/ })).toHaveCount(0);
});

test("missing phone availability fails closed", async ({ page }) => {
  await page.route("**/api/config", (route) =>
    route.fulfill({ json: { mode: "simulate" } }),
  );
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Email/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^SMS/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^WhatsApp/ })).toHaveCount(0);
});

test("template editor creates, previews and edits tenant templates without sending email", async ({
  page,
}, testInfo) => {
  const { requests } = await fixture(page);
  const templates: any[] = [];
  await page.route("**/api/v1/email-templates**", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe(
      request.url().endsWith("/preview") ? undefined : "Bearer fixture-key",
    );
    expect(request.headers()["idempotency-key"]).toBeUndefined();
    if (request.method() === "GET") return route.fulfill({ json: templates });
    const payload = request.postDataJSON();
    if (request.url().endsWith("/preview")) {
      if (templates.length) {
        expect(payload.template.subject).toBe("Changed {{name}}");
        expect(["Hello {{name}}", "Changed {{name}}"]).toContain(
          templates[0].subject,
        );
      }
      return route.fulfill({
        json: {
          subject: payload.template.subject.replace("{{name}}", "Alex"),
          content: { type: payload.template.format, body: "<p>Hello Alex</p>" },
        },
      });
    }
    templates.splice(0, templates.length, payload);
    return route.fulfill({ status: 204 });
  });
  await page.goto("/templates");
  await connect(page);
  await page.getByLabel("Template name", { exact: true }).fill("welcome");
  await page.getByLabel("Body format", { exact: true }).selectOption("html");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("<p>Hello {{name}}</p>");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByText("Hello Alex", { exact: true })).toBeVisible();
  await expect(
    page.frameLocator('iframe[title="Email preview"]').getByText("Hello Alex"),
  ).toBeVisible();
  await expect(page.locator('iframe[title="Email preview"]')).toHaveAttribute(
    "sandbox",
    "",
  );
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(
    page.getByText("Template saved. Future sends use this version."),
  ).toBeVisible();
  await page.getByRole("button", { name: "New template" }).click();
  await page
    .getByLabel("Saved template", { exact: true })
    .selectOption("welcome");
  await expect(page.getByLabel("Template name", { exact: true })).toHaveValue(
    "welcome",
  );
  await page.getByLabel("Subject", { exact: true }).fill("Changed {{name}}");
  expect(templates[0].subject).toBe("Hello {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  expect(templates[0].subject).toBe("Hello {{name}}");
  await expect(page.getByText("Changed Alex", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(
    page.getByText("Template saved. Future sends use this version."),
  ).toBeVisible();
  expect(templates[0].subject).toBe("Changed {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page
    .getByLabel("Example values (JSON)", { exact: true })
    .fill('{"name":"Alex"}');
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByText("Changed Alex", { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("template-editor.png"),
    fullPage: true,
  });
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page
    .getByLabel("Example values (JSON)", { exact: true })
    .fill("not json");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(requests).toHaveLength(0);
});

test("disconnected draft preview uses current inputs without credentials and keeps private actions disabled", async ({
  page,
}) => {
  const { requests } = await fixture(page);
  const previews: any[] = [];
  await page.route("**/api/v1/email-templates**", async (route) => {
    expect(route.request().url()).toMatch(/\/preview$/);
    expect(route.request().headers().authorization).toBeUndefined();
    const payload = route.request().postDataJSON();
    previews.push(payload);
    if (!payload.values.name)
      return route.fulfill({
        status: 400,
        json: { message: "Invalid template values" },
      });
    await route.fulfill({
      json: {
        subject: payload.template.subject.replace(
          "{{name}}",
          payload.values.name,
        ),
        content: {
          type: payload.template.format,
          body: payload.template.body.replace("{{name}}", payload.values.name),
        },
      },
    });
  });
  await page.goto("/templates");
  await expect(
    page.getByRole("button", { name: "Load templates" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save template", exact: true }),
  ).toBeDisabled();
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByText("Hello Alex", { exact: true })).toBeVisible();
  expect(previews[0].template.name).toBe("draft");
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await page.getByLabel("Subject", { exact: true }).fill("Welcome {{name}}");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Current draft for {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page
    .getByLabel("Example values (JSON)", { exact: true })
    .fill('{"name":"Sam"}');
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByText("Welcome Sam", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Current draft for Sam", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page
    .getByLabel("Example values (JSON)", { exact: true })
    .fill('{"name":123}');
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("JSON object of strings");
  expect(
    previews.every((payload) => typeof payload.values.name === "string"),
  ).toBe(true);
  await page.getByLabel("Example values (JSON)", { exact: true }).fill("{}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Invalid template values",
  );
  expect(requests).toHaveLength(0);
  await page
    .getByRole("link", { name: "Compose message", exact: true })
    .click();
  await page.getByRole("button", { name: "Load local example" }).click();
  await page.getByRole("button", { name: "Queue message" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(requests).toHaveLength(0);
});

test("editor tabs support keyboard navigation, current results, retry and draft changes", async ({
  page,
}, testInfo) => {
  await fixture(page);
  let releaseOld!: () => void;
  let oldStarted!: () => void;
  let oldCompleted!: () => void;
  const started = new Promise<void>((resolve) => {
    oldStarted = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  const completed = new Promise<void>((resolve) => {
    oldCompleted = resolve;
  });
  let fail = true;
  await page.route("**/api/v1/email-templates/preview", async (route) => {
    expect(route.request().headers().authorization).toBeUndefined();
    const { template, values } = route.request().postDataJSON();
    if (template.subject === "Slow {{name}}") {
      oldStarted();
      await gate;
      await route
        .fulfill({
          json: {
            subject: "Slow Alex",
            content: { type: "text", body: "Obsolete response" },
          },
        })
        .catch(() => {});
      oldCompleted();
      return;
    }
    if (values.name === "Retry" && fail) {
      fail = false;
      return route.fulfill({
        status: 503,
        json: { message: "Preview temporarily unavailable" },
      });
    }
    await route.fulfill({
      json: {
        subject: template.subject.replace("{{name}}", values.name),
        content: {
          type: "text",
          body: template.body.replace("{{name}}", values.name),
        },
      },
    });
  });
  await page.goto("/templates");
  const build = page.getByRole("tab", { name: "Build", exact: true });
  const preview = page.getByRole("tab", { name: "Preview", exact: true });
  await expect(build).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("Subject", { exact: true }).fill("Slow {{name}}");
  await build.focus();
  await build.press("End");
  await expect(preview).toBeFocused();
  await expect(preview).toHaveAttribute("aria-selected", "true");
  await started;
  await expect(
    page.getByText("Rendering preview…", { exact: true }),
  ).toBeVisible();
  await preview.press("Home");
  await expect(build).toBeFocused();
  await page.getByLabel("Subject", { exact: true }).fill("Current {{name}}");
  await build.press("ArrowRight");
  await expect(page.getByText("Current Alex", { exact: true })).toBeVisible();
  releaseOld();
  await completed;
  await expect(page.getByText("Current Alex", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Obsolete response", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Example values (JSON)", { exact: true })
    .fill('{"name":123}');
  await expect(page.getByRole("alert")).toContainText("JSON object of strings");
  await expect(page.getByText("Current Alex", { exact: true })).toHaveCount(0);
  await page
    .getByLabel("Example values (JSON)", { exact: true })
    .fill('{"name":"Retry"}');
  await expect(page.getByRole("alert")).toContainText(
    "temporarily unavailable",
  );
  await page.getByRole("button", { name: "Refresh preview" }).click();
  await expect(page.getByText("Current Retry", { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("preview-tab.png"),
    fullPage: true,
  });
  await preview.focus();
  await preview.press("ArrowLeft");
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Current {{name}}",
  );
  await page.screenshot({
    path: testInfo.outputPath("build-tab.png"),
    fullPage: true,
  });
  await preview.click();
  await expect(
    page.getByLabel("Example values (JSON)", { exact: true }),
  ).toHaveValue('{"name":"Retry"}');
  await page.getByRole("button", { name: "New template" }).click();
  await expect(build).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Hello {{name}}",
  );
  await preview.click();
  await expect(page.getByText("Hello Retry", { exact: true })).toBeVisible();
  await expect(page.getByText("Current Retry", { exact: true })).toHaveCount(0);
});
