import { test, expect, type APIRequestContext } from "@playwright/test";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
test.skip(
  !process.env.RELAY360_SAAS_LIVE,
  "requires dedicated local identity and capture mailbox",
);
// A sandboxed srcdoc frame can load images outside Playwright route interception.
test.use({ launchOptions: { args: ["--allow-insecure-localhost"] } });
let logo: string;
let assets: ReturnType<typeof createServer>;
test.beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-logo-"));
  try {
    const key = join(dir, "key.pem");
    const cert = join(dir, "cert.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
    assets = createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (_, res) => {
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(
          '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="36"><rect width="120" height="36" fill="#224466"/><text x="12" y="24" fill="white">Relay360</text></svg>',
        );
      },
    );
    await new Promise<void>((resolve, reject) =>
      assets.once("error", reject).listen(0, "127.0.0.1", resolve),
    );
    const address = assets.address();
    if (!address || typeof address === "string")
      throw Error("Missing fixture address");
    logo = "https://127.0.0.1:" + address.port + "/relay-logo.svg";
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test.afterAll(() => {
  assets?.close();
});

test("real hosted sign-in protects dashboard routes and manages templates without sending keys", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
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
  async function register(
    page: import("@playwright/test").Page,
    email: string,
  ) {
    page.setDefaultTimeout(15000);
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
                  "import email,json,sys\nfrom email import policy\nmessages=json.load(open(sys.argv[1]))\nprint(json.dumps([email.message_from_string(m,policy=policy.default).get_body(preferencelist=('plain',)).get_content() if email.message_from_string(m,policy=policy.default).is_multipart() else email.message_from_string(m,policy=policy.default).get_content() for m in messages if sys.argv[2] in email.message_from_string(m).get('To','')]))",
                  process.env.RELAY360_CAPTURE_MAIL_FILE!,
                  email,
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
    await page
      .getByLabel(/^(Identifier|Email address or username)$/)
      .fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: /^(Continue|Sign in)$/ }).click();
    await page
      .getByRole("button", { name: "Allow access", exact: true })
      .click();
    await expect(page).toHaveURL(base + "/dashboard");
    await expect(
      page.getByRole("link", { name: "Workspace settings", exact: true }),
    ).toBeVisible();
  }
  await register(page, email);
  const initial = await (await page.request.get(base + "/auth/session")).json();
  expect(initial.workspace).toMatch(/^ws_/);
  expect(initial.workspaces).toContainEqual({
    id: initial.workspace,
    name: "Personal Workspace",
    role: "owner",
  });
  await page.reload();
  expect(
    (await (await page.request.get(base + "/auth/session")).json()).workspace,
  ).toBe(initial.workspace);
  await page
    .getByRole("link", { name: "Workspace settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Personal Workspace settings" }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Email branding", exact: true })
    .click();
  const sender = "fixture@relay360.test";
  await page.getByLabel("Logo URL (HTTPS)").fill(logo);
  await page.getByLabel("Default sender email").fill(sender);
  await page.getByLabel("Primary color").fill("#224466");
  await page.getByLabel("Email footer").fill("Verification footer");
  await page
    .getByRole("button", { name: "Save branding", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Branding saved");
  await page.reload();
  await expect(page.getByLabel("Logo URL (HTTPS)")).toHaveValue(logo);
  await expect(page.getByLabel("Default sender email")).toHaveValue(sender);
  await expect(page.getByLabel("Primary color")).toHaveValue("#224466");
  await expect(page.getByLabel("Email footer")).toHaveValue(
    "Verification footer",
  );
  const session = await (await page.request.get(base + "/auth/session")).json();
  const workspace = session.workspace;
  expect(workspace).toMatch(/^ws_/);
  await page.goto(base + "/dashboard/settings/keys");
  await page.getByLabel("Key name").fill("Fixture key");
  await page.getByRole("button", { name: "Create API key" }).click();
  await expect(page.getByRole("status")).toContainText("Copy this API key now");
  const token = (await page.locator(".workspace-secret").innerText())
    .split("\n")
    .at(-1)!;
  const listWithKey = async () =>
    (
      await request.get(base + "/api/v1/email-templates", {
        headers: { Authorization: "Bearer " + token },
      })
    ).status();
  expect(await listWithKey()).toBe(200);
  await page.reload();
  await expect(page.getByText(/Copy this API key now/)).toHaveCount(0);
  const revoke = page.getByRole("button", { name: "Revoke Fixture key" });
  await revoke.click();
  await expect(page.getByText(/Fixture key.*Revoked/)).toBeVisible();
  await expect(revoke).toBeDisabled();
  expect(await listWithKey()).toBe(401);
  await page.goto(base + "/dashboard/settings/domains");
  await page.getByLabel("Existing domain").fill("branding.example.test");
  await page.getByRole("button", { name: "Connect domain" }).click();
  await expect(
    page.getByRole("heading", {
      name: /branding.example.test.*Needs verification/,
    }),
  ).toBeVisible();
  await expect(page.locator(".workspace-settings pre")).toContainText("TXT");
  await page.goto(base + "/dashboard/settings/members");
  await expect(page.locator(".workspace-settings")).toContainText(email);
  const teammate = "viewer-" + email;
  await page.getByLabel("Teammate verified email").fill(teammate);
  await page.getByLabel("Workspace role").selectOption("viewer");
  await page.getByRole("button", { name: "Create invitation" }).click();
  const invitation = (await page.locator(".workspace-secret").innerText())
    .split("\n")
    .at(-1)!;
  if (new URL(invitation).origin !== base)
    throw Error("Invalid invitation origin");
  const second = await browser.newContext();
  try {
    const viewer = await second.newPage();
    await register(viewer, teammate);
    const personal = (
      await (await viewer.request.get(base + "/auth/session")).json()
    ).workspace;
    expect(personal).not.toBe(workspace);
    const teamUrl = base + "/api/dashboard/workspaces/" + workspace;
    expect((await viewer.request.get(teamUrl)).status()).toBe(403);
    await viewer.goto(invitation);
    await viewer.getByRole("button", { name: "Join workspace" }).click();
    await expect(viewer.getByLabel("Switch workspace")).toHaveValue(workspace);
    await viewer.goto(base + "/dashboard/settings/branding");
    await expect(viewer.getByLabel("Primary color")).toHaveValue("#224466");
    await expect(viewer.getByLabel("Primary color")).toBeDisabled();
    expect(
      (
        await viewer.request.post(teamUrl, {
          headers: { Origin: base },
          data: { action: "create_key", name: "Viewer denied" },
        })
      ).status(),
    ).toBe(403);
    await viewer.getByLabel("Switch workspace").selectOption(personal);
    await expect(viewer.getByLabel("Logo URL (HTTPS)")).toHaveValue("");
    await viewer.getByLabel("Switch workspace").selectOption(workspace);
    await expect(viewer.getByLabel("Primary color")).toBeDisabled();
    await page.reload();
    const remove = page.getByRole("button", { name: "Remove " + teammate });
    await remove.click();
    await expect(remove).toHaveCount(0);
    expect((await viewer.request.get(teamUrl)).status()).toBe(403);
  } finally {
    await second.close();
  }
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
  await page.getByLabel("Body format").selectOption("html");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("<p>Hello {{name}}</p>");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  const htmlPreview = page.frameLocator('iframe[title="Email preview"]');
  const logoImage = htmlPreview.getByRole("img", { name: "Workspace logo" });
  await expect(logoImage).toHaveAttribute("src", logo);
  await expect
    .poll(() =>
      logoImage.evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBe(120);
  await expect(htmlPreview.locator("body")).toContainText(
    "Verification footer",
  );
  await expect(page.locator(".email-brand-preview")).toContainText(sender);
  const wrap = htmlPreview.locator("body > div");
  await expect(wrap).toHaveCSS("border-top-color", "rgb(34, 68, 102)");
  await expect(wrap).toHaveCSS("border-top-width", "4px");
  await expect(wrap).toHaveCSS("padding-top", "24px");
  await page.getByRole("tab", { name: "Build", exact: true }).click();
  await page.getByLabel("Body format").selectOption("text");
  await page
    .getByLabel("Template body", { exact: true })
    .fill("Unsaved {{name}}");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await page.getByLabel("Example values (JSON)").fill('{"name":"Sam"}');
  await expect(
    page.getByRole("tabpanel", { name: "Preview", exact: true }).locator("pre"),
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
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page.getByRole("button", { name: "Refresh library" }).click();
  await page
    .locator(".template-list-item")
    .filter({ hasText: "welcome" })
    .click();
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
  await page.getByRole("button", { name: /^Browse templates/ }).click();
  await page
    .locator(".template-list-item")
    .filter({ hasText: "browser-copy" })
    .click();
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
  if (process.env.RELAY360_TEMPLATE_SMTP_CONFIG) {
    const fixture = process.env.RELAY360_TEMPLATE_SMTP_CONFIG;
    const saved = {
      name: "account-confirmation",
      subject: "Account confirmation for {{name}}",
      format: "html",
      body: '<p>Confirm {{name}}</p><a href="{{url:confirmation_link}}">Confirm account</a>',
    };
    const values = {
      name: "Alex",
      confirmation_link: "https://example.test/confirm",
    };
    const payload = {
      channel: "email",
      sender_id: "local-email",
      to: "fixture@relay360.test",
      purpose: "transactional",
      content: { type: "saved_template", name: saved.name, values },
    };
    await page.getByLabel("Template library").selectOption("workspace");
    await page
      .getByRole("button", { name: "New template", exact: true })
      .click();
    await page.getByLabel("Template name", { exact: true }).fill(saved.name);
    await page.getByLabel("Subject", { exact: true }).fill(saved.subject);
    await page.getByLabel("Body format").selectOption(saved.format);
    await page.getByLabel("Template body", { exact: true }).fill(saved.body);
    await page
      .getByRole("button", { name: "Save template", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("saved to workspace");
    await page.reload();
    await page.getByRole("button", { name: /^Browse templates/ }).click();
    await page
      .locator(".template-list-item")
      .filter({ hasText: saved.name })
      .click();
    await expect(page.getByLabel("Template body", { exact: true })).toHaveValue(
      saved.body,
    );
    // Even Local SMTP does not authorize an unprovisioned customer workspace.
    expect(
      (
        await page.request.post(base + "/api/v1/messages", {
          headers: {
            Origin: base,
            "Idempotency-Key": "unprovisioned-workspace",
          },
          data: payload,
        })
      ).status(),
    ).toBe(403);
    await page.goto(base + "/dashboard/settings/branding");
    await page.getByLabel("Default sender email").fill("fixture@relay360.test");
    await page
      .getByRole("button", { name: "Save branding", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("Branding saved");
    expect(
      (
        await page.request.post(
          base + "/api/dashboard/workspaces/" + workspace,
          {
            headers: { Origin: base },
            data: { action: "connect_domain", domain: "relay360.test" },
          },
        )
      ).ok(),
    ).toBe(true);
    execFileSync(
      "python3",
      [
        "../../scripts/provision_template_fixture.py",
        fixture,
        "provision",
        workspace,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    await page.goto(base + "/dashboard");
    await page
      .getByRole("button", { name: "Use saved template", exact: true })
      .click();
    await page
      .getByLabel("Saved workspace template")
      .selectOption("account-confirmation");
    await page.getByLabel("Sender ID", { exact: true }).fill("local-email");
    await page.getByLabel(/^Recipient email/).fill("fixture@relay360.test");
    await page.getByLabel("name", { exact: true }).fill("Alex");
    await page
      .getByLabel("confirmation_link", { exact: true })
      .fill(values.confirmation_link);
    const preview = page.getByLabel("Rendered template preview");
    await expect(preview).toContainText("Account confirmation for Alex");
    await expect(
      page
        .frameLocator('iframe[title="Saved template email preview"]')
        .getByText("Confirm Alex", { exact: true }),
    ).toBeVisible();
    const savedPreview = page.frameLocator(
      'iframe[title="Saved template email preview"]',
    );
    await expect(savedPreview.locator("body > div")).toHaveCSS(
      "border-top-color",
      "rgb(34, 68, 102)",
    );
    await expect(savedPreview.locator("body > div")).toHaveCSS(
      "border-top-width",
      "4px",
    );
    const acceptance = page.waitForResponse(
      (response) =>
        response.url() === base + "/api/v1/messages" &&
        response.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Queue message", exact: true })
      .click();
    const response = await acceptance;
    expect(response.status()).toBe(202);
    expect(response.request().headers().authorization).toBeUndefined();
    expect(response.request().postDataJSON()).toEqual(payload);
    const receipt = await response.json();
    await expect(
      page.getByRole("heading", { name: "Message accepted", exact: true }),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(
                base + "/api/v1/messages/" + receipt.message_id,
              )
            ).json()
          ).status,
      )
      .toBe("submitted");
    await page
      .getByRole("link", { name: "Look up status", exact: true })
      .click();
    await expect(page.locator(".status-result h2")).toHaveText("Submitted");
    await expect(page.locator(".status-result")).toContainText(
      receipt.message_id,
    );
    // Changing the source after acceptance cannot change an exact retry's original snapshot.
    expect(
      (
        await page.request.post(base + "/api/v1/email-templates", {
          headers: { Origin: base },
          data: { ...saved, subject: "Changed after acceptance" },
        })
      ).status(),
    ).toBe(204);
    const replay = await page.request.post(base + "/api/v1/messages", {
      headers: {
        Origin: base,
        "Idempotency-Key": response.request().headers()["idempotency-key"],
      },
      data: payload,
    });
    expect(replay.status()).toBe(202);
    expect(await replay.json()).toEqual(receipt);
    await expect
      .poll(
        () => {
          try {
            return JSON.parse(
              execFileSync(
                "python3",
                [
                  "../../scripts/provision_template_fixture.py",
                  fixture,
                  "mail",
                  receipt.message_id,
                ],
                { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
              ),
            ).matches;
          } catch {
            return 0;
          }
        },
        { timeout: 20000 },
      )
      .toBe(1);
    if (process.env.RELAY_BRAND_CAPTURE) {
      const { captureBrandedMail } = await import("./branded-mail");
      await captureBrandedMail(
        page,
        base,
        workspace,
        fixture,
        process.env.RELAY_BRAND_CAPTURE,
      );
    }
    await page.screenshot({
      path: "/tmp/relay360-saved-template-accepted.png",
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(base + "/");
  await page.goto(base + "/dashboard/templates");
  await expect(page).toHaveURL(base + "/");
  await expect(page.getByLabel("Template body", { exact: true })).toHaveCount(
    0,
  );
});
