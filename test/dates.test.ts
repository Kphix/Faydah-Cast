import { expect, it } from "vitest";
import { DAY, FIRST_YEAR, LAST_MONTH, LAST_YEAR, type Method, METHODS, monthAt, monthLength, monthNumber, monthStart, toGregorian, toHijri } from "../shared/hijri";
import { fullDay, hijri } from "../web/src/format";
import { ageOn, comingDays, dateOf, dayOf } from "../web/src/hijri";

it("writes the day in full, with the year", () => {
  expect(fullDay(new Date(2026, 11, 25, 12))).toBe("Friday, 25 December 2026");
});

it("writes the Hijri date with its own month names", () => {
  expect(hijri(Date.UTC(2026, 11, 25), "ummAlQura")).toBe("16 Rajab 1448 AH");
  expect(hijri(Date.UTC(2026, 1, 18), "ummAlQura")).toBe("1 Ramadan 1447 AH");
  expect(hijri(Date.UTC(2025, 2, 30), "ummAlQura")).toBe("1 Shawwal 1446 AH");
});

it("starts each month on the published day", () => {
  // Umm al-Qura for 1420 AH is from Utrecht University's table, and for 1448 AH from makkahlive.net. The two moon rules are from
  // Prof. Thomas Djamaluddin's table for 1448 AH (tdjamaluddin.wordpress.com, 19 June 2026).
  const published: [Method, number, string[]][] = [
    ["ummAlQura", 1420, ["1999-04-17", "1999-05-16", "1999-06-15", "1999-07-14", "1999-08-12", "1999-09-11", "1999-10-10", "1999-11-09", "1999-12-09", "2000-01-08", "2000-02-07", "2000-03-07"]],
    ["ummAlQura", 1448, ["2026-06-16", "2026-07-15", "2026-08-14", "2026-09-12", "2026-10-12", "2026-11-11", "2026-12-10", "2027-01-09", "2027-02-08", "2027-03-09", "2027-04-08", "2027-05-07"]],
    ["global", 1448, ["2026-06-16", "2026-07-15", "2026-08-14", "2026-09-12", "2026-10-12", "2026-11-10", "2026-12-10", "2027-01-09", "2027-02-08", "2027-03-09", "2027-04-08", "2027-05-07"]],
    ["southeastAsia", 1448, ["2026-06-16", "2026-07-16", "2026-08-14", "2026-09-13", "2026-10-12", "2026-11-11", "2026-12-10", "2027-01-09", "2027-02-08", "2027-03-10", "2027-04-08", "2027-05-08"]],
  ];
  for (const [method, year, starts] of published) {
    expect(starts.map((_, i) => new Date(toGregorian({ year, month: i + 1, day: 1 }, method)).toISOString().slice(0, 10))).toEqual(starts);
  }
});

it("follows both councils where they differed in 2026", () => {
  const start = (month: number, method: Method) => new Date(toGregorian({ year: 1447, month, day: 1 }, method)).toISOString().slice(0, 10);
  // Muhammadiyah in Indonesia follows the world rule, and Indonesia's government the MABIMS one.
  expect([start(9, "global"), start(10, "global")]).toEqual(["2026-02-18", "2026-03-20"]);
  expect([start(9, "southeastAsia"), start(10, "southeastAsia")]).toEqual(["2026-02-19", "2026-03-21"]);
});

it("keeps the fixed pattern the same as the device's own", () => {
  const device = new Intl.DateTimeFormat("en-u-ca-islamic-civil-nu-latn", { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
  for (let number = 0; number <= LAST_MONTH; number++) {
    const { year, month } = monthAt(number);
    expect(device.format(monthStart(number, "pattern"))).toContain(`${month}/1/${year}`);
  }
});

it.each(METHODS)("converts every month there and back by %s, with none too long or missing", (method) => {
  if (method === "ummAlQura") expect(monthStart(0, method)).toBe(Date.UTC(1882, 10, 12));
  for (let number = 0; number <= LAST_MONTH; number++) {
    const [first, length] = [monthStart(number, method), monthLength(number, method)];
    if (length !== 29 && length !== 30) throw new Error(`Month ${number} has ${length} days`);
    expect(toHijri(first, method)).toEqual({ ...monthAt(number), day: 1 });
    expect(toHijri(first + (length - 1) * DAY, method)).toEqual({ ...monthAt(number), day: length });
  }
  expect(monthAt(0)).toEqual({ year: FIRST_YEAR, month: 1 });
  expect(monthNumber({ year: LAST_YEAR, month: 12 })).toBe(LAST_MONTH);
});

it("keeps the day the same, whatever the time or the clocks", () => {
  for (const at of [new Date(2026, 2, 8, 0, 1), new Date(2026, 2, 8, 23, 59), new Date(2026, 10, 1, 1, 30), new Date(1890, 0, 1)]) {
    expect(dayOf(dateOf(dayOf(at)))).toBe(dayOf(at));
    expect(dateOf(dayOf(at)).getDate()).toBe(at.getDate());
  }
});

it("counts down to the next special day, moved to match the local moon", () => {
  const today = Date.UTC(2026, 11, 27);
  expect(comingDays(today, 0, "ummAlQura").map(({ name, day }) => [name, new Date(day).toISOString().slice(0, 10)])).toEqual([
    ["First day of Ramadan", "2027-02-08"], ["Eid al-Fitr", "2027-03-09"], ["Day of Arafah", "2027-05-15"], ["Eid al-Adha", "2027-05-16"], ["Islamic New Year", "2027-06-06"], ["Ashura", "2027-06-15"],
  ]);
  expect(comingDays(today, -1, "ummAlQura")[0]!.day).toBe(Date.UTC(2027, 1, 9)); // A day behind, so Ramadan is a day later.
  expect(comingDays(Date.UTC(2027, 1, 8), 0, "ummAlQura")[0]).toMatchObject({ name: "First day of Ramadan", day: Date.UTC(2027, 1, 8) });
});

it("counts an age in both calendars", () => {
  const today = Date.UTC(2026, 11, 30); // 21 Rajab 1448.
  const age = (...born: [number, number, number]) => ageOn(Date.UTC(...born), today, 0, "ummAlQura");
  expect(age(1986, 11, 30)).toMatchObject({ years: 41, gregorianYears: 40, monthsAhead: 15 });
  expect(age(1996, 11, 30)).toMatchObject({ years: 30, gregorianYears: 30, monthsAhead: 11 });
  expect(ageOn(today, today, 0, "ummAlQura")).toMatchObject({ years: 0, gregorianYears: 0, monthsAhead: 0 });
});

it("turns a year older on the Hijri birthday, not the day before", () => {
  const born = toGregorian({ year: 1410, month: 7, day: 21 }, "ummAlQura");
  const birthday = toGregorian({ year: 1448, month: 7, day: 21 }, "ummAlQura");
  expect(ageOn(born, birthday - DAY, 0, "ummAlQura")).toMatchObject({ years: 37, next: birthday });
  expect(ageOn(born, birthday, 0, "ummAlQura")).toMatchObject({ years: 38, next: toGregorian({ year: 1449, month: 7, day: 21 }, "ummAlQura") });
});
