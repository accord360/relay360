import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { Readable } from "node:stream";
import { guardFrontend } from "./routes.mjs";
import {
  createDashboardAuth,
  validateIdToken,
  validateProductionWeb,
} from "./auth.mjs";
import { authoritativeTxt, publicAddress, verifyDomain } from "./dns.mjs";
const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
});
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "one",
  alg: "ES256",
};
const config = {
  issuer: "http://localhost:3999/directories/relay",
  origin: "http://localhost:3998",
  clientId: "relay-client",
  clientSecret: "server-only-secret",
  gateway: "g".repeat(64),
  upstream: "http://localhost:3997",
  local: true,
};
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: config.issuer,
  aud: config.clientId,
  sub: "customer-one",
  email: "one@example.test",
  email_verified: true,
  iat: now,
  exp: now + 600,
  nonce: "nonce",
};
function token(claims, header = { alg: "ES256", kid: "one" }) {
  const parts = [header, claims].map((v) =>
    Buffer.from(JSON.stringify(v)).toString("base64url"),
  );
  return (
    parts.join(".") +
    "." +
    sign("sha256", Buffer.from(parts.join(".")), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url")
  );
}
test("ID tokens require signature, issuer, audience, nonce, expiry and verified email", () => {
  assert.equal(
    validateIdToken(token(claims), { keys: [jwk] }, config, "nonce").sub,
    claims.sub,
  );
  for (const patch of [
    { iss: "https://other.test" },
    { aud: "other" },
    { nonce: "other" },
    { exp: now - 1 },
    { email_verified: false },
    { iat: now + 100 },
    { sub: "" },
    { aud: [config.clientId, "other"] },
    { nbf: now + 100 },
  ])
    assert.throws(() =>
      validateIdToken(
        token({ ...claims, ...patch }),
        { keys: [jwk] },
        config,
        "nonce",
      ),
    );
  assert.throws(() =>
    validateIdToken(
      token(claims, { alg: "none", kid: "one" }),
      { keys: [jwk] },
      config,
      "nonce",
    ),
  );
  const { publicKey: other } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  assert.throws(() =>
    validateIdToken(
      token(claims),
      { keys: [{ ...other.export({ format: "jwk" }), kid: "one" }] },
      config,
      "nonce",
    ),
  );
});
function request(
  path,
  { method = "GET", cookie, origin, payload, host = "localhost:3998" } = {},
) {
  const req = Readable.from(
    payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))],
  );
  req.url = path;
  req.method = method;
  req.headers = {
    host,
    ...(cookie ? { cookie } : {}),
    ...(origin ? { origin } : {}),
  };
  return req;
}
async function call(auth, path, opts) {
  let status,
    headers = {},
    text = "";
  const res = {
    setHeader: (k, v) => (headers[k.toLowerCase()] = v),
    writeHead: (s, h) => {
      status = s;
      for (const [k, v] of Object.entries(h || {}))
        headers[k.toLowerCase()] = v;
    },
    end: (v) => {
      text = v || "";
    },
  };
  await auth.handle(request(path, opts), res);
  return { status, headers, body: text ? JSON.parse(text) : null };
}
function fixture(overrides = {}) {
  const cfg = { ...config, ...overrides };
  const identity = { ...claims, iss: cfg.issuer, aud: cfg.clientId };
  let state,
    nonce,
    pkce,
    active = true,
    unavailable = false,
    identityChecks = 0,
    revocations = 0,
    issued = 0;
  const fetcher = async (url, options = {}) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/oauth/introspect") || path.endsWith("/oidc/userinfo")) {
      identityChecks++;
      if (unavailable) throw Error("Identity unavailable");
    }
    const response = (v) => new Response(JSON.stringify(v), { status: 200 });
    if (path.endsWith("/oauth/revoke")) {
      revocations++;
      assert.equal(options.body.get("token"), "access-only-on-server");
      assert.equal(
        options.headers.Authorization,
        "Basic " +
          Buffer.from(cfg.clientId + ":" + cfg.clientSecret).toString("base64"),
      );
      return new Response(null, { status: 503 });
    }
    if (path.endsWith("/.well-known/openid-configuration"))
      return response({
        issuer: cfg.issuer,
        authorization_endpoint: cfg.issuer + "/oauth/authorize",
        token_endpoint: cfg.issuer + "/oauth/token",
        jwks_uri: cfg.issuer + "/jwks",
        introspection_endpoint: cfg.issuer + "/oauth/introspect",
        userinfo_endpoint: cfg.issuer + "/oidc/userinfo",
      });
    if (path.endsWith("/oauth/token")) {
      issued++;
      assert.equal(
        options.body.get("redirect_uri"),
        cfg.origin + "/auth/callback",
      );
      assert.ok(options.body.get("code_verifier"));
      return response({
        token_type: "Bearer",
        access_token: "access-only-on-server",
        expires_in: 600,
        id_token: token({ ...identity, nonce }),
      });
    }
    if (path.endsWith("/jwks")) return response({ keys: [jwk] });
    if (path.endsWith("/oauth/introspect"))
      return response({
        active,
        iss: cfg.issuer,
        sub: identity.sub,
        client_id: cfg.clientId,
        scope: "openid profile email",
      });
    if (path.endsWith("/oidc/userinfo"))
      return response({
        sub: identity.sub,
        email: identity.email,
        email_verified: true,
      });
    if (path === "/dashboard/workspaces/ws_" + "a".repeat(64))
      return response({ role: "editor" });
    if (path === "/dashboard/me") {
      assert.equal(options.headers["x-relay-subject"], identity.sub);
      return response({
        user_id: "user-one",
        email: identity.email,
        personal_workspace: "ws_" + "b".repeat(64),
        workspaces: [
          { id: "ws_" + "a".repeat(64), role: "editor" },
          { id: "ws_" + "b".repeat(64), role: "owner" },
        ],
      });
    }
    throw Error("unexpected request " + url);
  };
  const auth = createDashboardAuth(cfg, { fetch: fetcher });
  return {
    auth,
    setActive: (v) => (active = v),
    setUnavailable: (v) => (unavailable = v),
    get identityChecks() {
      return identityChecks;
    },
    get revocations() {
      return revocations;
    },
    get issued() {
      return issued;
    },
    start: async () => {
      const login = await call(auth, "/auth/login", {
        host: new URL(cfg.origin).host,
      });
      const redirect = new URL(login.headers.location);
      state = redirect.searchParams.get("state");
      nonce = redirect.searchParams.get("nonce");
      pkce = redirect.searchParams.get("code_challenge");
      assert.equal(redirect.searchParams.get("code_challenge_method"), "S256");
      assert.ok(pkce);
      return { state, cookie: login.headers["set-cookie"].split(";")[0] };
    },
  };
}
test("code transaction requires browser binding, is one-use and issues an opaque server session", async () => {
  const f = fixture();
  let login = await f.start();
  let response = await call(
    f.auth,
    "/auth/callback?state=" + login.state + "&code=fixture",
    { cookie: "relay360-login=wrong" },
  );
  assert.equal(response.status, 400);
  assert.equal(f.issued, 0);
  response = await call(
    f.auth,
    "/auth/callback?state=" + login.state + "&code=fixture",
    { cookie: login.cookie },
  );
  assert.equal(response.status, 400);
  login = await f.start();
  response = await call(
    f.auth,
    "/auth/callback?state=" + login.state + "&code=fixture",
    { cookie: login.cookie },
  );
  assert.equal(response.status, 302);
  const cookie = response.headers["set-cookie"];
  assert.match(cookie, /HttpOnly; SameSite=Lax/);
  assert.ok(!cookie.includes("access-only-on-server"));
  const browserCookie = cookie.split(";")[0];
  response = await call(f.auth, "/auth/session", { cookie: browserCookie });
  assert.equal(response.body.authenticated, true);
  assert.ok(!JSON.stringify(response.body).includes("accessToken"));
  assert.equal(
    (
      await call(f.auth, "/auth/logout", {
        method: "POST",
        cookie: browserCookie,
        origin: "http://evil.test",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call(f.auth, "/auth/workspace", {
        method: "POST",
        cookie: browserCookie,
        payload: { workspace: "ws_" + "a".repeat(64) },
      })
    ).status,
    403,
  );
  assert.equal(response.body.workspace, "ws_" + "b".repeat(64));
  const team = "ws_" + "a".repeat(64);
  const switched = await call(f.auth, "/auth/workspace", {
    method: "POST",
    cookie: browserCookie,
    origin: config.origin,
    payload: { workspace: team },
  });
  assert.equal(switched.status, 200);
  response = await call(f.auth, "/auth/session", { cookie: browserCookie });
  assert.equal(response.body.workspace, team);
  f.setActive(false);
  response = await call(f.auth, "/auth/session", { cookie: browserCookie });
  assert.equal(response.body.authenticated, false);
});
test("disabled sign-in exposes no customer session and production refuses HTTP", async () => {
  const auth = createDashboardAuth({ issuer: null });
  assert.deepEqual((await call(auth, "/auth/session")).body, {
    enabled: false,
    authenticated: false,
  });
  assert.throws(() => createDashboardAuth({ ...config, local: false }));
});
test("local logout survives identity outage, revoked tokens and repeated requests", async () => {
  for (const failure of ["outage", "revoked"]) {
    const f = fixture();
    const login = await f.start();
    const callback = await call(
      f.auth,
      "/auth/callback?state=" + login.state + "&code=fixture",
      { cookie: login.cookie },
    );
    const cookie = callback.headers["set-cookie"].split(";")[0];
    for (const origin of [undefined, "http://evil.test"]) {
      assert.equal(
        (await call(f.auth, "/auth/logout", { method: "POST", cookie, origin }))
          .status,
        403,
      );
    }
    assert.equal(
      (await call(f.auth, "/auth/session", { cookie })).body.authenticated,
      true,
    );
    const checksBeforeLogout = f.identityChecks;
    if (failure === "outage") f.setUnavailable(true);
    else f.setActive(false);
    for (const value of [cookie, cookie, undefined]) {
      const result = await call(f.auth, "/auth/logout", {
        method: "POST",
        cookie: value,
        origin: config.origin,
      });
      assert.equal(result.status, 200, failure);
      assert.deepEqual(result.body, { ok: true });
      assert.match(result.headers["set-cookie"], /Max-Age=0/);
    }
    assert.equal(
      f.identityChecks,
      checksBeforeLogout,
      "logout must not depend on identity checks",
    );
    assert.equal(
      f.revocations,
      1,
      "revocation remains best effort for the removed session",
    );
    f.setUnavailable(false);
    f.setActive(true);
    assert.equal(
      (await call(f.auth, "/auth/session", { cookie })).body.authenticated,
      false,
      "the old cookie must stay invalid when identity recovers",
    );
  }
});
test("expired sessions can still clear their browser cookie", async (t) => {
  const f = fixture();
  const login = await f.start();
  const callback = await call(
    f.auth,
    "/auth/callback?state=" + login.state + "&code=fixture",
    {
      cookie: login.cookie,
    },
  );
  const cookie = callback.headers["set-cookie"].split(";")[0];
  const expiredTime = Date.now() + 3600001;
  t.mock.method(Date, "now", () => expiredTime);
  const result = await call(f.auth, "/auth/logout", {
    method: "POST",
    cookie,
    origin: config.origin,
  });
  assert.equal(result.status, 200);
  assert.match(result.headers["set-cookie"], /Max-Age=0/);
  assert.equal(f.identityChecks, 0);
  assert.equal(f.revocations, 0);
});
test("DNS parser accepts only authoritative exact-owner TXT responses", () => {
  const name = "_relay360.example.test",
    id = 1234;
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id);
  header.writeUInt16BE(0x8400, 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(1, 6);
  const question = Buffer.concat([
    ...name
      .split(".")
      .map((s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)])),
    Buffer.from([0, 0, 16, 0, 1]),
  ]);
  const txt = "relay360-verification=proof";
  const answer = Buffer.alloc(12);
  answer.writeUInt16BE(0xc00c);
  answer.writeUInt16BE(16, 2);
  answer.writeUInt16BE(1, 4);
  answer.writeUInt16BE(txt.length + 1, 10);
  const packet = Buffer.concat([
    header,
    question,
    answer,
    Buffer.from([txt.length]),
    Buffer.from(txt),
  ]);
  assert.deepEqual(authoritativeTxt(packet, id, name), [txt]);
  packet.writeUInt16BE(0x8000, 2);
  assert.deepEqual(authoritativeTxt(packet, id, name), []);
  assert.deepEqual(authoritativeTxt(packet, id + 1, name), []);
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "192.168.1.1",
    "172.16.1.1",
    "224.0.0.1",
  ])
    assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress("8.8.8.8"), true);
});

test("domain verification discovers authority, rejects private servers and requires exact proof", async () => {
  const queried = [];
  const resolver = {
    resolveNs: async (zone) => {
      if (zone === "sub.example.test") throw Error("no zone");
      return ["ns.example.test"];
    },
    resolve4: async () => ["127.0.0.1", "8.8.8.8"],
  };
  const query = async (address, name) => {
    queried.push([address, name]);
    return ["exact-proof"];
  };
  assert.equal(
    await verifyDomain("sub.example.test", "exact-proof", { resolver, query }),
    true,
  );
  assert.deepEqual(queried, [["8.8.8.8", "_relay360.sub.example.test"]]);
  assert.equal(
    await verifyDomain("sub.example.test", "wrong-proof", { resolver, query }),
    false,
  );
  assert.equal(
    await verifyDomain("bad domain", "exact-proof", { resolver, query }),
    false,
  );
  assert.equal(
    await verifyDomain("example.test", "exact-proof", {
      resolver: {
        resolveNs: async () => {
          throw Error("unavailable");
        },
      },
      query,
    }),
    false,
  );
});

test("distinct production dashboard client keeps HTTPS callback, host-only cookies and local logout", async () => {
  const origin = "https://relay.fixture.example.test";
  const issuer =
    "https://identity.fixture.example.test/directories/shared-fixture";
  const host = new URL(origin).host;
  const f = fixture({
    origin,
    issuer,
    clientId: "relay-distinct-fixture",
    local: false,
  });
  const login = await f.start();
  assert.match(login.cookie, /^__Host-relay360-login=/);
  const response = await call(
    f.auth,
    "/auth/callback?state=" + login.state + "&code=fixture",
    { host, cookie: login.cookie },
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.location, "/dashboard");
  const cookie = response.headers["set-cookie"];
  assert.match(cookie, /^__Host-relay360-session=/);
  assert.match(cookie, /; Secure/);
  assert.match(cookie, /; Path=\//);
  assert.ok(!cookie.includes("Domain="));
  assert.ok(!cookie.includes("access-only-on-server"));
  const browserCookie = cookie.split(";")[0];
  async function navigate(path, sessionCookie) {
    const headers = {};
    const handled = await guardFrontend(
      request(path, { host, cookie: sessionCookie }),
      {
        setHeader(name, value) {
          headers[name] = value;
        },
        writeHead(status, values) {
          assert.equal(status, 302);
          Object.assign(headers, values);
        },
        end() {},
      },
      f.auth,
    );
    return { handled, headers };
  }
  assert.equal((await navigate("/")).handled, false);
  for (const path of [
    "/dashboard",
    "/dashboard/lookup",
    "/dashboard/settings/members",
  ]) {
    assert.equal((await navigate(path)).headers.Location, "/");
    const signedIn = await navigate(path, browserCookie);
    assert.equal(signedIn.handled, false);
    assert.equal(signedIn.headers["Cache-Control"], "no-store");
  }
  assert.equal(
    (await call(f.auth, "/auth/session", { host, cookie: browserCookie })).body
      .authenticated,
    true,
  );
  const loggedOut = await call(f.auth, "/auth/logout", {
    host,
    cookie: browserCookie,
    origin,
    method: "POST",
  });
  assert.equal(loggedOut.status, 200);
  assert.match(loggedOut.headers["set-cookie"], /Max-Age=0; Secure/);
  assert.equal(
    (await call(f.auth, "/auth/session", { host, cookie: browserCookie })).body
      .authenticated,
    false,
  );
  assert.throws(() =>
    validateIdToken(
      token({ ...claims, iss: issuer, aud: "platform-fixture" }),
      { keys: [jwk] },
      { issuer, clientId: "relay-distinct-fixture" },
      "nonce",
    ),
  );
  assert.equal(
    (await navigate("/dashboard", browserCookie)).headers.Location,
    "/",
  );
});

test("explicit production startup requires complete identity and rejects local settings", () => {
  const settings = {
    ...config,
    origin: "https://relay.example.test",
    issuer: "https://identity.example.test/directories/relay",
    upstream: "http://dashboard-api:8080",
    local: false,
  };
  const env = {
    RELAY360_AUTH_ENVIRONMENT: "production",
    RELAY360_API_ORIGIN: settings.upstream,
    RELAY360_DELIVERY_MODE: "live",
  };
  const validate = (patch = {}, overrides = {}) =>
    validateProductionWeb(createDashboardAuth({ ...settings, ...patch }), {
      ...env,
      ...overrides,
    });
  validate();
  for (const key of ["origin", "issuer", "gateway", "clientId", "clientSecret"])
    assert.throws(() => validate({ [key]: "" }));
  for (const mode of ["simulate", "local_smtp", undefined])
    assert.throws(() => validate({}, { RELAY360_DELIVERY_MODE: mode }));
  assert.throws(() => validate({}, { RELAY360_API_ORIGIN: "" }));
  assert.throws(() => validate({}, { RELAY360_WEB_DIST: "/preview" }));
  assert.throws(() => validate({ internalOrigin: "http://localhost:4000" }));
  assert.throws(() => validate({ clientSecret: settings.gateway }));
});
