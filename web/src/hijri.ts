import { useEffect, useState } from "preact/hooks";
import { DAY, type HijriDate, type Method, METHODS, monthNumber, toGregorian, toHijri } from "../../shared/hijri";
import { Store } from "./state";
import { daily } from "./wording";

/** The date on this device, as a day in shared/hijri.ts, and back again. */
export const dayOf = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
export const dateOf = (day: number) => {
  const at = new Date(day);
  return new Date(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), 12);
};

const METHOD_KEY = "hijriMethod";
const picked = globalThis.localStorage?.getItem(METHOD_KEY);
/** How this listener's calendar is worked out. Kept on this device only. */
export const method = new Store<Method>(METHODS.find((one) => one === picked) ?? daily.hijri.method);

const KEY = "hijriShift";
/** The most days a listener can move the calendar, to match the moon where they are. */
export const MOST_SHIFT = 2;
const kept = Number(globalThis.localStorage?.getItem(KEY));
/** How many days ahead of that method their own calendar is. Kept on this device only. */
export const shift = new Store<number>(Number.isInteger(kept) && Math.abs(kept) <= MOST_SHIFT ? kept : 0);
export function chooseShift(days: number) {
  localStorage.setItem(KEY, String(days));
  shift.set(days);
}

export function chooseMethod(chosen: Method) {
  localStorage.setItem(METHOD_KEY, chosen);
  method.set(chosen);
  chooseShift(0); // It was counted from the method before.
}

/** Today, changing by itself for someone who leaves the app open overnight. */
export function useToday(): number {
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const look = () => setToday(dayOf(new Date()));
    const timer = setInterval(look, 30_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, []);
  return today;
}

export interface SpecialDay { name: string; month: number; date: number; day: number }

/** Each special day's next date, soonest first. One that is today comes first. */
export function comingDays(today: number, ahead: number, method: Method): SpecialDay[] {
  return daily.hijri.days.map(({ name, month, date }) => ({ name, month, date, day: nextTime({ month, day: date }, today, ahead, method) })).sort((a, b) => a.day - b.day);
}

/** The next time a month and day come round, today included. A 30th falls on the first of the next month in a year without one. */
export function nextTime({ month, day }: Omit<HijriDate, "year">, today: number, ahead: number, method: Method): number {
  const { year } = toHijri(today + ahead * DAY, method);
  const on = (inYear: number) => toGregorian({ year: inYear, month, day }, method) - ahead * DAY;
  return on(year) >= today ? on(year) : on(year + 1);
}

/** Whole years from one date to another, in either calendar. */
const yearsFrom = (from: HijriDate, to: HijriDate) => to.year - from.year - (to.month < from.month || (to.month === from.month && to.day < from.day) ? 1 : 0);
const gregorian = (day: number): HijriDate => { const at = new Date(day); return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() }; };
const [HIJRI_MONTH, GREGORIAN_MONTH] = [29.530588, 365.2425 / 12];

/** Someone's age in both calendars, how many months further on the Hijri one is, and their next Hijri birthday after today. */
export function ageOn(born: number, today: number, ahead: number, method: Method) {
  const [birthday, lived] = [toHijri(born, method), (today - born) / DAY];
  return {
    years: yearsFrom(birthday, toHijri(today + ahead * DAY, method)),
    gregorianYears: yearsFrom(gregorian(born), gregorian(today)),
    monthsAhead: Math.round(lived / HIJRI_MONTH - lived / GREGORIAN_MONTH),
    next: nextTime(birthday, today + DAY, ahead, method),
  };
}

/** The value a date field expects. */
export const field = (day: number) => new Date(day).toISOString().slice(0, 10);

export const monthOf = (day: number, method: Method) => monthNumber(toHijri(day, method));
