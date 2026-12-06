const protectedPaths = new Set([
  "/dashboard",
  "/dashboard/lookup",
  "/dashboard/templates",
  "/dashboard/guide",
  "/dashboard/settings",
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
  if (
    path === "/" ||
    path === "/healthz" ||
    path === "/favicon.svg" ||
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
