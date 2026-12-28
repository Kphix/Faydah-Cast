import { addDays, dayOf, momentOf } from "./prayer";

/** When a good deed is planned for. Days are written like "2026-12-25", and weekdays count from Sunday, which is 0. */
export type Schedule = { every: "once"; day: string } | { every: "week"; days: number[] } | { every: "month"; day: number };

/** How many days back someone can still mark, today included. */
export const DAYS_BACK = 7;

/** A month without that day, such as the 31st, uses its last one. */
function isInMonth(day: string, wanted: number): boolean {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return date === Math.min(wanted, new Date(Date.UTC(year, month, 0)).getUTCDate());
}

export function fallsOn(schedule: Schedule, day: string): boolean {
  if (schedule.every === "once") return schedule.day === day;
  return schedule.every === "week" ? schedule.days.includes(new Date(day).getUTCDay()) : isInMonth(day, schedule.day);
}

/** The next moment after `now` to remind them, or null when none is left. */
export function nextReminder(now: number, schedule: Schedule, minute: number, timeZone: string): number | null {
  const today = dayOf(now, timeZone);
  // Never more than 31 days between two of the same day of the month.
  const days = schedule.every === "once" ? [schedule.day] : Array.from({ length: 33 }, (_, i) => addDays(today, i));
  for (const day of days) {
    if (!fallsOn(schedule, day)) continue;
    const at = momentOf(day, minute, timeZone);
    if (at > now) return at;
  }
  return null;
}
