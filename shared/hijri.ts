// The Hijri calendar, by any of the ways of working it out in advance. Days here are the start of that day in UTC, in
// milliseconds, so no time zone or change of clocks can move one.
import { hijriMonths } from "./hijriMonths";

export const DAY = 86_400_000;
/** The years Umm al-Qura is published for. */
export const FIRST_YEAR = 1300;
export const LAST_YEAR = 1600;

/** How the months are worked out: Saudi Arabia's published calendar, two rules on where the new moon could be seen, or a fixed pattern. */
export const METHODS = ["ummAlQura", "global", "southeastAsia", "pattern"] as const;
export type Method = (typeof METHODS)[number];

export interface HijriDate { year: number; month: number; day: number }

/** Counts months from the first year, so that they can be added and compared. */
export const monthNumber = ({ year, month }: Omit<HijriDate, "day">) => (year - FIRST_YEAR) * 12 + month - 1;
export const monthAt = (number: number) => ({ year: FIRST_YEAR + Math.floor(number / 12), month: (number % 12) + 1 });
export const LAST_MONTH = monthNumber({ year: LAST_YEAR, month: 12 });

const START = Date.UTC(1882, 10, 12);
const USUAL_MONTH = 29.530588;

// Only numbers come from the device: some Android phones have no Hijri names, and write the seventh month as July and the era as BC.
const dayInMonth = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", timeZone: "UTC" });
function published(number: number): number {
  // A day near the middle of the month, then back to its first.
  const middle = START + Math.round(number * USUAL_MONTH + 14) * DAY;
  return middle - (parseInt(dayInMonth.format(middle), 10) - 1) * DAY;
}

function unpack({ first, long }: { first: string; long: string }) {
  const starts = [Date.parse(first)];
  for (const four of long) for (const bit of [8, 4, 2, 1]) starts.push(starts.at(-1)! + (parseInt(four, 16) & bit ? 30 : 29) * DAY);
  return (number: number) => starts[number]!;
}

/** Months of 30 and 29 days in turn, with a day added to the last month in 11 years of every 30. */
function pattern(number: number): number {
  const { year, month } = monthAt(number);
  return Date.UTC(622, 6, 19) + ((year - 1) * 354 + Math.floor((3 + 11 * year) / 30) + Math.ceil(29.5 * (month - 1))) * DAY;
}

const starts: Record<Method, (number: number) => number> = { ummAlQura: published, global: unpack(hijriMonths.global), southeastAsia: unpack(hijriMonths.southeastAsia), pattern };

/** The first day of a month, by its number. */
export const monthStart = (number: number, method: Method) => starts[method](number);
export const monthLength = (number: number, method: Method) => Math.round((monthStart(number + 1, method) - monthStart(number, method)) / DAY);

export const toGregorian = (date: HijriDate, method: Method) => monthStart(monthNumber(date), method) + (date.day - 1) * DAY;
export function toHijri(day: number, method: Method): HijriDate {
  let number = Math.floor((day - START) / DAY / USUAL_MONTH) + 1; // At most a month too late.
  while (monthStart(number, method) > day) number--;
  return { ...monthAt(number), day: Math.round((day - monthStart(number, method)) / DAY) + 1 };
}
