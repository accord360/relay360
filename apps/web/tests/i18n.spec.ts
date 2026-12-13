import { test, expect, type Page } from "@playwright/test";
import { translate } from "../src/i18n-core.mjs";
const p = (source: string) => translate(source, "hi");
const workspace = "ws_" + "a".repeat(64);
async function fixture(page: Page) {
  const requests: any[] = [];
  await page.route(/\/dashboard(?:\/[^?]*)?(?:\?.*)?$/, async (route) => {
    if (route.request().isNavigationRequest())
      return route.fulfill({ response: await page.request.get("/") });
    return route.continue();
  });
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        authenticated: true,
        email: "viewer@example.test",
        workspace,
        workspaces: [{ id: workspace, name: "Acme Ω", role: "owner" }],
      },
    }),
  );
  await page.route("**/api/dashboard/workspaces/*", (route) =>
    route.fulfill({
      json: {
        id: workspace,
        name: "Acme Ω",
        role: "owner",
        members: [],
        keys: [],
        domains: [],
        branding: {
          logo_url: "",
          primary_color: "#224466",
          footer: "Customer footer",
          default_sender: "sender@example.test",
        },
      },
    }),
  );
  await page.route("**/api/config", (route) =>
    route.fulfill({
      json: {
        mode: "simulate",
        channels: { email: true, sms: false, whatsapp: false },
      },
    }),
  );
  await page.route("**/api/v1/email-templates", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/v1/messages**", (route) => {
    if (route.request().method() === "POST") {
      requests.push({
        payload: route.request().postDataJSON(),
        key: route.request().headers()["idempotency-key"],
      });
      return route.fulfill({
        json: { message_id: "msg_locale", status: "queued" },
        status: 202,
      });
    }
    return route.fulfill({
      json: { message_id: "msg_locale", channel: "email", status: "submitted" },
    });
  });
  return requests;
}

test("public preference persists, updates metadata/accessibility and unsupported preferences fall back", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("hi");
  await expect(
    page.getByRole("link", { name: p("Sign in"), exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    p("Your application email."),
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await expect(page).toHaveTitle(p("Relay360 · Messaging console"));
  await page.reload();
  await expect(
    page.getByRole("combobox", { name: p("Language"), exact: true }),
  ).toHaveValue("hi");
  await page.evaluate(() =>
    localStorage.setItem("relay360.locale.v1", "unsupported"),
  );
  await page.reload();
  await expect(
    page.getByRole("combobox", { name: "Language", exact: true }),
  ).toHaveValue("en");
});

test("storage denial still permits in-memory locale selection", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem,
      set = Storage.prototype.setItem;
    Storage.prototype.getItem = function (key) {
      if (key === "relay360.locale.v1") throw Error("unavailable");
      return get.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key === "relay360.locale.v1") throw Error("unavailable");
      return set.call(this, key, value);
    };
  });
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("hi");
  await expect(
    page.getByRole("link", { name: p("Sign in"), exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("locale switches preserve compose state, workspace identity and exact API payload", async ({
  page,
}) => {
  const requests = await fixture(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Load local example" }).click();
  await page
    .getByLabel("Subject", { exact: true })
    .fill("Customer-owned subject Ω");
  const idempotency = await page.getByLabel("Idempotency key").inputValue();
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("hi");
  await expect(page.getByLabel(p("Subject"), { exact: true })).toHaveValue(
    "Customer-owned subject Ω",
  );
  await expect(page.getByLabel(p("Idempotency key"))).toHaveValue(idempotency);
  await expect(
    page.getByRole("navigation", { name: p("Main navigation") }),
  ).toBeVisible();
  await expect(page.getByLabel(p("Switch workspace"))).toContainText("Acme Ω");
  await page
    .getByRole("button", { name: p("Queue message"), exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: p("Message accepted"), exact: true }),
  ).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].key).toBe(idempotency);
  expect(requests[0].payload).toMatchObject({
    channel: "email",
    sender_id: "local-email",
    to: "fixture@relay360.test",
    purpose: "transactional",
    subject: "Customer-owned subject Ω",
    content: { type: "text" },
  });
  expect(requests[0].payload.content.body).toContain("Hello Ada,");
  expect(JSON.stringify(requests[0])).not.toMatch(/[\u0900-\u097f]/);
});

test("template controls, stored local errors, guide and workspace fields follow locale without translating drafts", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/dashboard/templates");
  await page
    .getByLabel("Template name", { exact: true })
    .fill("unchanged-draft");
  await page.getByLabel("Subject", { exact: true }).fill("Hello {{name}} Ω");
  await page.route("**/api/v1/email-templates", (route) =>
    route.fulfill({
      status: 400,
      json: {
        message: "Enter a template name, subject and body before saving.",
      },
    }),
  );
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveText(
    "Enter a template name, subject and body before saving.",
  );
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("hi");
  await expect(
    page.getByLabel(p("Template name"), { exact: true }),
  ).toHaveValue("unchanged-draft");
  await expect(page.getByLabel(p("Subject"), { exact: true })).toHaveValue(
    "Hello {{name}} Ω",
  );
  await expect(page.getByRole("alert")).toHaveText(
    p("Enter a template name, subject and body before saving."),
  );
  await expect(
    page.getByRole("tab", { name: p("Preview"), exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: p("API guide"), exact: true }).click();
  await expect(
    page.getByRole("heading", { name: p("What the statuses actually mean") }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: p("Workspace settings"), exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: translate("{workspace} settings", "hi", { workspace: "Acme Ω" }),
    }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: p("Email branding"), exact: true })
    .click();
  await expect(page.getByLabel(p("Default sender email"))).toHaveValue(
    "sender@example.test",
  );
  await page
    .getByRole("combobox", { name: p("Language"), exact: true })
    .selectOption("en");
  await expect(page.getByLabel("Default sender email")).toHaveValue(
    "sender@example.test",
  );
});

for (const sample of [
  {
    zone: "America/Los_Angeles",
    at: "2026-01-01T00:30:00Z",
    expected: "Dec 31, 2025, 4:30:00 PM PST",
  },
  {
    zone: "Asia/Kolkata",
    at: "2026-01-01T00:30:00Z",
    expected: "Jan 1, 2026, 6:00:00 AM GMT+5:30",
  },
  {
    zone: "America/New_York",
    at: "2026-03-08T06:59:00Z",
    expected: "Mar 8, 2026, 1:59:00 AM EST",
  },
  {
    zone: "America/New_York",
    at: "2026-03-08T07:01:00Z",
    expected: "Mar 8, 2026, 3:01:00 AM EDT",
  },
  {
    zone: "America/New_York",
    at: "2026-11-01T05:30:00Z",
    expected: "Nov 1, 2026, 1:30:00 AM EDT",
  },
  {
    zone: "America/New_York",
    at: "2026-11-01T06:30:00Z",
    expected: "Nov 1, 2026, 1:30:00 AM EST",
  },
])
  test(`browser instant ${sample.zone} ${sample.at}`, async ({ browser }) => {
    const context = await browser.newContext({
      timezoneId: sample.zone,
      locale: "en-US",
    });
    try {
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date(sample.at));
      await fixture(page);
      await page.addInitScript(() => {
        (window as any).timeSnapshots = [];
        new MutationObserver(() => {
          const text = document.querySelector(
            '[data-testid="last-checked"]',
          )?.textContent;
          if (text) (window as any).timeSnapshots.push(text);
        }).observe(document, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      });
      await page.goto("/dashboard/lookup?id=msg_locale");
      await expect(page.getByTestId("last-checked")).toHaveText(
        sample.expected,
      );
      await expect(page.getByTestId("last-checked")).toHaveAttribute(
        "datetime",
        new Date(sample.at).toISOString(),
      );
      const snapshots = await page.evaluate(
        () => (window as any).timeSnapshots as string[],
      );
      expect(snapshots.length).toBeGreaterThan(0);
      expect(snapshots.every((text) => text === sample.expected)).toBe(true);
      const detected = await page.evaluate(
        () => Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
      expect(
        sample.zone === "Asia/Kolkata"
          ? ["Asia/Calcutta", "Asia/Kolkata"]
          : [sample.zone],
      ).toContain(detected);
      await page
        .getByRole("combobox", { name: "Language", exact: true })
        .selectOption("hi");
      await expect(page.getByTestId("last-checked")).toHaveText(
        await page.evaluate(
          (at) =>
            new Intl.DateTimeFormat("hi", {
              dateStyle: "medium",
              timeStyle: "long",
            }).format(new Date(at)),
          sample.at,
        ),
      );
    } finally {
      await context.close();
    }
  });

test("Hindi remains usable on narrow public and template screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("hi");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(391);
  await fixture(page);
  await page.goto("/dashboard/templates");
  await expect(
    page.getByRole("heading", { name: p("Email templates"), exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: p("Language"), exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(391);
  await page.screenshot({
    path: "/tmp/relay360-i18n-mobile.png",
    fullPage: true,
  });
});
