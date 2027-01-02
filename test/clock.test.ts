import { afterEach, describe, expect, it } from "vitest";
import { isOutdated, type Offsets, offsetsFrom, ownWall, type ServerClock, trust, wall } from "../shared/clock";
import { momentOf } from "../shared/prayer";
import { call } from "./helpers";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-30T19:00:00Z");
const shown = (at: number, zone: string) => new Date(wall(at, zone)).toISOString().slice(0, 16);
/** The place's real offsets, under the name of a zone whose rules are what Alberta's were before 2026. */
const oldPhone = (): Offsets => ({ ...offsetsFrom(NOW, "America/Edmonton"), zone: "America/Denver" });
afterEach(() => trust(null));

describe("the right time in a place", () => {
  it("knows Alberta no longer changes its clocks", () => {
    expect(offsetsFrom(NOW, "America/Edmonton").steps.map(({ minutes }) => minutes)).toEqual([-360]);
  });
  it("finds the minute clocks change", () => {
    const { steps } = offsetsFrom(NOW, "America/New_York");
    expect(steps.slice(1)).toEqual([
      { from: Date.parse("2027-03-14T07:00:00Z"), minutes: -240 },
      { from: Date.parse("2027-11-07T06:00:00Z"), minutes: -300 },
    ]);
  });
  it("agrees with this computer's rules everywhere it is given", () => {
    for (const zone of ["America/New_York", "Europe/London", "Asia/Kolkata", "Africa/Casablanca", "UTC"]) {
      const offsets = offsetsFrom(NOW, zone);
      for (let at = NOW; at < offsets.until; at += 11 * 3_600_000) {
        trust(offsets);
        expect(wall(at, zone)).toBe(ownWall(at, zone));
        expect(isOutdated(at, zone)).toBe(false);
      }
    }
  });
  it("corrects a phone with old rules, and only until its rules are right again", () => {
    expect(shown(NOW, "America/Denver")).toBe("2026-12-30T12:00");
    trust(oldPhone());
    expect(shown(NOW, "America/Denver")).toBe("2026-12-30T13:00");
    expect(isOutdated(NOW, "America/Denver")).toBe(true);
    expect(isOutdated(Date.parse("2027-06-01T12:00:00Z"), "America/Denver")).toBe(false);
    expect(momentOf("2026-12-30", 13 * 60, "America/Denver")).toBe(NOW);
    expect(shown(NOW, "America/Vancouver")).toBe(new Date(ownWall(NOW, "America/Vancouver")).toISOString().slice(0, 16));
    expect(isOutdated(NOW + 400 * DAY, "America/Denver")).toBe(false);
  });
});

describe("GET /api/clock", () => {
  it("answers without signing in", async () => {
    const response = await call("/api/clock?zone=America/Edmonton");
    expect(response.status).toBe(200);
    const { now, zone, steps, until } = await response.json<ServerClock>();
    expect(Math.abs(now - Date.now())).toBeLessThan(5000);
    expect(zone).toBe("America/Edmonton");
    expect(steps[0]!.minutes).toBe(-360);
    expect(until).toBeGreaterThan(now + 365 * DAY);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("refuses a place it doesn't know, so the phone keeps its own rules", async () => {
    expect((await call("/api/clock?zone=Mars/Base")).status).toBe(400);
    expect((await call("/api/clock")).status).toBe(400);
    expect((await call("/api/clock?zone=UTC")).status).toBe(200);
  });
});
