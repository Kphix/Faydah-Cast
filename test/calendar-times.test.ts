import { describe, expect, it } from "vitest";
import { addDays, blocksFor, dayOf, fit, isFriday, minuteOf, momentOf, outsideInYear, type Plan, type Slot, startsBetween, usualPrayers, type Wanted, windowsOn } from "../shared/prayer";

const TORONTO = { latitude: 43.7, longitude: -79.4, timeZone: "America/Toronto" };
const PLACES = [TORONTO, { latitude: 53.5, longitude: -113.5, timeZone: "America/Edmonton" }, { latitude: 6.5, longitude: 3.4, timeZone: "Africa/Lagos" }, { latitude: 51.5, longitude: -0.1, timeZone: "Europe/London" }, { latitude: -36.8, longitude: 174.8, timeZone: "Pacific/Auckland" }, { latitude: 21.3, longitude: -157.9, timeZone: "Pacific/Honolulu" }];
const plan = (prayers: Partial<Record<Slot, Partial<Wanted>>> = {}, place = TORONTO): Plan => {
  const all = usualPrayers();
  for (const [slot, part] of Object.entries(prayers)) Object.assign(all[slot as Slot], part);
  return { ...place, where: "Here", method: "MuslimWorldLeague", laterAsr: false, shows: "name", prayers: all };
};
const at = (day: string, hour: number, minute = 0, zone = TORONTO.timeZone) => momentOf(day, hour * 60 + minute, zone);

describe("clocks", () => {
  it("turn a time on the wall into a moment, across clock changes", () => {
    expect(new Date(at("2026-12-28", 13)).toISOString()).toBe("2026-12-28T18:00:00.000Z");
    expect(new Date(at("2026-07-01", 13)).toISOString()).toBe("2026-07-01T17:00:00.000Z");
    // Clocks went forward at 2 that morning.
    expect(new Date(at("2026-03-29", 13, 0, "Europe/London")).toISOString()).toBe("2026-03-29T12:00:00.000Z");
    expect(new Date(at("2026-03-28", 13, 0, "Europe/London")).toISOString()).toBe("2026-03-28T13:00:00.000Z");
    expect(dayOf(at("2026-12-28", 23, 59), TORONTO.timeZone)).toBe("2026-12-28");
    expect(minuteOf(at("2026-12-28", 13, 7), TORONTO.timeZone)).toBe(787);
  });
});

describe("the allowed time", () => {
  it("belongs to the right day everywhere, and follows the prayers in order all year", () => {
    for (const place of PLACES) {
      for (let day = "2026-01-01"; day < "2027-01-01"; day = addDays(day, 5)) {
        const w = windowsOn(plan({}, place), day)!;
        expect([day, dayOf(w.dhuhr.opens, place.timeZone)]).toEqual([day, day]);
        expect(minuteOf(w.dhuhr.opens, place.timeZone)).toBeGreaterThan(11 * 60);
        expect(minuteOf(w.dhuhr.opens, place.timeZone)).toBeLessThan(14 * 60);
        for (const { opens, closes } of Object.values(w)) expect(closes - opens).toBeGreaterThan(30 * 60_000);
        expect(w.dhuhr.closes).toBe(w.asr.opens);
      }
    }
  });
  it("is empty where the sun doesn't rise", () => {
    expect(windowsOn({ ...plan(), latitude: 69.65, longitude: 18.96 }, "2026-12-25")).toBeNull();
    expect(blocksFor({ ...plan(), latitude: 69.65, longitude: 18.96 }, [], "2026-12-20", 5)).toEqual([]);
  });
});

describe("blocks", () => {
  it("stay inside the allowed time on every day of the year, whatever time was asked for", () => {
    for (const place of PLACES) {
      for (const minute of [null, 0, 15, 720, 795, 900, 1050, 1439]) {
        const all = Object.fromEntries((["fajr", "dhuhr", "jumuah", "asr", "maghrib", "isha"] as Slot[]).map((slot) => [slot, { on: true, minute, length: 15 }]));
        const blocks = blocksFor(plan(all, place), [], "2026-01-01", 365);
        expect(blocks).toHaveLength(365 * 5);
        expect(blocks.filter(({ startsAt, endsAt, opens, closes }) => startsAt < opens || endsAt > closes || endsAt - startsAt !== 15 * 60_000)).toEqual([]);
      }
    }
  });

  it("keep the usual time while the sun allows it, and move only as far as needed when it doesn't", () => {
    // 12:45 is inside Dhuhr in winter. In summer the clocks go forward, and Dhuhr begins after 1:15.
    const usual = plan({ dhuhr: { minute: 12 * 60 + 45 }, asr: { on: false } });
    const [winter, summer] = [blocksFor(usual, [], "2027-01-04", 1)[0]!, blocksFor(usual, [], "2027-07-05", 1)[0]!];
    expect(winter).toMatchObject({ startsAt: at("2027-01-04", 12, 45), outside: null });
    expect(summer.outside).toBe("early");
    expect(summer.startsAt - summer.opens).toBeGreaterThanOrEqual(0);
    expect(summer.startsAt - summer.opens).toBeLessThan(5 * 60_000);
    const spans = outsideInYear(usual, "dhuhr", "2027-01-04");
    expect(spans.length).toBeGreaterThan(0);
    expect(spans.some(({ from, to }) => from <= "2027-07-05" && to >= "2027-07-05")).toBe(true);
    expect(spans.some(({ from, to }) => from <= "2027-01-20" && to >= "2027-01-20")).toBe(false);
  });

  it("take a day's own time, keep it allowed, and can leave a day out", () => {
    const [day, next] = ["2026-12-28", "2026-12-29"];
    const blocks = blocksFor(plan({ asr: { on: false } }), [
      { day, slot: "dhuhr", startsAt: at(day, 23), length: 20 }, { day: next, slot: "dhuhr", startsAt: null, length: 15 },
    ], day, 3);
    expect(blocks[0]).toMatchObject({ isChanged: true, isSkipped: false });
    expect(blocks[0]!.endsAt).toBeLessThanOrEqual(blocks[0]!.closes);
    expect(blocks[0]!.endsAt - blocks[0]!.startsAt).toBe(20 * 60_000);
    expect(blocks[1]!.isSkipped).toBe(true);
    expect(blocks[2]).toMatchObject({ isChanged: false, isSkipped: false });
  });

  it("put Jumu'ah in place of Dhuhr on Fridays only", () => {
    const blocks = blocksFor(plan({ jumuah: { on: true, minute: 780, length: 60 }, asr: { on: false } }), [], "2027-01-01", 7);
    expect(isFriday("2027-01-01")).toBe(true);
    expect(blocks.map(({ slot }) => slot)).toEqual(["jumuah", ...Array(6).fill("dhuhr")]);
    expect(blocksFor(plan({ jumuah: { on: true }, dhuhr: { on: false }, asr: { on: false } }), [], "2027-01-01", 14)).toHaveLength(2);
  });

  it("move Dhuhr's end with the later Asr", () => {
    const [early, late] = [windowsOn(plan(), "2026-12-28")!, windowsOn({ ...plan(), laterAsr: true }, "2026-12-28")!];
    expect(late.dhuhr.closes).toBeGreaterThan(early.dhuhr.closes);
  });

  it("shorten a prayer rather than run past the end of a very short time", () => {
    const window = { opens: at("2026-12-28", 12), closes: at("2026-12-28", 12, 10) };
    expect(startsBetween(window, 30)).toEqual({ first: window.opens, last: window.opens });
    expect(fit(window, 0, 30)).toEqual({ startsAt: window.opens, endsAt: window.closes });
  });
});
