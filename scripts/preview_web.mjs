/** Disposable loopback UI preview. Fixture data only; no credentials, upstreams or email. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname, sep } from "node:path";
const dist = fileURLToPath(new URL("../apps/web/dist/", import.meta.url));
const workspace = "ws_" + "a".repeat(64);
let authenticated = true;
let templates = [
  {
    name: "account-confirmation",
    subject: "Confirm your account, {{name}}",
    format: "text",
    body: "Hello {{name}},\n\nYour account is ready to confirm. This sample preview never sends email.\n\nThe team",
  },
  {
    name: "account-welcome",
    subject: "Welcome to your workspace",
    format: "text",
    body: "Hello {{name}},\n\nYour workspace is ready. Everything you need to get started is in one place.\n\nWe’re glad you’re here.\nThe team",
  },
  {
    name: "password-reset",
    subject: "Reset your password",
    format: "text",
    body: "Hello {{name}},\n\nWe received a request to reset your password. If this wasn’t you, you can ignore this email.",
  },
  {
    name: "order-confirmation",
    subject: "Your order is confirmed",
    format: "html",
    body: "<h1>Thank you, {{name}}.</h1><p>Your order is confirmed. We’ll let you know when it’s on its way.</p>",
  },
];
const detail = {
  id: workspace,
  name: "Preview workspace",
  role: "editor",
  branding: {
    logo_url: "",
    primary_color: "#059669",
    footer: "Sent with care by your team",
    default_sender: "",
  },
  domains: [],
  members: [],
  keys: [],
};
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const json = (value, code = 200) => {
    res.writeHead(code, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(value));
  };
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 300000)
        return json({ message: "Preview request too large" }, 413);
    }
    const payload = body ? JSON.parse(body) : null;
    if (path === "/auth/login") {
      authenticated = true;
      res.writeHead(302, { Location: "/dashboard/templates" });
      return res.end();
    }
    if (path === "/auth/logout") {
      authenticated = false;
      return json({});
    }
    if (path === "/auth/session")
      return json({
        enabled: true,
        authenticated,
        email: "preview@example.test",
        workspace,
        workspaces: [{ id: workspace, name: detail.name, role: detail.role }],
      });
    if (path === "/api/config")
      return json({
        mode: "simulate",
        channels: { email: true, sms: false, whatsapp: false },
      });
    if (path.startsWith("/api/") && !authenticated)
      return json({ message: "Sign in to the fixture preview" }, 401);
    if (
      path === "/api/dashboard/workspaces/" + workspace &&
      req.method === "GET"
    )
      return json(detail);
    if (path === "/api/v1/email-templates/preview") {
      const { template, values = {} } = payload;
      const render = (text, html = false) =>
        text.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key) =>
          html ? escape(values[key] ?? "") : String(values[key] ?? ""),
        );
      return json({
        subject: render(template.subject),
        content: {
          type: template.format,
          body: render(template.body, template.format === "html"),
        },
      });
    }
    if (path === "/api/v1/email-templates") {
      if (req.method === "POST") {
        templates = [
          ...templates.filter((t) => t.name !== payload.name),
          payload,
        ];
        res.writeHead(204);
        return res.end();
      }
      return json(templates);
    }
    if (path.startsWith("/api/"))
      return json(
        {
          message:
            "Preview only. No messages or workspace changes are submitted.",
        },
        403,
      );
    if (!authenticated && path.startsWith("/dashboard")) {
      res.writeHead(302, { Location: "/" });
      return res.end();
    }
    if (req.method !== "GET")
      return json({ message: "Method unavailable" }, 405);
    const file = resolve(dist, "." + decodeURIComponent(path));
    if (file !== resolve(dist) && !file.startsWith(resolve(dist) + sep))
      return json({ message: "Not found" }, 404);
    let data;
    let type;
    try {
      data = await readFile(file);
      type = mime[extname(file)];
    } catch {
      if (extname(path)) return json({ message: "Not found" }, 404);
      data = await readFile(resolve(dist, "index.html"));
      type = "text/html";
    }
    res.writeHead(200, {
      "Content-Type": type || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(data);
  } catch {
    json({ message: "Preview request could not be completed" }, 400);
  }
}).listen(Number(process.env.RELAY360_PREVIEW_PORT || 3171), "127.0.0.1", () =>
  console.log(
    "Fixture-only dashboard preview: http://localhost:" +
      (process.env.RELAY360_PREVIEW_PORT || 3171) +
      "/dashboard/templates",
  ),
);
