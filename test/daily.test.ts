import { describe, expect, it, vi } from "vitest";
import { heading, northOffset } from "../web/src/compass";
import { type Choice, qiblaFrom, timesFor } from "../web/src/prayer";
import { counted, type Tasbih, undone } from "../web/src/tasbih";

// The app's code looks in the browser's storage as it loads, and there is none here.
vi.hoisted(() => { Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } }); });

const MECCA = { name: "Mecca", latitude: 21.43, longitude: 39.83 };
const EDMONTON = { name: "Edmonton", latitude: 53.55, longitude: -113.47 };
const LAGOS = { name: "Lagos", latitude: 6.45, longitude: 3.39 };
const usual: Choice = { method: "MuslimWorldLeague", laterAsr: false };

describe("tasbih", () => {
  const start: Tasbih = { phrase: "a", target: 3, count: 0, rounds: 0, total: 0, vibrate: false, days: {} };
  const noon = new Date(2026, 11, 25, 12);
  const tap = (state: Tasbih, times: number, now = noon) => Array.from({ length: times }).reduce<Tasbih>((one) => counted(one, now), state);

  it("counts to the target, then begins another round, adding everything to the day", () => {
    expect(tap(start, 3)).toMatchObject({ count: 3, rounds: 1, days: { "2026-12-25": { a: 3 } } });
    expect(tap(start, 4)).toMatchObject({ count: 1, rounds: 1, days: { "2026-12-25": { a: 4 } } });
  });

  it("takes back one tap, and the round it finished", () => {
    expect(undone(tap(start, 3), noon)).toMatchObject({ count: 2, rounds: 0, days: { "2026-12-25": { a: 2 } } });
    expect(undone(start, noon)).toEqual(start);
  });

  it("keeps the last 30 days, each counted apart", () => {
    let state = start;
    for (let day = 1; day <= 40; day++) state = tap(state, 1, new Date(2026, 0, day, 12));
    expect(Object.keys(state.days)).toHaveLength(30);
    expect(Object.keys(state.days).at(-1)).toBe("2026-02-09");
  });
});

describe("prayer times", () => {
  it("come in order, all year, from the equator to the far north", () => {
    for (const place of [MECCA, EDMONTON, LAGOS, { name: "Oslo", latitude: 59.91, longitude: 10.75 }]) {
      for (let month = 0; month < 12; month++) {
        const times = timesFor(place, new Date(2026, month, 21), usual).map(({ at }) => at.getTime());
        expect(times).toHaveLength(6);
        expect(times).toEqual([...times].sort((a, b) => a - b));
      }
    }
  });

  it("put dhuhr just after the sun is highest, and maghrib at sunset", () => {
    const at = Object.fromEntries(timesFor(MECCA, new Date(2026, 11, 25), usual).map(({ name, at }) => [name, at.getTime()]));
    // Worked out separately: the sun is highest over Mecca at 09:21 UTC that day, and it is up for 10 hours 48 minutes.
    expect(Math.abs(at.dhuhr! - Date.UTC(2026, 11, 25, 9, 21))).toBeLessThan(3 * 60_000);
    expect(Math.abs(at.maghrib! - at.sunrise! - 648 * 60_000)).toBeLessThan(5 * 60_000);
  });

  it("move asr later for Hanafi", () => {
    const asr = (choice: Choice) => timesFor(LAGOS, new Date(2026, 11, 25), choice)[3]!.at.getTime();
    expect(asr({ ...usual, laterAsr: true }) - asr(usual)).toBeGreaterThan(30 * 60_000);
  });

  it("are left out where the sun doesn't rise", () => {
    expect(timesFor({ name: "Tromsø", latitude: 69.65, longitude: 18.96 }, new Date(2026, 11, 25), usual)).toEqual([]);
  });
});

describe("qibla", () => {
  it("matches the great-circle direction to the Kaaba", () => {
    const rad = Math.PI / 180;
    for (const { latitude, longitude, name } of [EDMONTON, LAGOS]) {
      const [a, b, gap] = [latitude * rad, 21.4225 * rad, (39.8262 - longitude) * rad];
      const expected = (Math.atan2(Math.sin(gap) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(gap)) / rad + 360) % 360;
      expect(Math.abs(qiblaFrom({ name, latitude, longitude }) - expected)).toBeLessThan(0.2);
    }
  });

  it("reads both kinds of phone compass, and nothing else", () => {
    expect(heading({ webkitCompassHeading: 90, absolute: false, alpha: 12 })).toBe(90);
    expect(heading({ webkitCompassHeading: -1, absolute: false, alpha: 12 })).toBeNull();
    expect(heading({ absolute: true, alpha: 270 })).toBe(90);
    expect(heading({ absolute: false, alpha: 270 })).toBeNull();
  });

  it("corrects for magnetic north, which is well east of true north in Edmonton", async () => {
    expect(await northOffset(53.55, -113.47)).toBeGreaterThan(11);
    expect(await northOffset(53.55, -113.47)).toBeLessThan(16);
    expect(Math.abs(await northOffset(6.45, 3.39))).toBeLessThan(3);
  });
});
