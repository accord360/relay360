const protectedPaths = new Set([
  "/dashboard",
  "/dashboard/lookup",
  "/dashboard/templates",
  "/dashboard/guide",
  "/dashboard/settings",
  "/dashboard/settings/members",
  "/dashboard/settings/branding",
  "/dashboard/settings/domains",
  "/dashboard/settings/keys",
]);
const legacy = new Map([
  ["/templates", "/dashboard/templates"],
  ["/lookup", "/dashboard/lookup"],
  ["/guide", "/dashboard/guide"],
  ["/settings", "/dashboard/settings"],
]);
export async function guardFrontend(req, res, auth) {
  const url = new URL(req.url || "/", "http://localhost");
  const path = url.pathname.replace(/\/$/, "") || "/";
  // The sandbox inherits the dashboard CSP. Serve only the validated brand
  // color as CSS, without receiving the email body or any session data.
  if (path.startsWith("/assets/email-brand/")) {
    const color = /^\/assets\/email-brand\/([0-9a-f]{6})\.css$/i.exec(
      path,
    )?.[1];
    if (!color || !["GET", "HEAD"].includes(req.method)) {
      res.writeHead(404);
      res.end();
      return true;
    }
    res.writeHead(200, {
      "Content-Type": "text/css; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400",
    });
    res.end(
      req.method === "HEAD"
        ? undefined
        : `body > .relay-email-brand { border-top: 4px solid #${color}; padding: 24px; }`,
    );
    return true;
  }
  if (
    path === "/" ||
    path === "/healthz" ||
    path === "/favicon.svg" ||
    path === "/favicon-dark.svg" ||
    path.startsWith("/assets/") ||
    path.startsWith("/api/") ||
    path.startsWith("/auth/")
  )
    return false;
  const session = auth.enabled ? await auth.sessionFor(req) : null;
  let destination;
  if (!session) destination = "/";
  else if (legacy.has(path)) destination = legacy.get(path) + url.search;
  else if (!protectedPaths.has(path)) destination = "/dashboard";
  if (destination) {
    res.writeHead(302, { Location: destination, "Cache-Control": "no-store" });
    res.end();
    return true;
  }
  res.setHeader("Cache-Control", "no-store");
  return false;
}
