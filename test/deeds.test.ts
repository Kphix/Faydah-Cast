import { afterEach, describe, expect, it, vi } from "vitest";
import { fallsOn, nextReminder, type Schedule } from "../shared/deeds";
import type { MyDeeds } from "../shared/types";
import worker from "../src/index";
import { call, count, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

const DAY = 86_400_000;
const NOON = Date.UTC(2027, 0, 20, 12); // A Wednesday.
const TORONTO = "America/Toronto";
const everyDay: Schedule = { every: "week", days: [0, 1, 2, 3, 4, 5, 6] };
const deed = (more: Record<string, unknown> = {}) => ({ message: "Call family", note: "Secret note", schedule: everyDay, minute: 13 * 60, timeZone: "UTC", ...more });
const send = (path: string, cookie: string, body: unknown, method = "POST") => call(`/api${path}`, { method, cookie, body });
const read = async (cookie: string) => (await call("/api/deeds", { cookie })).json<MyDeeds>();
const add = async (cookie: string, more = {}) => (await (await send("/deeds", cookie, deed(more))).json<{ id: string }>()).id;
const nextAt = async () => (await env.MAIN_DB.prepare("SELECT next_at AS n FROM deeds").first<{ n: number | null }>())!.n;
const run = (now: number) => worker.scheduled({ cron: "* * * * *", scheduledTime: now, noRetry() {} } as ScheduledController, env);

async function member(email: string) {
  const cookie = await signIn(email);
  const id = crypto.randomUUID();
  await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("INSERT INTO grants (id, tier, created_at) VALUES (?, 'member', 0)").bind(id),
    env.MAIN_DB.prepare("INSERT INTO grant_people (grant_id, email) VALUES (?, ?)").bind(id, email),
  ]);
  return cookie;
}
const phone = (cookie: string, timeZone = "UTC") => send("/phones", cookie, { endpoint: "https://fcm.googleapis.com/one", ...PHONE_KEYS, timeZone });
function delivery() {
  const reached: string[] = [];
  vi.stubGlobal("fetch", async (address: string) => { reached.push(String(address)); return new Response(null, { status: 201 }); });
  return reached;
}
const clock = (now: number) => vi.useFakeTimers({ toFake: ["Date"], now });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("when a good deed comes round", () => {
  it("knows its weekdays, its day of the month and short months", () => {
    expect(fallsOn({ every: "week", days: [5] }, "2027-01-22")).toBe(true);
    expect(fallsOn({ every: "week", days: [5] }, "2027-01-23")).toBe(false);
    expect(["2027-01-31", "2027-02-28", "2028-02-29", "2027-04-30"].every((day) => fallsOn({ every: "month", day: 31 }, day))).toBe(true);
    expect(fallsOn({ every: "month", day: 31 }, "2028-02-28")).toBe(false);
  });

  it("finds the next reminder on their own clock, through a change of clocks", () => {
    const at = (now: number, schedule: Schedule, minute = 7 * 60) => nextReminder(now, schedule, minute, TORONTO);
    expect(at(NOON - 60_000, everyDay)).toBe(NOON); // Seven in the morning in Toronto.
    expect(at(NOON, everyDay)).toBe(NOON + DAY);
    expect(at(NOON, { every: "week", days: [3] })).toBe(NOON + 7 * DAY);
    expect(at(Date.UTC(2027, 2, 13, 15), everyDay)).toBe(Date.UTC(2027, 2, 14, 11)); // Clocks go forward that night.
    expect(at(Date.UTC(2027, 0, 31, 13), { every: "month", day: 31 })).toBe(Date.UTC(2027, 1, 28, 12));
    expect(at(Date.UTC(2026, 11, 30, 13), { every: "month", day: 30 })).toBe(Date.UTC(2027, 0, 30, 12));
    expect(at(NOON, { every: "once", day: "2027-03-01" })).toBe(Date.UTC(2027, 2, 1, 12));
    expect(at(NOON, { every: "once", day: "2027-01-20" })).toBeNull();
    // Late on Tuesday in Toronto it is already Wednesday in UTC.
    expect(at(Date.UTC(2027, 0, 20, 2), { every: "week", days: [2] }, 22 * 60)).toBe(Date.UTC(2027, 0, 20, 3));
  });
});

describe("planning good deeds", () => {
  it("is for members, and stays private to each", async () => {
    const [free, ada, ben, owner] = [await signIn("free@example.com"), await member("ada@example.com"), await member("ben@example.com"), await signIn(OWNER)];
    expect((await call("/api/deeds")).status).toBe(401);
    expect((await send("/deeds", free, deed())).status).toBe(402);
    expect(await read(free)).toEqual({ open: false, deeds: [] });
    const id = await add(ada);
    expect(await read(ada)).toEqual({ open: true, deeds: [{ id, message: "Call family", note: "Secret note", schedule: everyDay, minute: 780, done: [] }] });
    const day = new Date().toISOString().slice(0, 10);
    for (const other of [ben, owner]) {
      expect((await read(other)).deeds).toEqual([]);
      expect((await send(`/deeds/${id}`, other, deed(), "PUT")).status).toBe(404);
      expect((await send(`/deeds/${id}/done`, other, { day, done: true }, "PUT")).status).toBe(404);
      expect((await call(`/api/deeds/${id}`, { method: "DELETE", cookie: other })).status).toBe(404);
    }
    const person = (await env.MAIN_DB.prepare(`SELECT id FROM "user" WHERE email = 'ada@example.com'`).first<{ id: string }>())!;
    expect(await (await call(`/api/admin/members/${person.id}`, { cookie: owner })).text()).not.toMatch(/Call family|Secret note/);
  });

  it("marks each day once, takes it back, and refuses days too far off", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    const id = await add(ada);
    const mark = async (day: string, done = true) => (await send(`/deeds/${id}/done`, ada, { day, done }, "PUT")).status;
    expect([await mark("2027-01-20"), await mark("2027-01-20"), await mark("2027-01-14"), await mark("2027-01-21")]).toEqual([200, 200, 200, 200]);
    expect([await mark("2027-01-22"), await mark("2027-01-10"), await mark("2027-02-31"), await mark("soon")]).toEqual([400, 400, 400, 400]);
    expect((await read(ada)).deeds[0]!.done).toEqual(["2027-01-14", "2027-01-20", "2027-01-21"]);
    await mark("2027-01-21", false);
    expect((await read(ada)).deeds[0]!.done).toEqual(["2027-01-14", "2027-01-20"]);
  });

  it("refuses what it can't understand", async () => {
    const ada = await member("ada@example.com");
    for (const wrong of [{ message: " " }, { message: "x".repeat(121) }, { minute: 1440 }, { schedule: null }, { schedule: { every: "week", days: [] } }, { schedule: { every: "week", days: [7] } }, { schedule: { every: "month", day: 32 } }, { schedule: { every: "once", day: "2027-02-30" } }]) {
      expect((await send("/deeds", ada, deed(wrong))).status).toBe(400);
    }
    expect((await read(ada)).deeds).toEqual([]);
  });

  it("can still be read and deleted once a membership ends, but not changed", async () => {
    const ada = await member("ada@example.com");
    const id = await add(ada);
    await env.MAIN_DB.prepare("DELETE FROM grants").run();
    expect(await read(ada)).toMatchObject({ open: false, deeds: [{ id }] });
    expect((await send(`/deeds/${id}`, ada, deed(), "PUT")).status).toBe(402);
    expect((await call(`/api/deeds/${id}`, { method: "DELETE", cookie: ada })).status).toBe(200);
  });

  it("goes with their account", async () => {
    const ada = await member("ada@example.com");
    const id = await add(ada);
    await send(`/deeds/${id}/done`, ada, { day: new Date().toISOString().slice(0, 10), done: true }, "PUT");
    await call("/api/me", { method: "DELETE", cookie: ada });
    expect(await count(env.MAIN_DB, "SELECT (SELECT COUNT(*) FROM deeds) + (SELECT COUNT(*) FROM deeds_done) AS n")).toBe(0);
  });
});

describe("reminders for good deeds", () => {
  const DUE = NOON + 3_600_000;

  it("come once each time, unless it is already done", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    await phone(ada);
    const id = await add(ada);
    const reached = delivery();
    await run(DUE - 60_000);
    expect(reached).toHaveLength(0);
    await Promise.all([run(DUE), run(DUE)]);
    await run(DUE + 60_000);
    expect(reached).toHaveLength(1);
    vi.setSystemTime(DUE + DAY - 60_000);
    await send(`/deeds/${id}/done`, ada, { day: "2027-01-21", done: true }, "PUT");
    await run(DUE + DAY);
    expect(reached).toHaveLength(1);
    await run(DUE + 2 * DAY);
    expect(reached).toHaveLength(2);
  });

  it("come once for a single day, and stop when switched off", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    await phone(ada);
    const reached = delivery();
    const once = { schedule: { every: "once", day: "2027-01-20" } };
    const id = await add(ada, once);
    await run(DUE);
    expect([reached.length, await nextAt()]).toEqual([1, null]);
    await send(`/deeds/${id}`, ada, deed({ schedule: everyDay, minute: null }), "PUT");
    expect(await nextAt()).toBeNull();
  });

  it("stop when a membership ends or notifications are muted, and still reach the owner", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    await phone(ada);
    await add(ada);
    const reached = delivery();
    await send("/me/muted", ada, { muted: true }, "PUT");
    await run(DUE);
    await send("/me/muted", ada, { muted: false }, "PUT");
    await env.MAIN_DB.prepare("DELETE FROM grants").run();
    await run(DUE + 60_000);
    expect(reached).toHaveLength(0);
    await env.MAIN_DB.prepare("DELETE FROM deeds").run();
    const owner = await signIn(OWNER);
    await phone(owner);
    await add(owner);
    await run(DUE);
    expect(reached.length).toBeGreaterThan(0);
  });

  it("follow them to another time zone", async () => {
    clock(NOON);
    const ada = await member("ada@example.com");
    await add(ada);
    await phone(ada, "Asia/Tokyo");
    expect(await nextAt()).toBe(Date.UTC(2027, 0, 21, 4));
  });
});
