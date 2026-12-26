import type { ComponentChildren } from "preact";

// The app's language. English wording stays in the pages, marked with say`…`, and is also the key to its Arabic in
// brand/arabic.ts. The language is settled once, as the app opens, so changing it opens the app again.

export type Language = "en" | "ar";
/** Wording that changes with a number, by the groups Arabic counts in. `other` covers any that aren't given. */
export type Counted = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
type Value = string | number | null | undefined;

const KEPT = "language";
/** Manage is only in English, so Arabic listeners who own the app see it the ordinary way. */
const inManage = (path: string) => path === "/admin" || path.startsWith("/admin/");
const chosen: Language = globalThis.localStorage?.getItem(KEPT) === "ar" ? "ar" : "en";
export const language: Language = globalThis.location && inManage(location.pathname) ? "en" : chosen;
/** For dates and numbers. Digits stay 0 to 9, and the months are the Gregorian ones, wherever the phone is from. */
export const locale = language === "ar" ? "ar-u-ca-gregory-nu-latn" : undefined;

export const inArabic = language === "ar" ? await import("../../brand/arabic") : null;
const words: Record<string, string | Counted> | undefined = inArabic?.arabic;
const groups = new Intl.PluralRules(language);

if (globalThis.document && language === "ar") {
  document.documentElement.lang = "ar";
  document.documentElement.dir = "rtl";
}

export function chooseLanguage(wanted: Language) {
  localStorage.setItem(KEPT, wanted);
  location.reload();
}

/** True when going there needs the app opened again, because Manage and the rest are in different languages. */
export const changesLanguage = (to: string) => chosen === "ar" && inManage(new URL(to, location.origin).pathname) !== inManage(location.pathname);

function wordingFor(key: string, values: readonly unknown[]): string {
  const found = words?.[key];
  if (found === undefined) return key;
  if (typeof found === "string") return found;
  const count = values.find((value) => typeof value === "number");
  return (count === undefined ? undefined : found[groups.select(count)]) ?? found.other;
}
const keyOf = (parts: readonly string[]) => parts.reduce((key, part, i) => `${key}{${i - 1}}${part}`);

/** say`${n} lines` is looked up as "{0} lines". */
export function say(parts: TemplateStringsArray, ...values: Value[]): string {
  return wordingFor(keyOf(parts), values).replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)] ?? ""));
}

/** The same for a sentence with a link or bold words inside it, which Arabic may need in another place. */
export function rich(parts: TemplateStringsArray, ...values: ComponentChildren[]): ComponentChildren[] {
  return wordingFor(keyOf(parts), values).split(/\{(\d)\}/).map((part, i) => (i % 2 ? values[Number(part)] : part));
}

/** For wording that comes from the brand settings or the server, where any numbers are already filled in. */
export function translate(text: string): string {
  if (!words || text in words) return wordingFor(text, []);
  const numbers: string[] = [];
  const key = text.replace(/\d[\d,]*/g, (number) => `{${numbers.push(number) - 1}}`);
  return key in words ? wordingFor(key, numbers.map((number) => Number(number.replace(/,/g, "")))).replace(/\{(\d)\}/g, (_, i: string) => numbers[Number(i)] ?? "") : text;
}

/** Translates every piece of wording inside a set of brand settings. */
export function localize<T>(settings: T): T {
  if (!words) return settings;
  if (typeof settings === "string") return translate(settings) as T;
  if (Array.isArray(settings)) return settings.map(localize) as T;
  if (settings && typeof settings === "object") return Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, localize(value)])) as T;
  return settings;
}
