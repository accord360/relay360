import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
test.skip(
  !process.env.RELAY360_SAAS_LIVE,
  "requires scripts/verify_saas.py isolated real identity stack",
);
test("real hosted signup, verified directory sign-in, onboarding, branding, templates and scoped keys", async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  const directory = process.env.RELAY360_IDENTITY_DIRECTORY!;
  const email = "workspace-owner@example.test",
    password = "Fixture only password 9381!";
  await page.goto(
    `http://localhost:35412/identity-directories/${directory}/signup`,
  );
  await page
    .getByLabel("Display name", { exact: true })
    .fill("Workspace Owner");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Request completed" }),
  ).toBeVisible();
  let verification = "";
  await expect
    .poll(
      () => {
        try {
          const bodies = execFileSync(
            "python3",
            [
              "-c",
              `import email,json,sys\nfrom email import policy\nmessages=json.load(open(sys.argv[1]))\nprint(json.dumps([email.message_from_string(m,policy=policy.default).get_body(preferencelist=('plain',)).get_content() if email.message_from_string(m,policy=policy.default).is_multipart() else email.message_from_string(m,policy=policy.default).get_content() for m in messages]))`,
              process.env.RELAY360_CAPTURE_MAIL_FILE!,
            ],
            { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
          );
          verification =
            (JSON.parse(bodies) as string[])
              .join("\n")
              .match(/http:\/\/localhost:35412\/[^\s]+\?token=[^\s]+/)?.[0] ||
            "";
        } catch {}
        return Boolean(verification);
      },
      { timeout: 20000 },
    )
    .toBe(true);
  await page.goto(verification);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Request completed" }),
  ).toBeVisible();
  await page.goto("/settings");
  await page
    .getByRole("link", { name: "Sign in or create an account" })
    .click();
  await expect(page).toHaveURL(/localhost:35412/);
  await page.getByLabel("Identifier", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Allow access", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:35170/");
  await page.getByLabel("New workspace name").fill("Acme Relay");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Workspace settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Acme Relay settings" }),
  ).toBeVisible();
  await page.getByLabel("Primary color").fill("#224466");
  await page.getByLabel("Default sender email").fill("hello@example.test");
  await page.getByLabel("Email footer").fill("Acme support team");
  await page
    .getByRole("button", { name: "Save branding", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Branding saved");
  await page.getByLabel("Existing domain").fill("example.test");
  await page
    .getByRole("button", { name: "Connect domain", exact: true })
    .click();
  await expect(page.getByText(/_relay360.example.test/)).toBeVisible();
  await page.getByLabel("Key name").fill("Backend service");
  await page
    .getByRole("button", { name: "Create API key", exact: true })
    .click();
  const key = (await page.getByRole("status").textContent())!.match(
    /relay_[a-f0-9]{64}/,
  )![0];
  const session = await (await page.request.get("/auth/session")).json();
  const workspace = session.workspace;
  const forbidden = await page.request.get(
    "/api/dashboard/workspaces/ws_" + "a".repeat(64),
  );
  expect(forbidden.status()).toBe(403);
  await page
    .getByRole("link", { name: "Email templates", exact: true })
    .click();
  await page.getByLabel("Template name", { exact: true }).fill("welcome");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Unsaved welcome {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(
    page.locator("pre").filter({ hasText: "Unsaved welcome Alex" }),
  ).toBeVisible();
  await expect(
    page.locator("pre").filter({ hasText: "Acme support team" }),
  ).toBeVisible();
  await expect(page.getByText("From: hello@example.test")).toBeVisible();
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Unsaved welcome {{name}}",
  );
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Template saved");
  const templates = await request.get(
    "http://localhost:35808/v1/email-templates",
    { headers: { Authorization: "Bearer " + key } },
  );
  expect(templates.status()).toBe(200);
  expect((await templates.json())[0].name).toBe("welcome");
  await page
    .getByRole("link", { name: "Workspace settings", exact: true })
    .click();
  await page.getByLabel("New workspace name").fill("Second workspace");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Second workspace settings" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Email templates", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Load templates", exact: true })
    .click();
  await expect(page.getByLabel("Saved template").locator("option")).toHaveCount(
    1,
  );
  await page
    .getByRole("link", { name: "Workspace settings", exact: true })
    .click();
  await page.getByLabel("Active workspace").selectOption(workspace);
  await page
    .getByRole("button", { name: "Revoke Backend service", exact: true })
    .click();
  await expect(
    page.getByText("Backend service · Revoked", { exact: true }),
  ).toBeVisible();
  expect(
    (
      await request.get("http://localhost:35808/v1/email-templates", {
        headers: { Authorization: "Bearer " + key },
      })
    ).status(),
  ).toBe(401);
  await page
    .getByRole("link", { name: "Email templates", exact: true })
    .click();
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Unsaved welcome {{name}}",
  );
  await page
    .getByRole("combobox", { name: "Appearance", exact: true })
    .selectOption("dark");
  await expect(page.locator('[data-accord-theme="dark"]')).toBeVisible();
  await page
    .getByRole("heading", { name: "Email templates", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/tmp/relay360-saas-dashboard.png",
    fullPage: true,
  });
  // Customer appears in the dedicated upstream directory; Relay360 does not create a parallel password account.
  const operator = JSON.parse(
    readFileSync(process.env.RELAY360_FIXTURE_OPERATOR_FILE!, "utf8"),
  );
  const login = await request.post(
    "http://localhost:35402/v1/admin/auth/login",
    { data: operator },
  );
  expect(login.ok()).toBe(true);
  const admin = await login.json();
  const customers = await request.get(
    `http://localhost:35402/v1/admin/identity-directories/${directory}/users`,
    { headers: { Authorization: "Bearer " + admin.access_token } },
  );
  expect(customers.ok()).toBe(true);
  expect(JSON.stringify(await customers.json())).toContain(email);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }),
  ).toBeVisible();
  expect(
    (await (await page.request.get("/auth/session")).json()).authenticated,
  ).toBe(false);
});
