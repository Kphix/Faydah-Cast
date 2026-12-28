import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALERTED, type Alerts, nextAlert, type Ring } from "../shared/prayer";
import type { PrayerAlerts } from "../shared/types";
import { sendPrayerAlerts } from "../src/prayerAlerts";
import * as push from "../src/push";
import { call, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

const MINUTE = 60_000;
const NOW = Date.parse("2026-12-28T12:00:00Z"); // Seven on Monday morning in Toronto, after Fajr.
const all = (ring: Ring) => Object.fromEntries(ALERTED.map((name) => [name, ring])) as Alerts["rings"];
const settings = (more: Partial<Alerts> = {}): Alerts => ({ latitude: 43.6532, longitude: -79.3832, where: "Toronto, Canada", timeZone: "America/Toronto", method: "NorthAmerica", laterAsr: false, adhan: "", rings: all("beep"), ...more });
const send = (path: string, method: string, cookie: string, body?: unknown) => call(`/api${path}`, { method, cookie, body });
const read = async (cookie: string) => (await call("/api/prayer-alerts", { cookie })).json<PrayerAlerts>();
let sent: push.Notice[];
let ada: string;

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  sent = [];
  vi.spyOn(push, "sendTo").mockImplementation(async (_env, _phone, notice) => void sent.push(notice));
  ada = await signIn("ada@example.com");
  const given = await send("/admin/access", "POST", await signIn(OWNER, { finish: false }), { emails: ["ada@example.com"], tier: "member", expiresAt: null, groupIds: [], episodeIds: [] });
  expect(given.status).toBeLessThan(300);
  expect((await send("/phones", "POST", ada, { endpoint: "https://fcm.googleapis.com/ada", ...PHONE_KEYS, timeZone: "America/Toronto" })).status).toBe(200);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** Runs the minute job at that time. */
const run = (at: number, most = 12) => { vi.setSystemTime(at); return sendPrayerAlerts(env, at, most); };

describe("the next alert", () => {
  it("goes through the day, skips what is off, and carries on tomorrow", () => {
    const names: string[] = [];
    let at = NOW;
    for (let i = 0; i < 4; i++) {
      const next = nextAlert(settings({ rings: { ...all("adhan"), asr: "off" } }), at)!;
      expect(next.at).toBeGreaterThan(at);
      names.push(next.name);
      at = next.at;
    }
    expect(names).toEqual(["dhuhr", "maghrib", "isha", "fajr"]);
  });
  it("finds an Isha that comes after midnight", () => {
    const oslo = settings({ latitude: 59.9, longitude: 10.7, timeZone: "Europe/Oslo", method: "MuslimWorldLeague", rings: { ...all("off"), isha: "beep" } });
    const first = nextAlert(oslo, Date.parse("2026-05-05T12:00:00Z"))!;
    expect(nextAlert(oslo, first.at - MINUTE)).toEqual(first);
  });
  it("waits where the sun doesn't rise", () => {
    expect(nextAlert(settings({ latitude: 69.6, longitude: 19, timeZone: "Europe/Oslo" }), NOW)).toBeNull();
  });
});

describe("adhan alerts", () => {
  it("are for members, and keep a rounded place", async () => {
    const grace = await signIn("grace@example.com");
    expect((await send("/prayer-alerts", "PUT", grace, settings())).status).toBe(402);
    expect(await read(grace)).toEqual({ open: false, alerts: null });
    expect((await send("/prayer-alerts", "PUT", ada, settings())).status).toBe(200);
    expect((await read(ada)).alerts).toMatchObject({ latitude: 43.7, longitude: -79.4, rings: all("beep") });
    expect((await send("/prayer-alerts", "PUT", ada, settings({ rings: all("off") }))).status).toBe(400);
    expect((await send("/prayer-alerts", "PUT", ada, settings({ rings: { ...all("beep"), asr: "loud" as Ring } }))).status).toBe(400);
  });

  it("come once when each prayer begins, silent if they asked", async () => {
    await send("/prayer-alerts", "PUT", ada, settings({ rings: { ...all("adhan"), asr: "muted" } }));
    const mine = (await read(ada)).alerts!;
    const dhuhr = nextAlert(mine, NOW)!;
    await run(dhuhr.at - MINUTE);
    expect(sent).toEqual([]);
    expect(await run(dhuhr.at)).toBe(1);
    await run(dhuhr.at + MINUTE);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: "It's time for Dhuhr", body: expect.stringMatching(/^12:2\d\sPM$/), path: `/daily/prayer?alert=dhuhr&at=${dhuhr.at}`, ring: "adhan", silent: false });
    await run(nextAlert(mine, dhuhr.at)!.at);
    expect(sent[1]).toMatchObject({ title: "It's time for Asr", silent: true });
  });

  it("skip a prayer that is well past, and carry on with the next", async () => {
    await send("/prayer-alerts", "PUT", ada, settings());
    const mine = (await read(ada)).alerts!;
    const dhuhr = nextAlert(mine, NOW)!;
    await run(dhuhr.at + 16 * MINUTE);
    expect(sent).toEqual([]);
    await run(nextAlert(mine, dhuhr.at)!.at);
    expect(sent).toHaveLength(1);
  });

  it("stop when muted, turned off, or the membership ends", async () => {
    await send("/prayer-alerts", "PUT", ada, settings());
    const mine = (await read(ada)).alerts!;
    const times = [nextAlert(mine, NOW)!];
    while (times.length < 3) times.push(nextAlert(mine, times.at(-1)!.at)!);
    await send("/me/muted", "PUT", ada, { muted: true });
    await run(times[0]!.at);
    await send("/me/muted", "PUT", ada, { muted: false });
    await run(times[0]!.at + 20 * MINUTE);
    await env.MAIN_DB.prepare("DELETE FROM grants").run();
    await run(times[1]!.at);
    expect(sent).toEqual([]);
    expect(await read(ada)).toMatchObject({ open: false, alerts: { where: "Toronto, Canada" } });
    expect((await send("/prayer-alerts", "DELETE", ada)).status).toBe(200);
    expect(await env.MAIN_DB.prepare("SELECT COUNT(*) AS n FROM prayer_alerts").first()).toEqual({ n: 0 });
  });

  it("go with the account", async () => {
    await send("/prayer-alerts", "PUT", ada, settings());
    expect((await send("/me", "DELETE", ada)).status).toBe(200);
    expect(await env.MAIN_DB.prepare("SELECT COUNT(*) AS n FROM prayer_alerts").first()).toEqual({ n: 0 });
  });
});
