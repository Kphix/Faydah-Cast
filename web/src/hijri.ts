import { useEffect, useState } from "preact/hooks";
import { DAY, type Method, METHODS, monthNumber, toGregorian, toHijri } from "../../shared/hijri";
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
  const { year } = toHijri(today + ahead * DAY, method);
  return daily.hijri.days.map(({ name, month, date }) => {
    const on = (inYear: number) => toGregorian({ year: inYear, month, day: date }, method) - ahead * DAY;
    return { name, month, date, day: on(year) >= today ? on(year) : on(year + 1) };
  }).sort((a, b) => a.day - b.day);
}

export const monthOf = (day: number, method: Method) => monthNumber(toHijri(day, method));
