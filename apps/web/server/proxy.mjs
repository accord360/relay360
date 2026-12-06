import { dashboardAuth } from "./auth.mjs";
const MAX_BODY = 2 * 1024 * 1024;
const MODES = new Set(["simulate", "live", "local_smtp"]);
const json = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
};
export async function handleApi(req, res, settings = {}) {
  const path = req.url || "";
  const mode = settings.mode ?? process.env.RELAY360_DELIVERY_MODE;
  if (path === "/api/config" && req.method === "GET")
    return json(res, 200, {
      mode: MODES.has(mode) ? mode : "unknown",
      channels: {
        email: true,
        sms: (settings.enableSms ?? process.env.RELAY360_ENABLE_SMS) === "true",
        whatsapp:
          (settings.enableWhatsapp ?? process.env.RELAY360_ENABLE_WHATSAPP) ===
          "true",
      },
    });
  const send = path === "/api/v1/messages" && req.method === "POST";
  const read =
    /^\/api\/v1\/messages\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(path) &&
    req.method === "GET";
  const templateRead =
    path === "/api/v1/email-templates" && req.method === "GET";
  const templateWrite =
    ["/api/v1/email-templates", "/api/v1/email-templates/preview"].includes(
      path,
    ) && req.method === "POST";
  const preview =
    path === "/api/v1/email-templates/preview" && req.method === "POST";
  const write = send || templateWrite;
  if (!send && !read && !templateRead && !templateWrite)
    return json(res, 404, {
      code: "not_found",
      message: "This dashboard only proxies messages and email templates.",
    });
  // Browser requests must be same-origin. No cookies, ambient API credential or CORS grant.
  const origin = req.headers.origin;
  if (
    (origin &&
      origin !== `http://${req.headers.host}` &&
      origin !== `https://${req.headers.host}`) ||
    (write && !origin)
  )
    return json(res, 403, {
      code: "forbidden",
      message: "A same-origin browser request is required.",
    });
  const count = (name) =>
    req.rawHeaders.filter(
      (_, index) =>
        index % 2 === 0 && req.rawHeaders[index].toLowerCase() === name,
    ).length;
  if (count("authorization") > 1 || (send && count("idempotency-key") !== 1))
    return json(res, 400, {
      code: "invalid_request",
      message: "Supply exactly one authorization and send idempotency header.",
    });
  const auth = req.headers.authorization;
  const session =
    !auth && !preview && dashboardAuth.enabled
      ? await dashboardAuth.sessionFor(req)
      : null;
  if (session && !session.workspace)
    return json(res, 403, {
      code: "forbidden",
      message: "Choose a workspace first.",
    });
  if (
    !preview &&
    !session &&
    (typeof auth !== "string" || !/^Bearer [A-Za-z0-9._~-]+$/.test(auth))
  )
    return json(res, 401, {
      code: "unauthenticated",
      message: "Connect with a Relay360 API key.",
    });
  let upstream;
  try {
    upstream = new URL(
      settings.upstream ??
        process.env.RELAY360_API_ORIGIN ??
        "http://127.0.0.1:8080",
    );
    if (
      !["http:", "https:"].includes(upstream.protocol) ||
      upstream.username ||
      upstream.password ||
      upstream.search ||
      upstream.hash ||
      upstream.pathname !== "/"
    )
      throw Error();
  } catch {
    return json(res, 503, {
      code: "unavailable",
      message: "The dashboard API origin is not configured correctly.",
    });
  }
  const headers = preview
    ? {}
    : session
      ? dashboardAuth.identityHeaders(session)
      : { Authorization: auth };
  let body;
  if (write) {
    if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || ""))
      return json(res, 415, {
        code: "invalid_request",
        message: "A JSON message is required.",
      });
    const key = req.headers["idempotency-key"];
    if (send && (typeof key !== "string" || !/^[!-~]{1,128}$/.test(key)))
      return json(res, 400, {
        code: "invalid_request",
        message: "A valid idempotency key is required.",
      });
    if (send) headers["Idempotency-Key"] = key;
    headers["Content-Type"] = "application/json";
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    }
    if (size > MAX_BODY)
      return json(res, 413, {
        code: "invalid_request",
        message: "Message exceeds the 2 MiB request limit.",
      });
    body = Buffer.concat(chunks);
  }
  try {
    const response = await fetch(new URL(path.slice(4), upstream), {
      method: req.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(25000),
    });
    if (response.status >= 300 && response.status < 400)
      return json(res, 502, {
        code: "unavailable",
        message: "Unexpected API redirect. The request was not retried.",
      });
    if (response.status === 204) {
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
      return;
    }
    const text = await response.text();
    // Only the API's JSON contract is returned, never upstream headers or arbitrary HTML.
    const parsed = JSON.parse(text);
    json(res, response.status, parsed);
  } catch {
    json(res, 503, {
      code: "unavailable",
      message: send
        ? "The API response could not be confirmed. Retry only the same request and key."
        : "The API could not be reached. Check the local stack and try again.",
    });
  }
}
