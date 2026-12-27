import { type Method, toHijri } from "../../shared/hijri";
import { locale, say } from "./say";

export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
/** Reads a time typed as 4:30 or 1:04:30, in seconds. Null if it isn't one. */
export function readClock(typed: string): number | null {
  const parts = typed.trim().split(":");
  if (parts.length < 2 || parts.length > 3 || !parts.every((part) => /^\d{1,3}$/.test(part)) || parts.slice(1).some((part) => Number(part) > 59)) return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

const pad = (n: number) => String(n).padStart(2, "0");

export function length(ms: number): string {
  if (ms < 59_500) return say`${Math.max(1, Math.round(ms / 1000))} sec`;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? say`${minutes} min` : minutes % 60 ? say`${Math.floor(minutes / 60)} hr ${minutes % 60} min` : say`${minutes / 60} hr`;
}

/** Keeps an Arabic date in one piece when it stands beside an English title, which would otherwise pull its numbers away. */
const together = (text: string) => (locale ? `\u2067${text}\u2069` : text);
export const date = (ms: number) => together(new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }));
export const megabytes = (bytes: number) => say`${Math.max(0.1, bytes / 1_000_000).toFixed(1)} MB`;
export const percent = (fraction: number | null) => (fraction === null ? say`None yet` : `${Math.round(fraction * 100)}%`);

/** Friday, 25 December 2026. */
export const fullDay = (day: Date) =>
  say`${day.toLocaleDateString(locale ?? "en", { weekday: "long" })}, ${day.getDate()} ${day.toLocaleDateString(locale ?? "en", { month: "long" })} ${day.getFullYear()}`;

/** Sun, 27 Dec 2026. */
export const briefDay = (day: Date) => day.toLocaleDateString(locale ?? "en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** 1 Jan. */
export const shortDay = (day: Date) => day.toLocaleDateString(locale ?? "en-GB", { day: "numeric", month: "short" });

/** The last day an episode is free, from the moment it becomes one for members. */
export const lastFreeDay = (paidFrom: number) => fullDay(new Date(paidFrom - 1));

export const HIJRI_MONTHS = [say`Muharram`, say`Safar`, say`Rabi al-Awwal`, say`Rabi al-Thani`, say`Jumada al-Ula`, say`Jumada al-Akhirah`, say`Rajab`, say`Shaban`, say`Ramadan`, say`Shawwal`, say`Dhul Qadah`, say`Dhul Hijjah`];
/** 16 Rajab 1448 AH, for a day in shared/hijri.ts. */
export function hijri(at: number, method: Method): string {
  const { year, month, day } = toHijri(at, method);
  return say`${day} ${HIJRI_MONTHS[month - 1]} ${year} AH`;
}

/** Times are always written like 10 PM, never 22:00, even on a phone set to a 24-hour clock. */
const TWELVE_HOUR = { hour: "numeric", hour12: true } as const;
export const hour = (value: number) => new Date(2000, 0, 1, value).toLocaleTimeString(locale, TWELVE_HOUR);
export const clockTime = (at: Date, timeZone?: string) => together(at.toLocaleTimeString(locale, { ...TWELVE_HOUR, minute: "2-digit", timeZone }));
export const dayAndTime = (time: number) => together(new Date(time).toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", ...TWELVE_HOUR, minute: "2-digit" }));
/** The value a date and time field expects, in this device's own time. */
export const fieldTime = (time: Date) => new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
