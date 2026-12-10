import test from "node:test";
import assert from "node:assert/strict";
import english from "./locales/en.json" with { type: "json" };
import {
  translate,
  pseudo,
  instant,
  number,
  readLocale,
  writeLocale,
  normalizeLocale,
  LOCALE_KEY,
} from "./i18n-core.mjs";

test("English default, unsupported locale and missing translations safely fall back", () => {
  assert.equal(normalizeLocale("fr"), "en");
  assert.equal(translate("Sign in"), "Sign in");
  assert.equal(translate("Sign in", "unconfigured"), "Sign in");
  assert.equal(translate("Sign in", "en-XA", {}, {}), "Sign in");
  assert.equal(translate("constructor", "en-XA"), "constructor");
  assert.equal(translate("toString", "en-XA", {}, {}), "toString");
  assert.equal(
    translate("Provider diagnostic with no catalog entry", "en-XA"),
    "Provider diagnostic with no catalog entry",
  );
  for (const [key, value] of Object.entries(english)) {
    assert.equal(typeof value, "string");
    assert.equal(translate(key), value);
    assert.match(translate(key, "en-XA"), /⟦/);
  }
});
test("interpolation transforms only catalog text, preserving customer content and credentials", () => {
  const key = "Copy this API key now. It will not be shown again.\n{key}";
  const privateValue = "fixture$<NOT-HTML>&{unknown}";
  const source = translate(key, "en", { key: privateValue });
  const result = translate(source, "en-XA");
  assert.ok(result.includes(privateValue));
  assert.ok(result.startsWith("⟦"));
  assert.equal(translate(source, "en"), source);
  assert.ok(pseudo("Hello {name}").includes("{name}"));
  assert.equal(
    translate("Revoke {name}", "en-XA", { name: "ACME <script>" }).includes(
      "ACME <script>",
    ),
    true,
  );
  assert.equal(
    translate("Value for {name}", "en-XA"),
    pseudo("Value for {name}"),
  );
});
test("locale storage failures and invalid preferences are harmless", () => {
  const unavailable = {
    getItem() {
      throw Error();
    },
    setItem() {
      throw Error();
    },
  };
  assert.equal(readLocale(unavailable), "en");
  assert.equal(readLocale({ getItem: () => "de" }), "en");
  assert.equal(writeLocale(unavailable, "en-XA"), "en-XA");
  const stored = new Map();
  const storage = {
    getItem: (key) => stored.get(key),
    setItem: (key, value) => stored.set(key, value),
  };
  writeLocale(storage, "en-XA");
  assert.equal(stored.get(LOCALE_KEY), "en-XA");
  assert.equal(readLocale(storage), "en-XA");
});
test("same instant rolls date across explicit IANA zones without modifying its value", () => {
  const value = "2026-01-01T00:30:00Z";
  assert.match(
    instant(value, "en", "America/Los_Angeles"),
    /Dec 31, 2025.*4:30:00 PM PST/,
  );
  assert.match(
    instant(value, "en", "Asia/Kolkata"),
    /Jan 1, 2026.*6:00:00 AM GMT\+5:30/,
  );
  assert.equal(value, "2026-01-01T00:30:00Z");
  assert.equal(instant("2026-01-01", "en", "America/Los_Angeles"), "2026-01-01");
  assert.equal(number(262144), "262,144");
});
test("IANA rules render DST spring gap and repeated autumn hour with the correct zone", () => {
  const zone = "America/New_York";
  assert.match(instant("2026-03-08T06:59:00Z", "en", zone), /1:59:00 AM EST/);
  assert.match(instant("2026-03-08T07:01:00Z", "en", zone), /3:01:00 AM EDT/);
  assert.match(instant("2026-11-01T05:30:00Z", "en", zone), /1:30:00 AM EDT/);
  assert.match(instant("2026-11-01T06:30:00Z", "en", zone), /1:30:00 AM EST/);
});
