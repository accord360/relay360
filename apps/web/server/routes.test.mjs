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
    "/templates",
    "/unknown",
    "/dashboard/unknown",
  ])
    assert.equal((await result(path, false)).headers.Location, "/");
  for (const path of [
    "/dashboard",
    "/dashboard/templates",
    "/dashboard/settings",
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
  ])
    assert.equal((await result(path, false)).handled, false);
});
