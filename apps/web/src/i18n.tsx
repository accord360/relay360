import { useLayoutEffect, useSyncExternalStore } from "react";
import { LanguageSwitcher } from "@accord360/ui";
import {
  instant,
  number,
  readLocale,
  writeLocale,
  translate,
  normalizeLocale,
  LOCALE_KEY,
  type Locale,
  type Values,
} from "./i18n-core.mjs";
function storage() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
let current: Locale =
  typeof window === "undefined" ? "en" : readLocale(storage());
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useLocale = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => "en" as Locale,
  );
export function setLocale(value: string) {
  current = writeLocale(storage(), value);
  notify();
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === LOCALE_KEY || event.key === null) {
      current = normalizeLocale(event.newValue);
      notify();
    }
  });
export const t = (source: string, values?: Values) =>
  translate(source, current, values);
// Use for stored notices with named values: keep the source language in state, localize on render.
export const sourceText = (source: string, values?: Values) =>
  translate(source, "en", values);
export const formatNumber = (value: number) => number(value, current);
export const formatInstant = (value: number | string | Date) =>
  instant(value, current);
export function LocaleEffects({
  title,
  description,
}: {
  title?: string;
  description?: string;
}) {
  const locale = useLocale();
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = "ltr";
    document.title = title ?? t("Relay360 · Messaging console");
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        "content",
        description ??
          t(
            "Relay360 messaging console. Compose messages and inspect delivery status.",
          ),
      );
  }, [locale, title, description]);
  return null;
}
export function LocalePicker() {
  const locale = useLocale();
  return (
    <span className="relay-locale-control">
      <LanguageSwitcher
        className="relay-locale"
        label={t("Language")}
        value={locale}
        onValueChange={setLocale}
        options={[
          { value: "en", label: "English", lang: "en" },
          { value: "hi", label: "हिन्दी", lang: "hi" },
        ]}
      />
    </span>
  );
}
