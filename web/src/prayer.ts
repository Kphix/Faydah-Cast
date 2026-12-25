import { CalculationMethod, Coordinates, HighLatitudeRule, Madhab, PrayerTimes, Qibla } from "adhan";
import { daily } from "../../brand/daily";
import type { Where } from "./where";

export type Method = keyof typeof daily.prayer.methods;
export type Name = keyof typeof daily.prayer.names;
export interface Choice { method: Method; laterAsr: boolean }
export const NAMES = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as const satisfies readonly Name[];

const KEY = "prayer";
export function readChoice(): Choice {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Choice>;
  return { method: kept.method && kept.method in daily.prayer.methods ? kept.method : (daily.prayer.method as Method), laterAsr: kept.laterAsr === true };
}
export const keepChoice = (choice: Choice) => localStorage.setItem(KEY, JSON.stringify(choice));

/** The times for the calendar day `on` falls on. Empty where the sun doesn't rise and set that day. */
export function timesFor({ latitude, longitude }: Where, on: Date, { method, laterAsr }: Choice): { name: Name; at: Date }[] {
  const place = new Coordinates(latitude, longitude);
  const rules = CalculationMethod[method]();
  rules.madhab = laterAsr ? Madhab.Hanafi : Madhab.Shafi;
  // Far north and south, twilight can last all night, and the usual rule gives no time for Fajr or Isha.
  rules.highLatitudeRule = HighLatitudeRule.recommended(place);
  const times = new PrayerTimes(place, on, rules);
  const all = NAMES.map((name) => ({ name, at: times[name] }));
  return all.some(({ at }) => Number.isNaN(at.getTime())) ? [] : all;
}

/** Degrees clockwise from true north. */
export const qiblaFrom = ({ latitude, longitude }: Where): number => Qibla(new Coordinates(latitude, longitude));
