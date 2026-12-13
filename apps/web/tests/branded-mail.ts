import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Opt-in samples for the disposable, loopback-only Postfix test stack.
export async function captureBrandedMail(
  page: Page,
  base: string,
  workspace: string,
  fixture: string,
  output: string,
) {
  const { smtp } = JSON.parse(readFileSync(fixture, "utf8"));
  expect(smtp).toMatch(/^relay360-template-mail-[a-f0-9]+$/);
  expect(base).toBe("http://localhost:35170");
  const api = page.request;
  const headers = { Origin: base };
  const sender = "fixture@relay360.test";
  const footer = "Relay360  ·  Accord360 Cloud  ·  Test workspace";
  // Embed the app mark so the captured examples outlive the temporary HTTPS fixture.
  const icon = await page.evaluate(
    async (svg) => {
      const image = new Image();
      image.src = "data:image/svg+xml;base64," + btoa(svg);
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 80;
      canvas.getContext("2d")!.drawImage(image, 0, 0, 80, 80);
      return canvas.toDataURL();
    },
    readFileSync("public/favicon.svg", "utf8"),
  );
  const branding = {
    logo_url: "",
    primary_color: "#176B46",
    footer,
    default_sender: sender,
  };
  expect(
    (
      await api.post(base + "/api/dashboard/workspaces/" + workspace, {
        headers,
        data: { action: "branding", branding },
      })
    ).ok(),
  ).toBe(true);
  function card(category: string, title: string, content: string) {
    return `<div style="font-family:Arial,sans-serif;color:#172f27;max-width:560px;margin:0 auto;padding:24px;background:#f4f8f5;border-radius:14px"><table role="presentation"><tr><td><img src="${icon}" width="36" height="36" alt="Relay360 logo"></td><td style="font-size:22px;font-weight:bold;padding-left:8px">Relay360</td></tr></table><div style="background:#ffffff;padding:26px;margin-top:22px;border:1px solid #dbe8df;border-radius:12px"><strong style="color:#176b46;font-size:12px;letter-spacing:1px">${category}</strong><h1 style="font-size:24px;line-height:1.3;margin:12px 0 16px">${title}</h1><div style="font-size:16px;line-height:1.6">${content}</div></div></div>`;
  }
  const samples = [
    {
      name: "welcome-team",
      subject: "Welcome to Relay360, {{name}}",
      format: "html",
      body: card(
        "WORKSPACE",
        "Welcome, {{name}}!",
        '<p>Your workspace is ready. Invite your team and create your first email template.</p><p><a style="display:inline-block;border-radius:8px;padding:12px 20px;background:#176b46;color:white;text-decoration:none" href="{{url:link}}">Open workspace</a></p>',
      ),
      values: { name: "Asha", link: "https://example.test/workspace" },
      expected: "Welcome to Relay360, Asha",
      tokens: ["Welcome, Asha!", "https://example.test/workspace"],
    },
    {
      name: "payment-receipt",
      subject: "Relay360 receipt {{reference}}",
      format: "html",
      body: card(
        "PAYMENT RECEIVED",
        "Thank you, {{name}}.",
        '<p>Payment for {{company}} has been received.</p><hr><p>Receipt <strong>{{reference}}</strong></p><p>Team plan · December 2026</p><h2 style="color:#176b46">{{amount}}</h2>',
      ),
      values: {
        name: "Asha",
        company: "Pine & Lake",
        reference: "R360-1042",
        amount: "₹1,499.00",
      },
      expected: "Relay360 receipt R360-1042",
      tokens: ["Pine &amp; Lake", "₹1,499.00", "R360-1042"],
    },
    {
      name: "verification-hi",
      subject: "Relay360 का सत्यापन कोड",
      format: "html",
      body: card(
        "खाता सत्यापन",
        "नमस्ते {{name}}!",
        '<p>अपने खाते की पुष्टि के लिए यह कोड दर्ज करें।</p><div style="color:#176b46;background:#edf7ef;text-align:center;padding:16px;letter-spacing:6px;font-size:30px"><strong>{{code}}</strong></div><p>यह कोड {{minutes}} मिनट तक मान्य है। इसे किसी से साझा न करें।</p>',
      ),
      values: { name: "आशा", code: "482193", minutes: "10" },
      expected: "Relay360 का सत्यापन कोड",
      tokens: ["आशा", "482193", "10 मिनट"],
    },
    {
      name: "order-text",
      subject: "Relay360 order {{order}} has shipped",
      format: "text",
      body: "Relay360\n\nHi {{name}},\n\nYour order {{order}} is on its way. Expected arrival: {{date}}.\n\nThanks,\nThe Relay360 team",
      values: { name: "Asha", order: "ORD-2107", date: "16 December 2026" },
      expected: "Relay360 order ORD-2107 has shipped",
      tokens: ["Hi Asha", "ORD-2107", "16 December 2026"],
    },
  ];
  const records = [];
  for (const { values, expected, tokens, ...template } of samples) {
    const templates = base + "/api/v1/email-templates";
    expect(
      (await api.post(templates, { headers, data: template })).status(),
    ).toBe(204);
    const preview = await api.post(templates + "/preview", {
      headers,
      data: { template, values, branding },
    });
    expect(preview.ok()).toBe(true);
    const rendered = await preview.json();
    expect(rendered.subject).toBe(expected);
    for (const value of [...tokens, footer])
      expect(rendered.content.body).toContain(value);
    const send = (fields: object) =>
      api.post(base + "/api/v1/messages", {
        headers: {
          ...headers,
          "Idempotency-Key":
            "branded-" + template.name + (fields === values ? "" : "-invalid"),
        },
        data: {
          channel: "email",
          sender_id: "local-email",
          to: sender,
          purpose: "transactional",
          content: {
            type: "saved_template",
            name: template.name,
            values: fields,
          },
        },
      });
    expect([400, 422]).toContain((await send({})).status());
    const accepted = await send(values);
    expect(accepted.status()).toBe(202);
    const receipt = await accepted.json();
    expect(await (await send(values)).json()).toEqual(receipt);
    await expect
      .poll(
        async () =>
          (
            await (
              await api.get(base + "/api/v1/messages/" + receipt.message_id)
            ).json()
          ).status,
        { timeout: 12000 },
      )
      .toBe("submitted");
    records.push({
      id: receipt.message_id,
      subject: expected,
      body: rendered.content.body,
      format: template.format,
    });
  }
  await expect
    .poll(
      () =>
        execFileSync("docker", ["exec", smtp, "cat", "/var/mail/fixture"], {
          encoding: "utf8",
        }).split(/^From /m).length,
      { timeout: 10000 },
    )
    .toBe(6);
  const mbox = execFileSync("docker", [
    "exec",
    smtp,
    "cat",
    "/var/mail/fixture",
  ]);
  writeFileSync(join(output, "records.json"), JSON.stringify(records), {
    mode: 0o600,
  });
  writeFileSync(join(output, "mailbox"), mbox, { mode: 0o600 });
}
