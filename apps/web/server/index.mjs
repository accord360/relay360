import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { guardFrontend } from "./routes.mjs";
import { dashboardAuth, validateProductionWeb } from "./auth.mjs";
import { handleApi } from "./proxy.mjs";
validateProductionWeb(dashboardAuth, process.env);
const root =
  process.env.RELAY360_WEB_DIST ||
  fileURLToPath(new URL("../dist/", import.meta.url));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
export const server = createServer(async (req, res) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    if (await dashboardAuth.handle(req, res)) return;
    if (req.url?.startsWith("/api/")) return await handleApi(req, res);
    if (req.url === "/healthz" && req.method === "GET") {
      res.writeHead(200);
      return res.end("ok");
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      return res.end();
    }
    let path = decodeURIComponent(
      new URL(req.url ?? "/", "http://localhost").pathname,
    );
    if (await guardFrontend(req, res, dashboardAuth)) return;
    const file = resolve(root, `.${path}`);
    if (
      file !== resolve(root) &&
      !file.startsWith(root.endsWith(sep) ? root : root + sep)
    ) {
      res.writeHead(404);
      return res.end();
    }
    let data;
    let type;
    try {
      data = await readFile(file);
      type = mime[extname(file)] ?? "application/octet-stream";
    } catch {
      if (extname(path)) {
        res.writeHead(404);
        return res.end();
      }
      data = await readFile(resolve(root, "index.html"));
      type = mime[".html"];
    }
    res.writeHead(200, { "Content-Type": type, "Cache-Control": res.getHeader("Cache-Control") || "no-cache" });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.requestTimeout = 30000;
server.headersTimeout = 10000;
server.listen(
  Number(process.env.PORT ?? 3000),
  process.env.HOST ?? "127.0.0.1",
  () =>
    console.log(
      "Relay360 dashboard listening on port",
      process.env.PORT ?? 3000,
    ),
);
