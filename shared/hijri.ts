// The Hijri calendar by Umm al-Qura, which is worked out in advance. Days here are the start of that day in UTC, in
// milliseconds, so no time zone or change of clocks can move one.
// Only numbers come from the device: some Android phones have no Hijri names, and write the seventh month as July and the era as BC.

export const DAY = 86_400_000;
/** The years Umm al-Qura is published for. */
export const FIRST_YEAR = 1300;
export const LAST_YEAR = 1600;

export interface HijriDate { year: number; month: number; day: number }

const numbers = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });

export function toHijri(day: number): HijriDate {
  const parts = numbers.formatToParts(day);
  const part = (type: string) => parseInt(parts.find((one) => one.type === type)?.value ?? "", 10);
  return { year: part("year"), month: part("month"), day: part("day") };
}

/** Counts months from the first year, so that they can be added and compared. */
export const monthNumber = ({ year, month }: Omit<HijriDate, "day">) => (year - FIRST_YEAR) * 12 + month - 1;
export const monthAt = (number: number) => ({ year: FIRST_YEAR + Math.floor(number / 12), month: (number % 12) + 1 });
export const LAST_MONTH = monthNumber({ year: LAST_YEAR, month: 12 });

const START = Date.UTC(1882, 10, 12);
const USUAL_MONTH = 29.530588;

/** The first day of a month, by its number. */
export function monthStart(number: number): number {
  // A day near the middle of the month, then back to its first.
  const middle = START + Math.round(number * USUAL_MONTH + 14) * DAY;
  return middle - (toHijri(middle).day - 1) * DAY;
}
export const monthLength = (number: number) => Math.round((monthStart(number + 1) - monthStart(number)) / DAY);

export const toGregorian = (date: HijriDate) => monthStart(monthNumber(date)) + (date.day - 1) * DAY;
