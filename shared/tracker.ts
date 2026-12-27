import { addDays, type Choice, type Place, timesFor } from "./prayer";

// The solat and fasting trackers. Everything here is worked out on the listener's device, from what they marked themselves.
// The app never decides a ruling: it doesn't say which solat or fasts someone has to make up, or how days of menses are counted.

export const PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;
export type Prayer = (typeof PRAYERS)[number];
const MARKS = ["prayed", "late", "missed", "madeUp"] as const;
/** "missed" still has to be made up. It turns into "madeUp". */
export type Mark = (typeof MARKS)[number];
const FASTS = ["fasted", "missed", "madeUp"] as const;
export type Fast = (typeof FASTS)[number];
const KINDS = ["menses", "istihadah"] as const;
/** The listener says which it is. Only menses pause the trackers. */
export type Kind = (typeof KINDS)[number];

/** One stretch of bleeding. When it stops and starts again, each stretch is its own. */
export interface Spell { id: string; kind: Kind; start: number; end: number | null; note: string }
/** Days are written like "2026-12-27", by the clock where the listener is. */
export interface Tracker {
  solat: Record<string, Partial<Record<Prayer, Mark>>>;
  solatNotes: Record<string, string>;
  fasts: Record<string, Fast>;
  fastNotes: Record<string, string>;
  spells: Spell[];
  /** Menstruation mode is on. */
  menses: boolean;
  /** Fasts still owed from before they used the tracker, as they counted them. */
  owedBefore: number;
  /** The days they made up one of those. */
  repaid: string[];
  /** When Ramadan began and how long it was where they are, by Hijri year, if they changed it. */
  ramadans: Record<string, { first: string; length: 29 | 30 }>;
}
export const EMPTY: Tracker = { solat: {}, solatNotes: {}, fasts: {}, fastNotes: {}, spells: [], menses: false, owedBefore: 0, repaid: [], ramadans: {} };
export const NOTE_LENGTH = 2000;
export const MOST_OWED = 9999;

const isDay = (text: unknown): text is string => typeof text === "string" && /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text));
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isIn = <T extends string>(all: readonly T[], value: unknown): value is T => all.includes(value as T);

/** Reads what was kept on the device or in a saved copy, leaving out anything that doesn't belong. Null if it isn't a tracker at all. */
export function readTracker(kept: unknown): Tracker | null {
  if (typeof kept !== "object" || kept === null || !("solat" in kept) || !("spells" in kept)) return null;
  const from = kept as Record<string, unknown>;
  const entries = (value: unknown): [string, unknown][] => (typeof value === "object" && value !== null ? Object.entries(value) : []);
  const byDay = <T>(value: unknown, read: (one: unknown) => T | null): Record<string, T> =>
    Object.fromEntries(entries(value).flatMap(([day, one]) => { const found = isDay(day) ? read(one) : null; return found === null ? [] : [[day, found]]; }));
  const note = (value: unknown) => (typeof value === "string" ? value.slice(0, NOTE_LENGTH) : "");
  return {
    solat: byDay(from.solat, (marks) => Object.fromEntries(entries(marks).filter(([prayer, mark]) => isIn(PRAYERS, prayer) && isIn(MARKS, mark)))),
    solatNotes: byDay(from.solatNotes, (text) => note(text) || null),
    fasts: byDay(from.fasts, (fast) => (isIn(FASTS, fast) ? fast : null)),
    fastNotes: byDay(from.fastNotes, (text) => note(text) || null),
    spells: (Array.isArray(from.spells) ? from.spells : []).flatMap((spell: Partial<Spell> | null) =>
      spell && isTime(spell.start) && (spell.end === null || (isTime(spell.end) && spell.end > spell.start)) && isIn(KINDS, spell.kind)
        ? [{ id: String(spell.id), kind: spell.kind, start: spell.start, end: spell.end, note: note(spell.note) }] : []).sort((a, b) => a.start - b.start),
    menses: from.menses === true,
    owedBefore: isTime(from.owedBefore) ? Math.min(MOST_OWED, Math.max(0, Math.floor(from.owedBefore))) : 0,
    repaid: (Array.isArray(from.repaid) ? from.repaid : []).filter(isDay),
    ramadans: Object.fromEntries(entries(from.ramadans).flatMap(([year, one]) => {
      const { first, length } = (one ?? {}) as { first?: unknown; length?: unknown };
      return isDay(first) && (length === 29 || length === 30) ? [[year, { first, length }]] : [];
    })),
  };
}
export const isEmpty = (state: Tracker) => JSON.stringify(state) === JSON.stringify(EMPTY);

interface Window { opens: number; closes: number }
/** Midnight on that day, by this device's clock. */
export function startOf(day: string): number {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, date).getTime();
}
const wholeDay = (day: string): Window => ({ opens: startOf(day), closes: startOf(addDays(day, 1)) });
const timesOn = (here: Place, choice: Choice, day: string) =>
  Object.fromEntries(timesFor(here, new Date(startOf(day) + 12 * 3_600_000), choice).map(({ name, at }) => [name, at.getTime()]));

/**
 * The longest time each prayer could be prayed in, counting the last part that is only for need. Anything that touches it is
 * left for the listener to answer. Without a place, or where the sun doesn't set, it is the whole day.
 */
export function windowsFor(day: string, here: Place | null, choice: Choice): Record<Prayer, Window> {
  const [today, tomorrow] = here ? [timesOn(here, choice, day), timesOn(here, choice, addDays(day, 1))] : [{}, {}];
  if (!today.fajr || !tomorrow.fajr) return Object.fromEntries(PRAYERS.map((prayer) => [prayer, wholeDay(day)])) as Record<Prayer, Window>;
  return {
    fajr: { opens: today.fajr, closes: today.sunrise! },
    dhuhr: { opens: today.dhuhr!, closes: today.maghrib! },
    asr: { opens: today.asr!, closes: today.maghrib! },
    maghrib: { opens: today.maghrib!, closes: tomorrow.fajr },
    isha: { opens: today.isha!, closes: tomorrow.fajr },
  };
}
/** From Fajr to Maghrib. */
export function fastWindow(day: string, here: Place | null, choice: Choice): Window {
  const times = here ? timesOn(here, choice, day) : {};
  return times.fajr ? { opens: times.fajr, closes: times.maghrib! } : wholeDay(day);
}

const endOf = ({ end }: Spell) => end ?? Infinity;
const touches = (spell: Spell, { opens, closes }: Window) => spell.start < closes && endOf(spell) > opens;
const pausing = (state: Tracker) => (state.menses ? state.spells.filter(({ kind }) => kind === "menses") : []);

/** "paused" when menses cover all of its time, "partly" when only some of it, "soon" before it begins. */
export type Status = Mark | "paused" | "partly" | "soon" | "open";
export function solatStatus(state: Tracker, day: string, prayer: Prayer, window: Window, now: number): Status {
  const mark = state.solat[day]?.[prayer];
  if (mark) return mark;
  const near = pausing(state).filter((spell) => touches(spell, window));
  if (near.some((spell) => spell.start <= window.opens && endOf(spell) >= window.closes)) return "paused";
  if (window.opens > now) return "soon";
  return near.length ? "partly" : "open";
}
export function fastStatus(state: Tracker, day: string, window: Window, now: number): Fast | "paused" | "soon" | "open" {
  const fast = state.fasts[day];
  if (fast) return fast;
  if (pausing(state).some((spell) => touches(spell, window))) return "paused";
  return window.opens > now ? "soon" : "open";
}

const isPrayed = (mark: Mark | undefined) => mark === "prayed" || mark === "late" || mark === "madeUp";
/** How a day stands: how many are prayed, and of how many that were asked of them that day. */
export function dayTotals(state: Tracker, day: string, windows: () => Record<Prayer, Window>): { prayed: number; asked: number } {
  const marks = state.solat[day] ?? {};
  const prayed = PRAYERS.filter((prayer) => isPrayed(marks[prayer])).length;
  // Working out the times is slow over a whole year, so it is only done for days near a spell.
  const near = { opens: startOf(day), closes: startOf(addDays(day, 2)) };
  if (prayed === PRAYERS.length || !pausing(state).some((spell) => touches(spell, near))) return { prayed, asked: PRAYERS.length };
  const times = windows();
  const asked = PRAYERS.filter((prayer) => { const status = solatStatus(state, day, prayer, times[prayer], Infinity); return status !== "paused" && status !== "partly"; }).length;
  return { prayed, asked };
}

/** Days in a row with every solat prayed. Days paused for menses don't add to it and don't break it, and today can't break it until it is over. */
export function streaks(state: Tracker, today: string, windows: (day: string) => Record<Prayer, Window>): { now: number; best: number } {
  const first = Object.keys(state.solat).sort()[0];
  let [now, best] = [0, 0];
  for (let day = first ?? addDays(today, 1); day <= today; day = addDays(day, 1)) {
    const { prayed, asked } = dayTotals(state, day, () => windows(day));
    if (prayed >= asked) now += asked > 0 ? 1 : 0;
    else if (day !== today) now = 0;
    best = Math.max(best, now);
  }
  return { now, best };
}

/** The solat they marked as missed and haven't made up yet, oldest first. */
export const solatOwed = (state: Tracker): { day: string; prayer: Prayer }[] =>
  Object.keys(state.solat).sort().flatMap((day) => PRAYERS.filter((prayer) => state.solat[day]![prayer] === "missed").map((prayer) => ({ day, prayer })));
/** Fasts still to make up: the ones they marked, and the ones they brought from before. */
export const fastsOwed = (state: Tracker): { marked: string[]; before: number } => ({
  marked: Object.keys(state.fasts).filter((day) => state.fasts[day] === "missed").sort(),
  before: Math.max(0, state.owedBefore - state.repaid.length),
});

/** Why a spell can't be saved as typed, or null. */
export function spellProblem(state: Tracker, spell: Spell, now: number): "future" | "backwards" | "overlaps" | null {
  if (spell.start > now || (spell.end !== null && spell.end > now)) return "future";
  if (spell.end !== null && spell.end <= spell.start) return "backwards";
  return state.spells.some((other) => other.id !== spell.id && other.start < endOf(spell) && endOf(other) > spell.start) ? "overlaps" : null;
}
/** What to colour a day, by the clock's day. */
export function spellsOn(state: Tracker, day: string, now: number): { kind: Kind | null; starts: boolean; ends: boolean } {
  const window = wholeDay(day);
  const found = state.menses && window.opens <= now ? state.spells.filter((spell) => touches(spell, window)) : [];
  const within = (at: number | null) => at !== null && at >= window.opens && at < window.closes;
  return { kind: found.some(({ kind }) => kind === "menses") ? "menses" : found[0]?.kind ?? null, starts: found.some(({ start }) => within(start)), ends: found.some(({ end }) => within(end)) };
}

const hijriClock = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
function hijriOf(day: string): { year: number; month: number; date: number } {
  const parts = Object.fromEntries(hijriClock.formatToParts(Date.parse(day)).map(({ type, value }) => [type, parseInt(value, 10)]));
  return { year: parts.year!, month: parts.month!, date: parts.day! };
}
/** Ramadan of a Hijri year: as they set it, or by the Umm al-Qura calendar. The moon may be seen a day earlier or later where they are. */
export function ramadanOf(state: Tracker, year: number): { first: string; length: 29 | 30 } {
  const own = state.ramadans[year];
  if (own) return own;
  // Ramadan begins about 236 days into a year of about 354.37. The first of Muharram of year 1 was 19 July 622, by this calendar.
  let day = new Date(Date.UTC(622, 6, 19) + Math.round((year - 1) * 354.36708 + 230) * 86_400_000).toISOString().slice(0, 10);
  while (hijriOf(day).month !== 9) day = addDays(day, 1);
  while (hijriOf(day).date !== 1) day = addDays(day, -1);
  return { first: day, length: hijriOf(addDays(day, 29)).month === 9 ? 30 : 29 };
}
/** The Ramadan to show: this year's until a month after it ends, then the next. */
export function ramadanYear(today: string): number {
  const { year, month } = hijriOf(today);
  return month > 10 ? year + 1 : year;
}
