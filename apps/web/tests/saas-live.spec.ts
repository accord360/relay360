import { test, expect, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
test.skip(
  !process.env.RELAY360_SAAS_LIVE,
  "requires dedicated local identity and capture mailbox",
);
test("real hosted sign-in protects dashboard routes and manages templates without sending keys", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120000);
  const directory = process.env.RELAY360_IDENTITY_DIRECTORY!;
  const identityApi =
    process.env.RELAY360_LIVE_IDENTITY_API || "http://localhost:35402";
  const identityUi =
    process.env.RELAY360_LIVE_IDENTITY_UI || "http://localhost:35412";
  const relayApi =
    process.env.RELAY360_LIVE_RELAY_API || "http://localhost:35808";
  const base = process.env.RELAY360_E2E_URL || "http://localhost:35170";
  const email =
    process.env.RELAY360_FIXTURE_EMAIL || "workspace-owner@example.test";
  const password = "Fixture only password 9381!";
  for (const path of [
    "/dashboard",
    "/dashboard/templates",
    "/dashboard/unknown",
    "/templates",
    "/unknown",
  ]) {
    const response = await request.get(base + path, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe("/");
  }
  const redirect = await request.get(base + "/auth/login", { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  expect(redirect.headers().location).toContain(
    identityApi + "/directories/" + directory + "/oauth/authorize",
  );
  await page.goto(
    identityUi + "/identity-directories/" + directory + "/signup",
  );
  await page
    .getByLabel("Display name", { exact: true })
    .fill("Workspace verification");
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
      async () => {
        try {
          if (process.env.RELAY360_MAILPIT_ORIGIN) {
            const mailbox = process.env.RELAY360_MAILPIT_ORIGIN;
            const list = await (
              await request.get(mailbox + "/api/v1/messages")
            ).json();
            for (const message of list.messages || []) {
              if (
                !message.To?.some(
                  (to: { Address: string }) => to.Address === email,
                )
              )
                continue;
              const data = await (
                await request.get(mailbox + "/api/v1/message/" + message.ID)
              ).json();
              verification =
                String(data.Text || "").match(
                  /http:\/\/[^\s]+\?token=[^\s]+/,
                )?.[0] || "";
              if (verification) break;
            }
          } else {
            const bodies = execFileSync(
              "python3",
              [
                "-c",
                "import email,json,sys\nfrom email import policy\nmessages=json.load(open(sys.argv[1]))\nprint(json.dumps([email.message_from_string(m,policy=policy.default).get_body(preferencelist=('plain',)).get_content() if email.message_from_string(m,policy=policy.default).is_multipart() else email.message_from_string(m,policy=policy.default).get_content() for m in messages]))",
                process.env.RELAY360_CAPTURE_MAIL_FILE!,
              ],
              { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
            );
            verification =
              (JSON.parse(bodies) as string[])
                .join("\n")
                .match(/http:\/\/[^\s]+\?token=[^\s]+/)?.[0] || "";
          }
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
  await page.goto(base + "/");
  await page.getByRole("link", { name: "Get started", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(new URL(identityUi).host));
  await page.getByLabel("Identifier", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Allow access", exact: true }).click();
  await expect(page).toHaveURL(base + "/dashboard");
  await page.getByLabel("New workspace name").fill("Verification workspace");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Workspace settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Verification workspace settings" }),
  ).toBeVisible();
  await page.getByLabel("Primary color").fill("#224466");
  await page.getByLabel("Email footer").fill("Verification footer");
  await page
    .getByRole("button", { name: "Save branding", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Branding saved");
  const session = await (await page.request.get(base + "/auth/session")).json();
  const workspace = session.workspace;
  expect(workspace).toMatch(/^ws_/);
  await page.goto(base + "/unknown-after-login");
  await expect(page).toHaveURL(base + "/dashboard");
  await page.goto(base + "/templates");
  await expect(page).toHaveURL(base + "/dashboard/templates");
  await expect(page.getByRole("tab")).toHaveText([
    "Build",
    "Preview",
    "Request body",
  ]);
  await expect(
    page.getByRole("heading", { name: "Use from your app" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Connect API", exact: true }),
  ).toHaveCount(0);
  const templateRequests: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/v1/email-templates")) {
      expect(req.headers().authorization).toBeUndefined();
      templateRequests.push(req.method());
    }
  });
  await page.getByLabel("Template name", { exact: true }).fill("welcome");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Unsaved {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page.getByLabel("Example values (JSON)").fill('{"name":"Sam"}');
  await expect(
    page.getByRole("tabpanel",{name:"Preview",exact:true}).locator("pre"),
  ).toContainText("Verification footer");
  await page.getByRole("tab", { name: "Request body", exact: true }).click();
  await expect(page.getByLabel("Email request body")).toContainText(
    "Unsaved Sam",
  );
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Unsaved {{name}}",
  );
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("saved to workspace");
  expect(templateRequests).toContain("POST");
  await page.reload();
  await page
    .getByRole("button", { name: "Load templates", exact: true })
    .click();
  await page
    .getByLabel("Saved template", { exact: true })
    .selectOption("welcome");
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Unsaved {{name}}",
  );
  await page.getByLabel("Template library").selectOption("local");
  await page.getByLabel("Template name", { exact: true }).fill("browser-copy");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Browser content");
  await page
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("saved in this browser");
  await page.reload();
  await expect(page.getByLabel("Template library")).toHaveValue("local");
  await page.getByRole("button", { name: "New template", exact: true }).click();
  await page
    .getByLabel("Saved template", { exact: true })
    .selectOption("browser-copy");
  await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
    "Browser content",
  );
  const anonymous = await browser.newContext();
  const anonymousPage = await anonymous.newPage();
  await anonymousPage.goto(base + "/dashboard/templates");
  await expect(anonymousPage).toHaveURL(base + "/");
  expect(
    await anonymousPage.evaluate(() =>
      localStorage.getItem("relay360.local-templates.v1"),
    ),
  ).toBeNull();
  await anonymous.close();
  const blocked = await request.post(base + "/api/v1/messages", {
    headers: { Origin: base, "Idempotency-Key": "authorization-only-check" },
    data: {
      channel: "email",
      sender_id: "never-send",
      to: "fixture@example.test",
      purpose: "transactional",
      subject: "Must not send",
      content: { type: "text", body: "Blocked" },
    },
  });
  expect(blocked.status()).toBe(401);
  const forbidden = await page.request.get(
    base + "/api/dashboard/workspaces/ws_" + "b".repeat(64),
  );
  expect(forbidden.status()).toBe(403);
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("radio", { name: "Dark", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".relay-app")).toHaveAttribute(
    "data-accord-theme",
    "dark",
  );
  await page
    .getByRole("heading", { name: "Email templates", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/tmp/relay360-authenticated-editor.png",
    fullPage: true,
  });
  const operator = JSON.parse(
    readFileSync(process.env.RELAY360_FIXTURE_OPERATOR_FILE!, "utf8"),
  );
  const login = await request.post(identityApi + "/v1/admin/auth/login", {
    data: operator,
  });
  expect(login.ok()).toBe(true);
  const admin = await login.json();
  const customers = await request.get(
    identityApi + "/v1/admin/identity-directories/" + directory + "/users",
    { headers: { Authorization: "Bearer " + admin.access_token } },
  );
  expect(JSON.stringify(await customers.json())).toContain(email);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.goto(base + "/dashboard/templates");
  await expect(page).toHaveURL(base + "/");
  await expect(page.getByLabel("Template body", { exact: true })).toHaveCount(
    0,
  );
});
