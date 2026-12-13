import test from "node:test";
import assert from "node:assert/strict";
import { guardFrontend } from "./routes.mjs";
async function result(path, signedIn) {
  let status,
    headers = {};
  const res = {
    writeHead: (s, h) => {
      status = s;
      headers = h;
    },
    setHeader: (k, v) => (headers[k] = v),
    end: () => {},
  };
  const handled = await guardFrontend({ url: path }, res, {
    enabled: true,
    sessionFor: async () => (signedIn ? {} : null),
  });
  return { handled, status, headers };
}
test("private frontend route matrix and legacy compatibility fail closed", async () => {
  for (const path of [
    "/dashboard",
    "/dashboard/templates",
    "/dashboard/settings",
    "/dashboard/settings/members",
    "/dashboard/settings/branding",
    "/dashboard/settings/domains",
    "/dashboard/settings/keys",

    "/templates",
    "/unknown",
    "/dashboard/unknown",
  ])
    assert.equal((await result(path, false)).headers.Location, "/");
  for (const path of [
    "/dashboard",
    "/dashboard/templates",
    "/dashboard/settings",
    "/dashboard/settings/members",
    "/dashboard/settings/branding",
    "/dashboard/settings/domains",
    "/dashboard/settings/keys",
  ])
    assert.equal((await result(path, true)).handled, false);
  assert.equal((await result("/unknown", true)).headers.Location, "/dashboard");
  assert.equal(
    (await result("/dashboard/unknown", true)).headers.Location,
    "/dashboard",
  );
  assert.equal(
    (await result("/templates", true)).headers.Location,
    "/dashboard/templates",
  );
  for (const path of [
    "/",
    "/auth/callback?code=abc",
    "/api/v1/messages",
    "/assets/app.js",
    "/favicon.svg",
    "/favicon-dark.svg",
  ])
    assert.equal((await result(path, false)).handled, false);
});

test("preview CSS accepts only a six-digit brand color", async () => {
  for (const [name, status] of [
    ["aB12ef", 200],
    ["fff", 404],
    ["aB12ef%3Bcolor%3Ared", 404],
    ["zzzzzz", 404],
  ]) {
    const res = {
      writeHead(code, headers) {
        assert.equal(code, status);
        if (code === 200) assert.match(headers["Content-Type"], /^text\/css/);
      },
      end(data) {
        if (status === 200) assert.match(data, /4px solid #aB12ef;/);
        else assert.equal(data, undefined);
      },
    };
    assert.equal(
      await guardFrontend(
        { url: "/assets/email-brand/" + name + ".css", method: "GET" },
        res,
        {},
      ),
      true,
    );
  }
});
