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
  if (ms < 59_500) return `${Math.max(1, Math.round(ms / 1000))} sec`;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60 ? `${minutes % 60} min` : ""}`.trim();
}

export const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const megabytes = (bytes: number) => `${Math.max(0.1, bytes / 1_000_000).toFixed(1)} MB`;
export const percent = (fraction: number | null) => (fraction === null ? "None yet" : `${Math.round(fraction * 100)}%`);

/** Friday, 25 December 2026. */
export const fullDay = (day: Date) =>
  `${day.toLocaleDateString("en", { weekday: "long" })}, ${day.getDate()} ${day.toLocaleDateString("en", { month: "long" })} ${day.getFullYear()}`;

const HIJRI_MONTHS = ["Muharram", "Safar", "Rabi al-Awwal", "Rabi al-Thani", "Jumada al-Ula", "Jumada al-Akhirah", "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhul Qadah", "Dhul Hijjah"];
/**
 * 16 Rajab 1448 AH, by the Umm al-Qura calendar. Only the numbers come from the phone: some Android phones have no
 * Hijri names, and write the seventh month as July and the era as BC.
 */
export function hijri(day: Date): string {
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", year: "numeric" }).formatToParts(day);
  const part = (type: string) => parseInt(parts.find((one) => one.type === type)?.value ?? "", 10);
  return `${part("day")} ${HIJRI_MONTHS[part("month") - 1]} ${part("year")} AH`;
}

/** Times are always written like 10 PM, never 22:00, even on a phone set to a 24-hour clock. */
const TWELVE_HOUR = { hour: "numeric", hour12: true } as const;
export const hour = (value: number) => new Date(2000, 0, 1, value).toLocaleTimeString(undefined, TWELVE_HOUR);
export const clockTime = (at: Date) => at.toLocaleTimeString(undefined, { ...TWELVE_HOUR, minute: "2-digit" });
export const dayAndTime = (time: number) => new Date(time).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", ...TWELVE_HOUR, minute: "2-digit" });
/** The value a date and time field expects, in this device's own time. */
export const fieldTime = (time: Date) => new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
