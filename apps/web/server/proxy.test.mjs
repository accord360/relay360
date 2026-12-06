import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { handleApi } from "./proxy.mjs";
async function server(handler) {
  const instance = createServer(handler);
  instance.listen(0, "127.0.0.1");
  await once(instance, "listening");
  return { instance, origin: `http://127.0.0.1:${instance.address().port}` };
}
test("proxy forwards only caller credentials, key and message contract; runtime config contains no secrets", async () => {
  const received = [];
  const upstream = await server(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    received.push({ url: req.url, headers: req.headers, body });
    res.writeHead(202, {
      "Content-Type": "application/json",
      "X-Internal": "do-not-forward",
    });
    res.end(JSON.stringify({ message_id: "msg_fixture", status: "queued" }));
  });
  const bridge = await server((req, res) =>
    handleApi(req, res, { upstream: upstream.origin, mode: "simulate" }),
  );
  try {
    const response = await fetch(`${bridge.origin}/api/v1/messages`, {
      method: "POST",
      headers: {
        Origin: bridge.origin,
        Authorization: "Bearer caller-key",
        "Idempotency-Key": "fixture-key",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ channel: "sms" }),
    });
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("x-internal"), null);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      message_id: "msg_fixture",
      status: "queued",
    });
    assert.equal(received[0].url, "/v1/messages");
    assert.equal(received[0].headers.authorization, "Bearer caller-key");
    assert.equal(received[0].headers["idempotency-key"], "fixture-key");
    const config = await fetch(`${bridge.origin}/api/config`);
    assert.deepEqual(await config.json(), {
      mode: "simulate",
      channels: { email: true, sms: false, whatsapp: false },
    });
  } finally {
    bridge.instance.closeAllConnections();
    upstream.instance.closeAllConnections();
    bridge.instance.close();
    upstream.instance.close();
  }
});
test("proxy rejects off-route paths, other methods, cross-origin posts, missing credentials and missing keys before upstream", async () => {
  let calls = 0;
  const upstream = await server((req, res) => {
    calls++;
    res.end("{}");
  });
  const bridge = await server((req, res) =>
    handleApi(req, res, { upstream: upstream.origin }),
  );
  try {
    for (const [path, method, headers, expected] of [
      ["/api/other", "GET", {}, 404],
      ["/api/v1/messages?override=1", "POST", {}, 404],
      ["/api/v1/messages/msg_a", "DELETE", {}, 404],
      ["/api/v1/messages/%2e%2e", "GET", {}, 404],
      [
        "/api/v1/messages",
        "POST",
        { Origin: "https://other.test", Authorization: "Bearer caller" },
        403,
      ],
      ["/api/v1/messages", "POST", { Authorization: "Bearer caller" }, 403],
      ["/api/v1/messages/msg_a", "GET", {}, 401],
      [
        "/api/v1/messages",
        "POST",
        {
          Origin: bridge.origin,
          Authorization: "Bearer caller",
          "Content-Type": "application/json",
        },
        400,
      ],
    ]) {
      const response = await fetch(bridge.origin + path, {
        method,
        headers,
        redirect: "manual",
      });
      assert.equal(response.status, expected, path);
    }
    assert.equal(calls, 0);
  } finally {
    bridge.instance.closeAllConnections();
    upstream.instance.closeAllConnections();
    bridge.instance.close();
    upstream.instance.close();
  }
});
test("lookup is tenant-authenticated and upstream redirects are never followed", async () => {
  let calls = 0;
  const upstream = await server((req, res) => {
    calls++;
    res.writeHead(302, { Location: "http://example.test/forbidden" });
    res.end();
  });
  const bridge = await server((req, res) =>
    handleApi(req, res, { upstream: upstream.origin }),
  );
  try {
    const response = await fetch(`${bridge.origin}/api/v1/messages/msg_a`, {
      headers: { Authorization: "Bearer caller" },
    });
    assert.equal(response.status, 502);
    assert.equal(calls, 1);
  } finally {
    bridge.instance.closeAllConnections();
    upstream.instance.closeAllConnections();
    bridge.instance.close();
    upstream.instance.close();
  }
});

test("oversized bodies and wrong content types are rejected before upstream", async () => {
  let calls = 0;
  const upstream = await server((req, res) => {
    calls++;
    res.end("{}");
  });
  const bridge = await server((req, res) =>
    handleApi(req, res, { upstream: upstream.origin }),
  );
  try {
    const headers = {
      Origin: bridge.origin,
      Authorization: "Bearer caller",
      "Idempotency-Key": "bounded-body",
      "Content-Type": "application/json",
    };
    const oversized = await fetch(`${bridge.origin}/api/v1/messages`, {
      method: "POST",
      headers,
      body: "x".repeat(2 * 1024 * 1024 + 1),
    });
    assert.equal(oversized.status, 413);
    const wrongType = await fetch(`${bridge.origin}/api/v1/messages`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "text/plain" },
      body: "plain",
    });
    assert.equal(wrongType.status, 415);
    assert.equal(calls, 0);
  } finally {
    bridge.instance.closeAllConnections();
    upstream.instance.closeAllConnections();
    bridge.instance.close();
    upstream.instance.close();
  }
});

test("phone availability requires explicit true and exposes no credentials", async () => {
  const bridge = await server((req, res) =>
    handleApi(req, res, {
      mode: "simulate",
      enableSms: "true",
      enableWhatsapp: "false",
    }),
  );
  try {
    const config = await (await fetch(`${bridge.origin}/api/config`)).json();
    assert.deepEqual(config, {
      mode: "simulate",
      channels: { email: true, sms: true, whatsapp: false },
    });
  } finally {
    bridge.instance.closeAllConnections();
    bridge.instance.close();
  }
});
test("template management requires auth and draft preview remains same-origin, with no send keys", async () => {
  const received = [];
  const upstream = await server(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    received.push({
      path: req.url,
      auth: req.headers.authorization,
      key: req.headers["idempotency-key"],
      body,
    });
    if (req.method === "POST" && req.url === "/v1/email-templates") {
      res.writeHead(204);
      res.end();
    } else {
      res.setHeader("Content-Type", "application/json");
      res.end(
        req.method === "GET"
          ? "[]"
          : '{"subject":"Hi","content":{"type":"text","body":"Hi"}}',
      );
    }
  });
  const bridge = await server((req, res) =>
    handleApi(req, res, { upstream: upstream.origin }),
  );
  try {
    for (const path of [
      "/api/v1/email-templates",
      "/api/v1/email-templates/preview",
    ]) {
      const response = await fetch(bridge.origin + path, {
        method: "POST",
        headers: {
          Origin: bridge.origin,
          Authorization: "Bearer fixture-key",
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      assert.equal(response.status, path.endsWith("preview") ? 200 : 204);
      assert.equal(
        (
          await fetch(bridge.origin + path, {
            method: "POST",
            headers: {
              Authorization: "Bearer fixture-key",
              "Content-Type": "application/json",
            },
            body: "{}",
          })
        ).status,
        403,
      );
    }
    assert.equal(
      (await fetch(bridge.origin + "/api/v1/email-templates")).status,
      401,
    );
    const previewPath = bridge.origin + "/api/v1/email-templates/preview";
    assert.equal(
      (
        await fetch(previewPath, {
          method: "POST",
          headers: {
            Origin: bridge.origin,
            "Content-Type": "application/json",
          },
          body: "{}",
        })
      ).status,
      200,
    );
    assert.equal(received[2].auth, undefined);
    for (const [path, method, headers, body, status] of [
      [
        "/api/v1/email-templates",
        "POST",
        { Origin: bridge.origin, "Content-Type": "application/json" },
        "{}",
        401,
      ],
      [
        "/api/v1/messages",
        "POST",
        {
          Origin: bridge.origin,
          "Content-Type": "application/json",
          "Idempotency-Key": "key",
        },
        "{}",
        401,
      ],
      [
        "/api/v1/email-templates/preview",
        "POST",
        { Origin: "https://other.test", "Content-Type": "application/json" },
        "{}",
        403,
      ],
      [
        "/api/v1/email-templates/preview",
        "POST",
        { Origin: bridge.origin, "Content-Type": "text/plain" },
        "{}",
        415,
      ],
      [
        "/api/v1/email-templates/preview",
        "POST",
        { Origin: bridge.origin, "Content-Type": "application/json" },
        "x".repeat(2 * 1024 * 1024 + 1),
        413,
      ],
      [
        "/api/v1/email-templates/preview?name=private",
        "POST",
        { Origin: bridge.origin, "Content-Type": "application/json" },
        "{}",
        404,
      ],
    ]) {
      assert.equal(
        (await fetch(bridge.origin + path, { method, headers, body })).status,
        status,
        path,
      );
    }
    assert.equal(received.length, 3);
    assert.deepEqual(
      received.map((r) => r.key),
      [undefined, undefined, undefined],
    );
    assert.equal(received[0].auth, "Bearer fixture-key");
    assert.equal(received[1].auth, undefined);
    assert.equal(
      (await fetch(bridge.origin + "/api/v1/email-templates?tenant=other"))
        .status,
      404,
    );
  } finally {
    bridge.instance.closeAllConnections();
    upstream.instance.closeAllConnections();
    bridge.instance.close();
    upstream.instance.close();
  }
});
