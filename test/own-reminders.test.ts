import { afterEach, describe, expect, it, vi } from "vitest";
import { brand } from "../brand/brand";
import type { OwnReminders, PrayerPoint } from "../shared/types";
import { nextOn } from "../src/ownReminders";
import worker from "../src/index";
import { call, count, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

const NOON = Date.UTC(2027, 0, 20, 12); // A Wednesday.
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const DHIKR = "11111111-1111-4111-8111-111111111111";

let owner: string | null = null;
afterEach(() => { owner = null; vi.useRealTimers(); vi.restoreAllMocks(); });
const clock = (at: number) => vi.useFakeTimers({ now: at, toFake: ["Date"] });
const send = (path: string, cookie: string, body: unknown, method = "PUT") => call(`/api${path}`, { method, cookie, body });
const read = async <T>(path: string, cookie: string) => (await call(`/api${path}`, { cookie })).json<T>();
const run = (at: number) => { vi.setSystemTime(at); return worker.scheduled({ cron: "* * * * *", scheduledTime: at, noRetry() {} } as ScheduledController, env); };

/** Everyone who joins gets a phone, named after them. */
async function member(email: string, access = true): Promise<string> {
  const cookie = await signIn(email);
  if (access) await give(email);
  await send("/phones", cookie, { endpoint: `https://fcm.googleapis.com/${email.split("@")[0]}`, ...PHONE_KEYS, timeZone: "UTC" }, "POST");
  return cookie;
}
const give = async (email: string) => {
  owner ??= await signIn(OWNER);
  expect((await send("/admin/access", owner, { emails: [email], tier: brand.tiers[0]!.id, groupIds: [], episodeIds: [], expiresAt: null }, "POST")).status).toBeLessThan(300);
};
function delivery() {
  const reached: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (address) => { reached.push(String(address).split("/").pop()!); return new Response(null, { status: 201 }); });
  return reached;
}
const addPoint = async (cookie: string, message = "Ease for my mother") => (await (await send("/prayer-points", cookie, { message }, "POST")).json<{ id: string }>()).id;
const at = (hour: number, more = {}) => ({ minute: hour * 60, days: EVERY_DAY, timeZone: "UTC", ...more });

describe("their own reminders", () => {
  it("fall on the days they chose, through a change of clocks", () => {
    expect(nextOn(NOON, 13 * 60, EVERY_DAY, "UTC")).toBe(NOON + HOUR);
    expect(nextOn(NOON, 12 * 60, [3], "UTC")).toBe(NOON + 7 * DAY);
    expect(nextOn(NOON, 13 * 60, [5], "UTC")).toBe(NOON + 2 * DAY + HOUR);
    // Already Thursday in Tokyo at 1 AM.
    expect(nextOn(NOON, 60, [4], "Asia/Tokyo")).toBe(NOON + 4 * HOUR);
    // New York goes forward on Sunday 14 March 2027.
    expect(nextOn(Date.UTC(2027, 2, 13, 15), 7 * 60, [0], "America/New_York")).toBe(Date.UTC(2027, 2, 14, 11));
  });

  it("come at their time, once, and only on their days", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    const reached = delivery();
    const reply = await (await send(`/own-reminders/dhikr/${DHIKR}`, ada, at(13, { name: "Ayat al-Kursi", days: [3, 4] }))).json<OwnReminders>();
    expect(reply).toEqual({ open: { dhikr: true, point: true }, reminders: [{ kind: "dhikr", itemId: DHIKR, name: "Ayat al-Kursi", minute: 780, days: [3, 4] }] });
    await run(NOON + HOUR - 60_000);
    expect(reached).toEqual([]);
    await Promise.all([run(NOON + HOUR), run(NOON + HOUR)]);
    expect(reached).toEqual(["ada"]);
    await run(NOON + DAY + HOUR);
    await run(NOON + 2 * DAY + HOUR);
    expect(reached).toHaveLength(2);
    await run(NOON + 7 * DAY + 4 * HOUR); // Too late to be any use, so that day is skipped.
    expect(reached).toHaveLength(2);
    await send(`/own-reminders/dhikr/${DHIKR}`, ada, undefined, "DELETE");
    await run(NOON + 14 * DAY + HOUR);
    expect(reached).toHaveLength(2);
  });

  it("never put a prayer point's words in a notification", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    const id = await addPoint(ada, "Something very private");
    const reached = delivery();
    const said: string[] = [];
    const encode = TextEncoder.prototype.encode;
    vi.spyOn(TextEncoder.prototype, "encode").mockImplementation(function (this: TextEncoder, text?: string) { said.push(text ?? ""); return encode.call(this, text); });
    await send(`/own-reminders/point/${id}`, ada, at(13));
    await run(NOON + HOUR);
    expect(reached).toEqual(["ada"]);
    const notices = said.filter((text) => text.includes("web_push"));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain(`/daily/prayer-points?at=${id}`);
    expect(notices[0]).not.toContain("private");
  });

  it("follow them to another time zone", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    await send(`/own-reminders/dhikr/${DHIKR}`, ada, at(13, { name: "A dhikr" }));
    await send("/phones", ada, { endpoint: "https://fcm.googleapis.com/ada", ...PHONE_KEYS, timeZone: "Asia/Tokyo" }, "POST");
    expect(await count(env.MAIN_DB, "SELECT next_at AS n FROM own_reminders")).toBe(Date.UTC(2027, 0, 21, 4));
  });

  it("are for members, and stop when a membership ends, though they can still be removed", async () => {
    clock(NOON);
    const [ada, ben] = [await member("ada@example.com"), await member("ben@example.com", false)];
    expect((await send(`/own-reminders/dhikr/${DHIKR}`, ben, at(13, { name: "A dhikr" }))).status).toBe(402);
    expect((await send("/prayer-points", ben, { message: "Hello" }, "POST")).status).toBe(402);
    expect((await read<OwnReminders>("/own-reminders", ben)).open).toEqual({ dhikr: false, point: false });
    const id = await addPoint(ada);
    await send(`/own-reminders/point/${id}`, ada, at(13));
    await env.MAIN_DB.prepare("DELETE FROM grants").run();
    const reached = delivery();
    await run(NOON + HOUR);
    expect(reached).toEqual([]);
    expect(await read<PrayerPoint[]>("/prayer-points", ada)).toHaveLength(1);
    expect((await send(`/own-reminders/point/${id}`, ada, undefined, "DELETE")).status).toBe(200);
    expect((await send(`/prayer-points/${id}`, ada, undefined, "DELETE")).status).toBe(200);
  });

  it("open to everyone who signs in when the level is taken away", async () => {
    clock(NOON);
    const before = { ...brand.adhkar };
    brand.adhkar.tier = null;
    try {
      const ben = await member("ben@example.com", false);
      const reached = delivery();
      expect((await send(`/own-reminders/dhikr/${DHIKR}`, ben, at(13, { name: "A dhikr" }))).status).toBe(200);
      await run(NOON + HOUR);
      expect(reached).toEqual(["ben"]);
    } finally {
      Object.assign(brand.adhkar, before);
    }
  });

  it("refuse times and days that make no sense, and other people's prayer points", async () => {
    const [ada, ben] = [await member("ada@example.com"), await member("ben@example.com")];
    const id = await addPoint(ada);
    const dhikr = `/own-reminders/dhikr/${DHIKR}`;
    for (const body of [at(24, { name: "A" }), at(1, { name: "" }), at(1, { name: "A", days: [] }), at(1, { name: "A", days: [7] })]) expect((await send(dhikr, ada, body)).status).toBe(400);
    expect((await send("/own-reminders/other/x", ada, at(1))).status).toBe(404);
    expect((await send(`/own-reminders/point/${id}`, ben, at(1))).status).toBe(404);
    expect((await send(`/prayer-points/${id}`, ben, { message: "Mine" })).status).toBe(404);
    expect((await send(`/prayer-points/${id}`, ben, undefined, "DELETE")).status).toBe(404);
    expect(await read<PrayerPoint[]>("/prayer-points", ben)).toEqual([]);
  });

  it("go with the prayer point, and everything goes with the account", async () => {
    const ada = await member("ada@example.com");
    const [first, second] = [await addPoint(ada), await addPoint(ada, "Another")];
    for (const id of [first, second]) await send(`/own-reminders/point/${id}`, ada, at(13));
    await send(`/prayer-points/${first}`, ada, undefined, "DELETE");
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM own_reminders")).toBe(1);
    await call("/api/me", { method: "DELETE", cookie: ada });
    expect(await count(env.MAIN_DB, "SELECT (SELECT COUNT(*) FROM own_reminders) + (SELECT COUNT(*) FROM prayer_points) AS n")).toBe(0);
  });
});
