import { describe, expect, it } from "vitest";
import { METHODS } from "../shared/hijri";
import { addDays } from "../shared/prayer";
import {
  dayTotals, EMPTY, fastStatus, fastWindow, fastsOwed, type Kind, PRAYERS, type Prayer, ramadanOf, ramadanYear, readTracker, solatOwed, solatStatus, type Spell, spellProblem, spellsOn, startOf, streaks, type Tracker, windowsFor,
} from "../shared/tracker";

// The tests' clock is in UTC, so the place is one where that is the time on the wall.
const HERE = { latitude: 5.6, longitude: -0.2 };
const CHOICE = { method: "MuslimWorldLeague", laterAsr: false } as const;
const windows = (day: string) => windowsFor(day, HERE, CHOICE);
const LATER = Date.parse("2027-01-01");
const spell = (start: string, end: string | null, kind: Kind = "menses"): Spell => ({ id: start, kind, start: Date.parse(`${start}Z`), end: end === null ? null : Date.parse(`${end}Z`), note: "" });
const all = Object.fromEntries(PRAYERS.map((prayer) => [prayer, "prayed"])) as Record<Prayer, "prayed">;
const with_ = (part: Partial<Tracker>): Tracker => ({ ...EMPTY, menses: true, ...part });
const statuses = (state: Tracker, day: string, now = LATER) => PRAYERS.map((prayer) => solatStatus(state, day, prayer, windows(day)[prayer], now));
const days = (from: string, to: string) => { const found = []; for (let day = from; day <= to; day = addDays(day, 1)) found.push(day); return found; };

describe("solat", () => {
  it("can't be marked before it begins, and stays open after", () => {
    expect(statuses(EMPTY, "2026-12-10", Date.parse("2026-12-10T13:00Z"))).toEqual(["open", "open", "soon", "soon", "soon"]);
  });
  it("pauses only what menses cover from beginning to end, and leaves the rest to her", () => {
    // From the middle of the afternoon, after Dhuhr had begun and before Asr.
    const state = with_({ spells: [spell("2026-12-10T14:00", "2026-12-12T17:00")] });
    expect(statuses(state, "2026-12-10")).toEqual(["open", "partly", "paused", "paused", "paused"]);
    expect(statuses(state, "2026-12-11")).toEqual(Array(5).fill("paused"));
    // It ended before sunset, so the app asks about both afternoon prayers rather than deciding.
    expect(statuses(state, "2026-12-12")).toEqual(["paused", "partly", "partly", "open", "open"]);
  });
  it("keeps what she marked, even inside a spell", () => {
    const state = with_({ spells: [spell("2026-12-10T14:00", null)], solat: { "2026-12-10": { dhuhr: "prayed" }, "2026-12-11": { fajr: "missed" } } });
    expect(statuses(state, "2026-12-10")[1]).toBe("prayed");
    expect(statuses(state, "2026-12-11")[0]).toBe("missed");
  });
  it("never pauses for istihadah, or with menstruation mode off", () => {
    expect(statuses(with_({ spells: [spell("2026-12-10T00:00", "2026-12-14T00:00", "istihadah")] }), "2026-12-11")).toEqual(Array(5).fill("open"));
    expect(statuses({ ...with_({ spells: [spell("2026-12-10T00:00", "2026-12-14T00:00")] }), menses: false }, "2026-12-11")).toEqual(Array(5).fill("open"));
  });
  it("without a place, pauses only whole days", () => {
    const state = with_({ spells: [spell("2026-12-10T14:00", "2026-12-12T17:00")] });
    const on = (day: string) => solatStatus(state, day, "asr", windowsFor(day, null, CHOICE).asr, LATER);
    expect([on("2026-12-10"), on("2026-12-11"), on("2026-12-12")]).toEqual(["partly", "paused", "partly"]);
  });
  it("lists what is still to make up", () => {
    const state = with_({ solat: { "2026-12-11": { asr: "missed" }, "2026-12-10": { isha: "missed", fajr: "madeUp" } } });
    expect(solatOwed(state)).toEqual([{ day: "2026-12-10", prayer: "isha" }, { day: "2026-12-11", prayer: "asr" }]);
  });
});

describe("streaks", () => {
  const prayedOn = (...on: string[]) => Object.fromEntries(on.map((day) => [day, all]));
  it("count full days, and wait for today", () => {
    const state = with_({ solat: { ...prayedOn(...days("2026-12-01", "2026-12-05")), "2026-12-06": { fajr: "prayed" } } });
    expect(streaks(state, "2026-12-06", windows)).toEqual({ now: 5, best: 5 });
    expect(streaks(state, "2026-12-07", windows)).toEqual({ now: 0, best: 5 });
  });
  it("carry on across menses", () => {
    const state = with_({
      spells: [spell("2026-12-04T14:00", "2026-12-08T17:00")],
      solat: { ...prayedOn(...days("2026-12-01", "2026-12-03"), "2026-12-09"), "2026-12-04": { fajr: "prayed", dhuhr: "prayed" }, "2026-12-08": { maghrib: "prayed", isha: "late" } },
    });
    expect(streaks(state, "2026-12-09", windows)).toEqual({ now: 6, best: 6 });
    expect(dayTotals(state, "2026-12-06", () => windows("2026-12-06"))).toEqual({ prayed: 0, asked: 0 });
  });
  it("break on a missed solat, and mend when it is made up", () => {
    const solat = prayedOn(...days("2026-12-01", "2026-12-05"));
    expect(streaks(with_({ solat: { ...solat, "2026-12-03": { ...all, asr: "missed" } } }), "2026-12-05", windows)).toEqual({ now: 2, best: 2 });
    expect(streaks(with_({ solat: { ...solat, "2026-12-03": { ...all, asr: "madeUp" } } }), "2026-12-05", windows)).toEqual({ now: 5, best: 5 });
  });
});

describe("spells", () => {
  const state = with_({ spells: [spell("2026-12-10T14:00", "2026-12-12T17:00")] });
  it("can stop and start again, but not overlap or be in the future", () => {
    const check = (one: Spell) => spellProblem(state, one, Date.parse("2026-12-20Z"));
    expect(check(spell("2026-12-14T08:00", null))).toBeNull();
    expect(check(spell("2026-12-12T17:00", null, "istihadah"))).toBeNull();
    expect(check(spell("2026-12-11T08:00", null))).toBe("overlaps");
    expect(check(spell("2026-12-09T08:00", null))).toBe("overlaps");
    expect(check(spell("2026-12-19T08:00", "2026-12-19T07:00"))).toBe("backwards");
    expect(check(spell("2026-12-21T08:00", null))).toBe("future");
    expect(check({ ...state.spells[0]!, end: Date.parse("2026-12-13Z") })).toBeNull();
  });
  it("show the day each began and ended", () => {
    expect(days("2026-12-09", "2026-12-13").map((day) => { const { kind, starts, ends } = spellsOn(state, day, LATER); return `${kind} ${starts} ${ends}`; }))
      .toEqual(["null false false", "menses true false", "menses false false", "menses false true", "null false false"]);
    expect(spellsOn(with_({ spells: [spell("2026-12-10T14:00", null)] }), "2026-12-25", Date.parse("2026-12-12Z")).kind).toBeNull();
  });
});

describe("fasting", () => {
  it("finds Ramadan, and takes the listener's own dates", () => {
    expect(ramadanOf(EMPTY, 1447, "ummAlQura", 0)).toEqual({ first: "2026-02-18", length: 30 });
    expect(ramadanOf(EMPTY, 1447, "ummAlQura", -1).first).toBe("2026-02-19");
    for (const method of METHODS) for (let year = 1440; year < 1475; year++) {
      const [{ first, length }, next] = [ramadanOf(EMPTY, year, method, 0), ramadanOf(EMPTY, year + 1, method, 0)];
      expect([29, 30]).toContain(length);
      expect([354, 355]).toContain((startOf(next.first) - startOf(first)) / 86_400_000);
    }
    expect(ramadanOf(with_({ ramadans: { 1447: { first: "2026-02-19", length: 29 } } }), 1447, "ummAlQura", 1)).toEqual({ first: "2026-02-19", length: 29 });
    expect([ramadanYear("2026-03-25", "ummAlQura"), ramadanYear("2026-05-01", "ummAlQura"), ramadanYear("2026-12-27", "ummAlQura")]).toEqual([1447, 1448, 1448]);
  });
  it("pauses for menses in the daytime, and owes only what she marked", () => {
    const state = with_({ spells: [spell("2026-02-20T14:00", "2026-02-22T21:00")], fasts: { "2026-02-20": "missed", "2026-02-19": "fasted" }, owedBefore: 3, repaid: ["2026-01-05"] });
    const on = (day: string) => fastStatus(state, day, fastWindow(day, HERE, CHOICE), LATER);
    expect(days("2026-02-19", "2026-02-23").map(on)).toEqual(["fasted", "missed", "paused", "paused", "open"]);
    expect(fastsOwed(state)).toEqual({ marked: ["2026-02-20"], before: 2 });
  });
});

describe("a saved copy", () => {
  it("comes back the same", () => {
    const state = with_({ solat: { "2026-12-10": { fajr: "late" } }, solatNotes: { "2026-12-10": "Woke late" }, spells: [spell("2026-12-10T14:00", null)], owedBefore: 4, ramadans: { 1447: { first: "2026-02-19", length: 29 } } });
    expect(readTracker(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
  it("leaves out what doesn't belong, and refuses other files", () => {
    expect(readTracker({ hello: 1 })).toBeNull();
    expect(readTracker("solat")).toBeNull();
    expect(readTracker({ solat: { "2026-12-10": { fajr: "x", asr: "late", lunch: "late" }, never: { fajr: "late" } }, spells: [null, { start: 5, end: 2, kind: "menses" }], owedBefore: -4, ramadans: { 1447: null } })).toEqual({ ...EMPTY, solat: { "2026-12-10": { asr: "late" } } });
  });
});
