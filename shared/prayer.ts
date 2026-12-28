import { CalculationMethod, Coordinates, HighLatitudeRule, Madhab, PrayerTimes } from "adhan";
import { daily } from "../brand/daily";

export interface Place { latitude: number; longitude: number }
export type Method = keyof typeof daily.prayer.methods;
export type Name = keyof typeof daily.prayer.names;
export interface Choice { method: Method; laterAsr: boolean }
export const NAMES = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as const satisfies readonly Name[];

/** The times for the calendar day `on` falls on. Empty where the sun doesn't rise and set that day. */
export function timesFor({ latitude, longitude }: Place, on: Date, { method, laterAsr }: Choice): { name: Name; at: Date }[] {
  const place = new Coordinates(latitude, longitude);
  const rules = CalculationMethod[method]();
  rules.madhab = laterAsr ? Madhab.Hanafi : Madhab.Shafi;
  // Far north and south, twilight can last all night, and the usual rule gives no time for Fajr or Isha.
  rules.highLatitudeRule = HighLatitudeRule.recommended(place);
  const times = new PrayerTimes(place, on, rules);
  const all = NAMES.map((name) => ({ name, at: times[name] }));
  return all.some(({ at }) => Number.isNaN(at.getTime())) ? [] : all;
}

// Prayer in a calendar. Someone picks a usual time on the clock for each prayer. The sun moves the allowed time every day,
// so each day's block is put as near to that usual time as the day allows.

/** Jumu'ah takes Dhuhr's place on Fridays when it is on. */
export const SLOTS = ["fajr", "dhuhr", "jumuah", "asr", "maghrib", "isha"] as const;
export type Slot = (typeof SLOTS)[number];
/** minute counts from midnight. null means as soon as the prayer's time begins. */
export interface Wanted { on: boolean; minute: number | null; length: number }
export interface Plan extends Place, Choice {
  /** What to call the place. */
  where: string;
  timeZone: string;
  /** Whether colleagues who can open the calendar see which prayer it is, or only that it is busy. */
  shows: "name" | "busy";
  prayers: Record<Slot, Wanted>;
}
/** One day's own time for a prayer. A null start leaves that day out. */
export interface Change { day: string; slot: Slot; startsAt: number | null; length: number }
export interface Block {
  /** Such as "2026-12-25", in the plan's time zone. */
  day: string;
  slot: Slot;
  /** The allowed time. The whole prayer stays inside it. */
  opens: number;
  closes: number;
  startsAt: number;
  endsAt: number;
  /** Someone chose a time for this day alone. */
  isChanged: boolean;
  isSkipped: boolean;
  /** The usual time falls before ("early") or after ("late") what the sun allows that day, so it was moved. */
  outside: "early" | "late" | null;
}

export const DAYS_AHEAD = 28;
export const LENGTHS = [5, 10, 15, 20, 30, 45, 60, 90];
const MINUTE = 60_000;
/** Blocks that aren't at a chosen time begin on a tidy minute, such as 12:25 and not 12:23. */
const TIDY = 5 * MINUTE;

const clocks = new Map<string, Intl.DateTimeFormat>();
function clockIn(timeZone: string): Intl.DateTimeFormat {
  let clock = clocks.get(timeZone);
  if (!clock) clocks.set(timeZone, clock = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }));
  return clock;
}
/** What a clock on the wall shows, written as if that clock were in UTC. */
function wall(at: number, timeZone: string): number {
  const part = Object.fromEntries(clockIn(timeZone).formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year!, part.month! - 1, part.day, part.hour, part.minute);
}
/** The moment a clock in this time zone shows `minute` on that day. */
export function momentOf(day: string, minute: number, timeZone: string): number {
  const shown = Date.parse(day) + minute * MINUTE;
  const near = shown - (wall(shown, timeZone) - shown);
  // Looked at again, in case the clocks change in between.
  return near + (shown - wall(near, timeZone));
}
export const dayOf = (at: number, timeZone: string) => new Date(wall(at, timeZone)).toISOString().slice(0, 10);
export const minuteOf = (at: number, timeZone: string) => (wall(at, timeZone) / MINUTE) % 1440;
export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
export const isFriday = (day: string) => new Date(day).getUTCDay() === 5;

function timesOn(plan: Place & Choice, day: string): Record<Name, number> | null {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const times = timesFor(plan, new Date(year, month - 1, date, 12), plan);
  return times.length ? (Object.fromEntries(times.map(({ name, at }) => [name, at.getTime()])) as Record<Name, number>) : null;
}

/** When each prayer may be prayed that day, or null where the sun doesn't rise and set. */
export function windowsOn(plan: Place & Choice, day: string): Record<Slot, { opens: number; closes: number }> | null {
  const [today, tomorrow] = [timesOn(plan, day), timesOn(plan, addDays(day, 1))];
  if (!today || !tomorrow) return null;
  const { asrStopsBeforeSunset } = daily.calendar;
  // Isha is kept to the first half of the night. On short summer nights it can begin after that, and then it lasts until Fajr.
  const middle = (today.maghrib + tomorrow.fajr) / 2;
  const noon = { opens: today.dhuhr, closes: today.asr };
  return {
    fajr: { opens: today.fajr, closes: today.sunrise },
    dhuhr: noon,
    jumuah: noon,
    asr: { opens: today.asr, closes: today.maghrib - asrStopsBeforeSunset * MINUTE },
    maghrib: { opens: today.maghrib, closes: today.isha },
    isha: { opens: today.isha, closes: middle - today.isha > 45 * MINUTE ? middle : tomorrow.fajr },
  };
}

/** The earliest and latest a prayer of this length can start. */
export function startsBetween({ opens, closes }: { opens: number; closes: number }, length: number): { first: number; last: number } {
  const begins = Math.ceil(opens / MINUTE) * MINUTE;
  const last = Math.max(begins, Math.floor(closes / MINUTE) * MINUTE - length * MINUTE);
  return { first: Math.min(Math.ceil(begins / TIDY) * TIDY, last), last };
}

/** Puts a wanted start inside the allowed time. */
export function fit(window: { opens: number; closes: number }, start: number, length: number): { startsAt: number; endsAt: number } {
  const { first, last } = startsBetween(window, length);
  // Somebody may choose the very first minute. Only the app's own choice is tidied.
  const startsAt = start < window.opens ? first : Math.min(start, last);
  return { startsAt, endsAt: Math.min(startsAt + length * MINUTE, Math.max(window.closes, startsAt + MINUTE)) };
}

/** Where the usual time falls that day. After midnight still belongs to the evening before, for Isha. */
function usualStart(day: string, minute: number, timeZone: string, { opens, closes }: { opens: number; closes: number }): number {
  const at = momentOf(day, minute, timeZone);
  const next = momentOf(addDays(day, 1), minute, timeZone);
  return at < opens && next < closes ? next : at;
}

export function blocksFor(plan: Plan, changes: Change[], from: string, days: number): Block[] {
  const own = new Map(changes.map((change) => [`${change.day}.${change.slot}`, change]));
  return Array.from({ length: days }, (_, i) => addDays(from, i)).flatMap((day) => {
    const windows = windowsOn(plan, day);
    if (!windows) return [];
    const jumuah = plan.prayers.jumuah.on && isFriday(day);
    return SLOTS.filter((slot) => (slot === "jumuah" ? jumuah : plan.prayers[slot].on && !(slot === "dhuhr" && jumuah))).map((slot) => {
      const [window, { minute, length }, change] = [windows[slot], plan.prayers[slot], own.get(`${day}.${slot}`)];
      const usual = minute === null ? null : usualStart(day, minute, plan.timeZone, window);
      const { last } = startsBetween(window, length);
      const isMoved = change != null && change.startsAt !== null;
      return {
        day, slot, ...window, ...fit(window, isMoved ? change.startsAt! : usual ?? 0, isMoved ? change.length : length),
        isChanged: isMoved, isSkipped: change?.startsAt === null,
        outside: usual === null ? null : usual < window.opens ? "early" : usual > last ? "late" : null,
      };
    });
  });
}

/** The parts of the coming year when the usual time can't be kept, because the sun has moved the allowed time past it. */
export function outsideInYear(plan: Plan, slot: Slot, from: string): { from: string; to: string; outside: "early" | "late" }[] {
  const only = { ...plan, prayers: Object.fromEntries(SLOTS.map((one) => [one, { ...plan.prayers[one], on: one === slot }])) as Plan["prayers"] };
  const spans: { from: string; to: string; outside: "early" | "late" }[] = [];
  const step = slot === "jumuah" ? 7 : 1;
  for (const { day, outside } of blocksFor(only, [], from, 365)) {
    const last = spans.at(-1);
    if (outside === null) continue;
    if (last && last.outside === outside && addDays(last.to, step) === day) last.to = day;
    else spans.push({ from: day, to: day, outside });
  }
  return spans;
}

/** What someone starts with: the two prayers that fall in the working day, as soon as each begins. */
export const usualPrayers = (): Record<Slot, Wanted> =>
  Object.fromEntries(SLOTS.map((slot) => [slot, { on: slot === "dhuhr" || slot === "asr", minute: null, length: slot === "jumuah" ? 60 : 15 }])) as Record<Slot, Wanted>;

// Alerts at prayer times.

export const ALERTED = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const satisfies readonly Name[];
export type Alerted = (typeof ALERTED)[number];
/** "muted" still shows a notification, without a sound. */
export const RINGS = ["off", "adhan", "beep", "vibrate", "muted"] as const;
export type Ring = (typeof RINGS)[number];
export interface Alerts extends Place, Choice {
  /** What to call the place. */
  where: string;
  timeZone: string;
  /** Which recording, by its id in brand/adhans.ts. */
  adhan: string;
  rings: Record<Alerted, Ring>;
}

/** The first alert after a moment, or null where the sun doesn't rise and set now. */
export function nextAlert(alerts: Pick<Alerts, "rings" | "timeZone"> & Place & Choice, after: number): { name: Alerted; at: number } | null {
  const today = dayOf(after, alerts.timeZone);
  // From the day before, because in a northern summer Isha can come after midnight.
  for (let i = -1; i <= 2; i++) {
    const times = timesOn(alerts, addDays(today, i));
    const name = times && ALERTED.find((one) => alerts.rings[one] !== "off" && times[one] > after);
    if (name) return { name, at: times[name] };
  }
  return null;
}
