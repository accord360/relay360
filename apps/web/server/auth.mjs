import { randomBytes, createHash, createPublicKey, verify } from "node:crypto";
import { verifyDomain } from "./dns.mjs";
const random = () => randomBytes(32).toString("base64url");
const digest = (s) => createHash("sha256").update(s).digest("base64url");
const json = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
};
const cookie = (req, name) => {
  const values = (req.headers.cookie || "")
    .split(";")
    .map((x) => x.trim())
    .filter((x) => x.startsWith(name + "="));
  return values.length === 1 ? values[0].slice(name.length + 1) : "";
};
function validUrl(value, local) {
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        local &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw Error("Use HTTPS or explicit local loopback configuration");
  return url;
}
export function validateIdToken(
  token,
  jwks,
  config,
  nonce,
  now = Date.now() / 1000,
) {
  if (typeof token !== "string" || token.length > 32768)
    throw Error("Invalid ID token");
  const parts = token.split(".");
  if (parts.length !== 3) throw Error("Invalid ID token");
  const header = JSON.parse(Buffer.from(parts[0], "base64url"));
  const claims = JSON.parse(Buffer.from(parts[1], "base64url"));
  if (
    !["ES256", "RS256"].includes(header.alg) ||
    typeof header.kid !== "string" ||
    header.crit
  )
    throw Error("Invalid signature algorithm");
  const candidates = jwks.keys.filter(
    (k) =>
      k.kid === header.kid &&
      (!k.use || k.use === "sig") &&
      (!k.alg || k.alg === header.alg) &&
      (header.alg === "ES256"
        ? k.kty === "EC" && k.crv === "P-256"
        : k.kty === "RSA"),
  );
  if (candidates.length !== 1) throw Error("Unknown signing key");
  const key = createPublicKey({ key: candidates[0], format: "jwk" });
  if (
    !verify(
      "sha256",
      Buffer.from(parts[0] + "." + parts[1]),
      { key, ...(header.alg === "ES256" ? { dsaEncoding: "ieee-p1363" } : {}) },
      Buffer.from(parts[2], "base64url"),
    )
  )
    throw Error("Invalid signature");
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (
    claims.iss !== config.issuer ||
    !audiences.includes(config.clientId) ||
    (audiences.length > 1 && claims.azp !== config.clientId) ||
    (claims.azp && claims.azp !== config.clientId) ||
    !Number.isFinite(claims.exp) ||
    claims.exp <= now ||
    !Number.isFinite(claims.iat) ||
    claims.iat > now + 30 ||
    (claims.nbf !== undefined &&
      (!Number.isFinite(claims.nbf) || claims.nbf > now + 30)) ||
    claims.nonce !== nonce ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    claims.sub.length > 512 ||
    claims.email_verified !== true ||
    typeof claims.email !== "string" ||
    !claims.email.includes("@") ||
    claims.email.length > 254 ||
    /[\r\n]/.test(claims.email)
  )
    throw Error("Invalid identity claims");
  return claims;
}
async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw Error("Request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
export function createDashboardAuth(input = {}, dependencies = {}) {
  const config = {
    issuer: process.env.RELAY360_OIDC_ISSUER,
    clientId: process.env.RELAY360_OIDC_CLIENT_ID,
    clientSecret: process.env.RELAY360_OIDC_CLIENT_SECRET,
    gateway: process.env.RELAY360_DASHBOARD_GATEWAY_SECRET,
    origin: process.env.RELAY360_PUBLIC_ORIGIN,
    upstream: process.env.RELAY360_API_ORIGIN || "http://127.0.0.1:8080",
    local: process.env.RELAY360_AUTH_ENVIRONMENT === "local",
    internalOrigin: process.env.RELAY360_OIDC_INTERNAL_ORIGIN,
    ...input,
  };
  const enabled = Boolean(
    config.issuer &&
    config.clientId &&
    config.clientSecret &&
    config.gateway &&
    config.origin,
  );
  const fetcher = dependencies.fetch ?? fetch;
  const dnsVerify = dependencies.verifyDomain ?? verifyDomain;
  const sessions = new Map(),
    transactions = new Map();
  let discovery;
  if (enabled) {
    validUrl(config.issuer, config.local);
    const origin = validUrl(config.origin, config.local);
    if (
      origin.origin !== config.origin ||
      config.gateway.length < 64 ||
      config.issuer.endsWith("/")
    )
      throw Error("Invalid dashboard auth configuration");
    const api = new URL(config.upstream);
    if (
      !["https:", "http:"].includes(api.protocol) ||
      api.pathname !== "/" ||
      api.username ||
      api.password ||
      api.search ||
      api.hash
    )
      throw Error("Invalid API origin");
    if (config.internalOrigin) {
      const internal = new URL(config.internalOrigin);
      if (
        internal.origin !== config.internalOrigin ||
        !["http:", "https:"].includes(internal.protocol)
      )
        throw Error("Invalid identity internal origin");
    }
  }
  const secure = enabled && config.origin.startsWith("https:");
  const sessionName = secure ? "__Host-relay360-session" : "relay360-session";
  const bindingName = secure ? "__Host-relay360-login" : "relay360-login";
  const setCookie = (res, name, value, age) =>
    res.setHeader(
      "Set-Cookie",
      `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`,
    );
  function cleanup() {
    const now = Date.now();
    for (const [k, v] of sessions)
      if (v.expires <= now || v.lastSeen + 1800000 <= now) sessions.delete(k);
    for (const [k, v] of transactions)
      if (v.expires <= now) transactions.delete(k);
  }
  async function upstreamJson(url, options = {}) {
    const response = await fetcher(url, {
      ...options,
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error("Upstream rejected request");
    const text = await response.text();
    if (text.length > 1024 * 1024) throw Error("Upstream response too large");
    return JSON.parse(text);
  }
  function endpoint(url) {
    const parsed = new URL(url);
    if (
      parsed.origin !== new URL(config.issuer).origin ||
      parsed.username ||
      parsed.password ||
      parsed.hash
    )
      throw Error("Untrusted identity endpoint");
    if (config.internalOrigin)
      return config.internalOrigin + parsed.pathname + parsed.search;
    return parsed.href;
  }
  async function metadata() {
    if (!discovery) {
      const d = await upstreamJson(
        endpoint(config.issuer + "/.well-known/openid-configuration"),
      );
      if (d.issuer !== config.issuer) throw Error("Issuer mismatch");
      for (const name of [
        "authorization_endpoint",
        "token_endpoint",
        "jwks_uri",
        "introspection_endpoint",
        "userinfo_endpoint",
      ])
        endpoint(d[name]);
      discovery = d;
    }
    return discovery;
  }
  function identityHeaders(session) {
    return {
      Authorization: `Bearer ${config.gateway}`,
      "x-relay-issuer": config.issuer,
      "x-relay-subject": session.subject,
      "x-relay-email": session.email,
      ...(session.workspace ? { "x-relay-workspace": session.workspace } : {}),
    };
  }
  async function backend(session, path, method = "GET", payload, extra = {}) {
    return await fetcher(new URL(path, config.upstream), {
      method,
      headers: {
        ...identityHeaders(session),
        ...extra,
        ...(payload !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(25000),
    });
  }
  async function sessionFor(req) {
    cleanup();
    const session = sessions.get(digest(cookie(req, sessionName)));
    if (!session) return null;
    try {
      const d = await metadata();
      const active = await upstreamJson(endpoint(d.introspection_endpoint), {
        method: "POST",
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(config.clientId + ":" + config.clientSecret).toString(
              "base64",
            ),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          token: session.accessToken,
          token_type_hint: "access_token",
        }),
      });
      if (
        active.active !== true ||
        active.iss !== config.issuer ||
        active.sub !== session.subject ||
        active.client_id !== config.clientId ||
        !active.scope?.split(" ").includes("openid")
      )
        throw Error();
      const current = await upstreamJson(endpoint(d.userinfo_endpoint), {
        headers: { Authorization: "Bearer " + session.accessToken },
      });
      if (
        current.sub !== session.subject ||
        current.email_verified !== true ||
        typeof current.email !== "string" ||
        !current.email.includes("@") ||
        /[\r\n]/.test(current.email)
      )
        throw Error();
      session.email = current.email;
      session.lastSeen = Date.now();
      return session;
    } catch {
      sessions.delete(digest(cookie(req, sessionName)));
      return null;
    }
  }
  async function handle(req, res) {
    if (
      !req.url?.startsWith("/auth/") &&
      !req.url?.startsWith("/api/dashboard/")
    )
      return false;
    cleanup();
    const url = new URL(req.url, config.origin || "http://localhost");
    if (url.pathname === "/auth/session" && req.method === "GET") {
      if (!enabled) {
        json(res, 200, { enabled: false, authenticated: false });
        return true;
      }
      const session = await sessionFor(req);
      if (!session) {
        json(res, 200, { enabled: true, authenticated: false });
        return true;
      }
      try {
        const response = await backend(session, "/dashboard/me");
        if (!response.ok) throw Error();
        const current = await response.json();
        if (!session.workspace && current.personal_workspace)
          session.workspace = current.personal_workspace;
        if (
          session.workspace &&
          !current.workspaces?.some(
            (workspace) => workspace.id === session.workspace,
          )
        )
          session.workspace = null;
        json(res, 200, {
          ...current,
          enabled: true,
          authenticated: true,
          workspace: session.workspace,
        });
      } catch {
        json(res, 503, { message: "Workspace service is unavailable." });
      }
      return true;
    }
    if (!enabled) {
      json(res, 503, { message: "Customer sign-in is not configured." });
      return true;
    }
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.headers.origin !== config.origin
    ) {
      json(res, 403, { message: "A same-origin request is required." });
      return true;
    }
    try {
      if (url.pathname === "/auth/login" && req.method === "GET") {
        if (req.headers.host !== new URL(config.origin).host) {
          res.writeHead(302, {
            Location: config.origin + "/auth/login",
            "Cache-Control": "no-store",
          });
          res.end();
          return true;
        }
        if (transactions.size >= 500) throw Error("Login capacity reached");
        const state = random(),
          binding = random(),
          nonce = random(),
          verifier = random();
        const d = await metadata();
        transactions.set(digest(state), {
          binding: digest(binding),
          nonce,
          verifier,
          expires: Date.now() + 300000,
        });
        setCookie(res, bindingName, binding, 300);
        const authorization = new URL(d.authorization_endpoint);
        authorization.search = new URLSearchParams({
          client_id: config.clientId,
          response_type: "code",
          redirect_uri: config.origin + "/auth/callback",
          scope: "openid profile email",
          state,
          nonce,
          code_challenge: digest(verifier),
          code_challenge_method: "S256",
        }).toString();
        res.writeHead(302, {
          Location: authorization.href,
          "Cache-Control": "no-store",
        });
        res.end();
        return true;
      }
      if (url.pathname === "/auth/callback" && req.method === "GET") {
        const state = url.searchParams.get("state");
        const tx = transactions.get(digest(state || ""));
        transactions.delete(digest(state || ""));
        if (
          url.searchParams.getAll("state").length !== 1 ||
          url.searchParams.getAll("code").length !== 1 ||
          !tx ||
          tx.expires <= Date.now() ||
          tx.binding !== digest(cookie(req, bindingName)) ||
          url.searchParams.has("error")
        )
          throw Error("Login transaction is invalid or expired");
        const d = await metadata();
        const tokens = await upstreamJson(endpoint(d.token_endpoint), {
          method: "POST",
          headers: {
            Authorization:
              "Basic " +
              Buffer.from(config.clientId + ":" + config.clientSecret).toString(
                "base64",
              ),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: url.searchParams.get("code"),
            redirect_uri: config.origin + "/auth/callback",
            code_verifier: tx.verifier,
          }),
        });
        if (
          tokens.token_type?.toLowerCase() !== "bearer" ||
          typeof tokens.access_token !== "string" ||
          !Number.isFinite(tokens.expires_in) ||
          tokens.expires_in <= 0
        )
          throw Error("Invalid token response");
        const jwks = await upstreamJson(endpoint(d.jwks_uri));
        const claims = validateIdToken(tokens.id_token, jwks, config, tx.nonce);
        if (sessions.size >= 10000) throw Error("Session capacity reached");
        const handle = random();
        sessions.set(digest(handle), {
          subject: claims.sub,
          email: claims.email,
          accessToken: tokens.access_token,
          expires: Math.min(
            Date.now() + Math.min(tokens.expires_in, 3600) * 1000,
            claims.exp * 1000,
          ),
          lastSeen: Date.now(),
          workspace: null,
        });
        setCookie(res, sessionName, handle, Math.min(tokens.expires_in, 3600));
        res.writeHead(302, {
          Location: "/dashboard",
          "Cache-Control": "no-store",
        });
        res.end();
        return true;
      }
      if (url.pathname === "/auth/logout" && req.method === "POST") {
        const key = digest(cookie(req, sessionName));
        const session = sessions.get(key);
        sessions.delete(key);
        setCookie(res, sessionName, "", 0);
        if (session)
          try {
            const revoke = config.issuer + "/oauth/revoke";
            await upstreamJson(endpoint(revoke), {
              method: "POST",
              headers: {
                Authorization:
                  "Basic " +
                  Buffer.from(
                    config.clientId + ":" + config.clientSecret,
                  ).toString("base64"),
                "Content-Type": "application/x-www-form-urlencoded",
              },
              body: new URLSearchParams({
                token: session.accessToken,
                token_type_hint: "access_token",
              }),
            });
          } catch {}
        json(res, 200, { ok: true });
        return true;
      }
      const session = await sessionFor(req);
      if (!session) {
        json(res, 401, { message: "Sign in to your Relay360 account." });
        return true;
      }
      if (url.pathname === "/auth/workspace" && req.method === "POST") {
        const payload = await body(req);
        if (
          typeof payload.workspace !== "string" ||
          !/^ws_[a-f0-9]{64}$/.test(payload.workspace)
        ) {
          json(res, 400, { message: "Choose a workspace." });
          return true;
        }
        const response = await backend(
          session,
          "/dashboard/workspaces/" + payload.workspace,
        );
        if (!response.ok) {
          json(res, 403, { message: "Workspace access is not permitted." });
          return true;
        }
        session.workspace = payload.workspace;
        json(res, 200, { workspace: session.workspace });
        return true;
      }
      const path = url.pathname.replace("/api/dashboard", "/dashboard");
      if (
        !/^\/dashboard\/(?:me|workspaces(?:\/ws_[a-f0-9]{64})?|invitations\/accept)$/.test(
          path,
        ) ||
        url.search ||
        !["GET", "POST"].includes(req.method)
      ) {
        json(res, 404, { message: "Not found." });
        return true;
      }
      const payload = req.method === "POST" ? await body(req) : undefined;
      let extra = {};
      if (payload?.action === "verify_domain") {
        const response = await backend(session, path);
        if (!response.ok) {
          json(res, 403, { message: "Workspace access is not permitted." });
          return true;
        }
        const detail = await response.json();
        const domain = detail.domains?.find((d) => d.domain === payload.domain);
        if (domain) {
          let timer;
          let verified;
          try {
            verified = await Promise.race([
              dnsVerify(domain.domain, domain.record_value),
              new Promise((resolve) => {
                timer = setTimeout(() => resolve(false), 15000);
              }),
            ]);
          } finally {
            clearTimeout(timer);
          }
          if (verified) extra = { "x-relay-dns-proof": domain.record_value };
        }
      }
      const response = await backend(session, path, req.method, payload, extra);
      const result = await response.json();
      json(res, response.status, result);
      return true;
    } catch {
      json(res, 400, {
        message:
          "Sign-in or workspace request could not be completed. Try again.",
      });
      return true;
    }
  }
  return { handle, sessionFor, identityHeaders, enabled, config };
}
// Explicit production deployments must never fall back to local defaults.
export function validateProductionWeb(auth, env) {
  if (env.RELAY360_AUTH_ENVIRONMENT !== "production") return;
  const { config } = auth;
  if (
    !auth.enabled ||
    config.local ||
    !env.RELAY360_API_ORIGIN ||
    !config.clientId.trim() ||
    !config.clientSecret.trim() ||
    config.gateway.trim().length < 64 ||
    config.gateway === config.clientSecret ||
    config.internalOrigin ||
    env.RELAY360_WEB_DIST ||
    env.RELAY360_DELIVERY_MODE !== "live"
  ) {
    throw Error(
      "Production requires complete dashboard identity, a private API origin, bundled web assets and live delivery mode",
    );
  }
}
export const dashboardAuth = createDashboardAuth();
