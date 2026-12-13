import hindi from "./locales/hi.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import english from "./locales/en.json" with { type: "json" };
import {
  translate,
  locales,
  instant,
  number,
  readLocale,
  writeLocale,
  normalizeLocale,
  LOCALE_KEY,
} from "./i18n-core.mjs";

test("English default, unsupported locale and missing translations safely fall back", () => {
  assert.deepEqual(locales, ["en", "hi"]);
  assert.equal(normalizeLocale("en-XA"), "en");
  assert.equal(normalizeLocale("fr"), "en");
  assert.equal(translate("Sign in"), "Sign in");
  assert.equal(translate("Sign in", "unconfigured"), "Sign in");
  assert.equal(translate("Sign in", "hi", {}, {}), "Sign in");
  assert.equal(translate("constructor", "hi"), "constructor");
  assert.equal(translate("toString", "hi", {}, {}), "toString");
  assert.equal(
    translate("Provider diagnostic with no catalog entry", "hi"),
    "Provider diagnostic with no catalog entry",
  );
  for (const [key, value] of Object.entries(english)) {
    assert.equal(typeof value, "string");
    assert.equal(translate(key), value);
    assert.equal(translate(key, "hi"), hindi[key]);
    const slots = (text) => (text.match(/{\w+}/g) ?? []).sort();
    assert.deepEqual(slots(hindi[key]), slots(key));
  }
});
test("interpolation transforms only catalog text, preserving customer content and credentials", () => {
  const key = "Copy this API key now. It will not be shown again.\n{key}";
  const privateValue = "fixture$<NOT-HTML>&{unknown}";
  const source = translate(key, "en", { key: privateValue });
  const result = translate(source, "hi");
  assert.ok(result.includes(privateValue));
  assert.ok(result.startsWith("API कुंजी"));
  assert.equal(translate(source, "en"), source);
  assert.equal(
    translate("Revoke {name}", "hi", { name: "ACME <script>" }).includes(
      "ACME <script>",
    ),
    true,
  );
  assert.equal(
    translate("Value for {name}", "hi"),
    "{name} का मान",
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
  assert.equal(writeLocale(unavailable, "hi"), "hi");
  const stored = new Map();
  const storage = {
    getItem: (key) => stored.get(key),
    setItem: (key, value) => stored.set(key, value),
  };
  writeLocale(storage, "hi");
  assert.equal(stored.get(LOCALE_KEY), "hi");
  assert.equal(readLocale(storage), "hi");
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
