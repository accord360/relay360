export type Locale = "en" | "en-XA";
export type Values = Record<string, string | number>;
export const LOCALE_KEY: string;
export const locales: Locale[];
export function normalizeLocale(value: unknown): Locale;
export function intlLocale(locale: string): string;
export function pseudo(source: string): string;
export function interpolate(source: string, values?: Values): string;
export function translate(
  source: string,
  locale?: string,
  values?: Values,
  translations?: Record<string, string>,
): string;
export function readLocale(storage?: Pick<Storage, "getItem">): Locale;
export function writeLocale(
  storage: Pick<Storage, "setItem"> | undefined,
  locale: string,
): Locale;
export function browserTimeZone(): string;
export function number(value: number, locale?: string): string;
export function instant(
  value: number | string | Date,
  locale?: string,
  timeZone?: string,
): string;
