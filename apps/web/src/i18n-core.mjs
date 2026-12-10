import english from "./locales/en.json" with { type: "json" };

export const LOCALE_KEY = "relay360.locale.v1";
export const locales = ["en", "en-XA"];
export const normalizeLocale = (value) =>
  locales.includes(value) ? value : "en";
export const intlLocale = (locale) =>
  normalizeLocale(locale) === "en-XA" ? "en" : normalizeLocale(locale);
const accents = {
  a: "á",
  e: "ë",
  i: "ï",
  o: "ö",
  u: "ü",
  A: "Á",
  E: "Ë",
  I: "Ï",
  O: "Ö",
  U: "Ü",
};
export function pseudo(source) {
  return source.replace(
    /^(\s*)([\s\S]*?)(\s*)$/,
    (_, leading, body, trailing) =>
      leading +
      "⟦" +
      body.replace(/\{[a-zA-Z][a-zA-Z0-9_]*\}|[aeiouAEIOU]/g, (part) =>
        part.startsWith("{") ? part : accents[part],
      ) +
      " ···⟧" +
      trailing,
  );
}
export function interpolate(source, values = {}) {
  return source.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (match, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : match,
  );
}
// Notices/errors retain English source text in state. Match only explicit catalog templates;
// interpolate their values after translation, without transforming or caching private data.
const templates = Object.keys(english)
  .filter((key) => /\{[a-zA-Z]\w*\}/.test(key))
  .map((key) => {
    const names = [];
    const parts = key.split(/(\{[a-zA-Z]\w*\})/g).map((part) => {
      if (/^\{[a-zA-Z]\w*\}$/.test(part)) {
        names.push(part.slice(1, -1));
        return "([\\s\\S]*?)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    });
    return { key, names, pattern: new RegExp("^" + parts.join("") + "$") };
  });
export function translate(source, locale = "en", values = {}, translations) {
  let key = source;
  if (!Object.hasOwn(english, key)) {
    for (const template of templates) {
      const match = template.pattern.exec(source);
      if (match) {
        key = template.key;
        values = Object.fromEntries(
          template.names.map((name, index) => [name, match[index + 1]]),
        );
        break;
      }
    }
  }
  const fallback = Object.hasOwn(english, key) ? english[key] : source;
  const selected = normalizeLocale(locale);
  const translated =
    translations !== undefined
      ? Object.hasOwn(translations, key) &&
        typeof translations[key] === "string"
        ? translations[key]
        : fallback
      : selected === "en-XA" && Object.hasOwn(english, key)
        ? pseudo(fallback)
        : fallback;
  return interpolate(translated, values);
}
export function readLocale(storage) {
  try {
    return normalizeLocale(storage?.getItem(LOCALE_KEY));
  } catch {
    return "en";
  }
}
export function writeLocale(storage, locale) {
  const value = normalizeLocale(locale);
  try {
    storage?.setItem(LOCALE_KEY, value);
  } catch {
    /* Selection still works in memory. */
  }
  return value;
}
export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
export function number(value, locale = "en") {
  return new Intl.NumberFormat(intlLocale(locale)).format(value);
}
export function instant(value, locale = "en", timeZone = browserTimeZone()) {
  // A calendar date is not an instant; never move it across a time-zone boundary.
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "long",
    timeZone,
  }).format(new Date(value));
}
