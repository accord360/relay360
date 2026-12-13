import { test, expect } from "@playwright/test";

test.skip(
  !process.env.RELAY360_E2E_PREVIEW_STACK,
  "Requires an isolated queue-only API with fixture-key; never run against live delivery",
);
test("real draft preview and authenticated queue-only sending", async ({
  page,
  request,
}) => {
  await page.goto("/templates");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByText("Hello Alex", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await page.getByLabel("Body format", { exact: true }).selectOption("html");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("<p>Hello {{name}}</p>");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page
    .getByLabel("Example values (JSON)", { exact: true })
    .fill('{"name":"<Alex>"}');
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(
    page
      .frameLocator('iframe[title="Email preview"]')
      .getByText("Hello <Alex>", { exact: true }),
  ).toBeVisible();
  await expect(page.locator('iframe[title="Email preview"]')).toHaveAttribute(
    "sandbox",
    "",
  );
  await page.getByLabel("Example values (JSON)", { exact: true }).fill("{}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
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
  await page.getByLabel("Template name", { exact: true }).fill("welcome");
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(
    page.getByText("Template saved. Future sends use this version."),
  ).toBeVisible();
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page
    .locator(".template-list-item")
    .filter({ hasText: "welcome" })
    .click();
  await page.getByLabel("Subject", { exact: true }).fill("Edited {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByText("Edited Alex", { exact: true })).toBeVisible();
  const saved = await request.get("/api/v1/email-templates", {
    headers: { Authorization: "Bearer fixture-key" },
  });
  expect((await saved.json())[0].subject).toBe("Hello {{name}}");
  await page.getByRole("button", { name: /^Disconnect API/ }).click();
  await page
    .getByRole("link", { name: "Compose message", exact: true })
    .click();
  await page.getByRole("button", { name: "Load local example" }).click();
  await page.getByRole("button", { name: "Queue message" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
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
  await page.getByRole("button", { name: "Load local example" }).click();
  await page.getByRole("button", { name: "Queue message" }).click();
  await expect(
    page.getByRole("heading", { name: "Message accepted" }),
  ).toBeVisible();
});
