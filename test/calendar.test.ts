import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, dayOf, momentOf, type Plan, type Slot, usualPrayers, type Wanted } from "../shared/prayer";
import type { PrayerCalendar } from "../shared/types";
import { syncCalendar, syncCalendars } from "../src/calendars";
import { FakeCalendars } from "./fakeCalendars";
import { call, env, OWNER, signIn } from "./helpers";

const ZONE = "America/Toronto";
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T12:00:00Z"); // Seven on Monday morning in Toronto.
let theirs: FakeCalendars;
let ada: string;

const send = (path: string, method: string, cookie: string, body?: unknown) => call(`/api${path}`, { method, cookie, body });
const read = async (cookie = ada) => (await call("/api/calendar", { cookie })).json<PrayerCalendar>();
const plan = (prayers: Partial<Record<Slot, Partial<Wanted>>> = {}, more: Partial<Plan> = {}): Plan => {
  const all = usualPrayers();
  for (const [slot, part] of Object.entries(prayers)) Object.assign(all[slot as Slot], part);
  return { latitude: 43.6532, longitude: -79.3832, where: "Toronto, Canada", timeZone: ZONE, method: "NorthAmerica", laterAsr: false, shows: "name", prayers: all, ...more };
};
const at = (day: string, hour: number, minute = 0) => momentOf(day, hour * 60 + minute, ZONE);
const give = async (email: string, owner: string) => expect((await send("/admin/access", "POST", owner, { emails: [email], tier: "member", expiresAt: null, groupIds: [], episodeIds: [] })).status).toBeLessThan(300);
const idOf = async (email: string) => (await env.MAIN_DB.prepare('SELECT "id" AS id FROM "user" WHERE "email" = ?').bind(email).first<{ id: string }>())!.id;

/** Goes to Google or Microsoft, agrees, and comes back. */
async function connect(provider: "google" | "microsoft", cookie = ada): Promise<string> {
  const reply = await send("/calendar/connect", "POST", cookie, { provider });
  expect(reply.status).toBe(200);
  const back = new URL(await theirs.agree((await reply.json<{ url: string }>()).url));
  const landed = await call(back.pathname + back.search, { cookie });
  expect(landed.status).toBe(302);
  if (landed.headers.get("location")!.endsWith("yes")) await send("/calendar/sync", "POST", cookie);
  return landed.headers.get("location")!;
}

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  theirs = new FakeCalendars();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (!["google.test", "microsoft.test"].includes(new URL(request.url).host)) throw new Error(`Unexpected request to ${request.url}`);
    return theirs.handle(request);
  });
  const owner = await signIn(OWNER);
  ada = await signIn("ada@example.com");
  await give("ada@example.com", owner);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("choosing prayers", () => {
  it("is for members", async () => {
    const free = await signIn("free@example.com");
    expect(await read(free)).toMatchObject({ open: false, blocks: [] });
    for (const [path, method, body] of [["/calendar/plan", "PUT", plan()], ["/calendar/connect", "POST", { provider: "google" }], ["/calendar/sync", "POST", {}]] as const) expect((await send(path, method, free, body)).status).toBe(402);
    expect((await call("/api/calendar/file", { cookie: free })).status).toBe(402);
    expect((await call("/api/calendar")).status).toBe(401);
  });

  it("keeps the place only to about 10 km, and shows four weeks", async () => {
    expect((await send("/calendar/plan", "PUT", ada, plan())).status).toBe(200);
    const mine = await read();
    expect(mine.plan).toMatchObject({ latitude: 43.7, longitude: -79.4, where: "Toronto, Canada" });
    expect(mine.blocks).toHaveLength(56);
    expect(JSON.stringify(await env.MAIN_DB.prepare("SELECT * FROM prayer_plans").first())).not.toContain("43.65");
  });

  it("refuses what makes no sense", async () => {
    for (const bad of [{ latitude: 91 }, { latitude: "43" }, { method: "toString" }, { shows: "all" }, { prayers: {} }, { prayers: { ...usualPrayers(), asr: { on: true, minute: 1440, length: 15 } } }]) {
      expect((await send("/calendar/plan", "PUT", ada, { ...plan(), ...bad })).status).toBe(400);
    }
    expect((await send("/calendar/changes/2026-12-29/dhuhr", "PUT", ada, { startsAt: null })).status).toBe(409);
    await send("/calendar/plan", "PUT", ada, plan());
    for (const path of ["2026-12-27/dhuhr", "2027-03-01/dhuhr", "2026-12-29/lunch", "nonsense/dhuhr"]) expect((await send(`/calendar/changes/${path}`, "PUT", ada, { startsAt: null })).status).toBe(400);
    expect((await send("/calendar/changes/2026-12-29/fajr", "PUT", ada, { startsAt: null })).status).toBe(404);
  });

  it("moves one day inside the allowed time, and back again", async () => {
    await send("/calendar/plan", "PUT", ada, plan({ dhuhr: { minute: 13 * 60 } }));
    const on = async () => (await read()).blocks.find(({ day, slot }) => day === "2026-12-29" && slot === "dhuhr")!;
    await send("/calendar/changes/2026-12-29/dhuhr", "PUT", ada, { startsAt: at("2026-12-29", 13, 30) });
    expect(await on()).toMatchObject({ startsAt: at("2026-12-29", 13, 30), isChanged: true });
    await send("/calendar/changes/2026-12-29/dhuhr", "PUT", ada, { startsAt: at("2026-12-29", 18) });
    expect((await on()).endsAt).toBeLessThanOrEqual((await on()).closes);
    await send("/calendar/changes/2026-12-29/dhuhr", "DELETE", ada);
    expect(await on()).toMatchObject({ startsAt: at("2026-12-29", 13), isChanged: false });
  });
});

describe.each(["google", "microsoft"] as const)("a %s calendar", (provider) => {
  const sync = async (now = Date.now()) => syncCalendar(env, await idOf("ada@example.com"), now);
  const block = (day: string, slot: Slot) => theirs.all().find(({ key }) => key === `${day}.${slot}`);

  it("gets busy blocks that name the prayer, all inside the allowed time", async () => {
    await send("/calendar/plan", "PUT", ada, plan({ dhuhr: { minute: 13 * 60 } }));
    expect(await connect(provider)).toBe("/daily/prayer/calendar?connected=yes");
    const mine = await read();
    expect(mine.link).toMatchObject({ provider, account: "ada@work.example", problem: null, isWaiting: false });
    expect(theirs.all()).toHaveLength(56);
    expect(theirs.all().every(({ busy }) => busy)).toBe(true);
    expect(block("2026-12-29", "dhuhr")).toMatchObject({ title: "Dhuhr prayer", startsAt: at("2026-12-29", 13), endsAt: at("2026-12-29", 13, 15) });
    expect(block("2026-12-29", "dhuhr")!.note).toMatch(/12:\d\d PM to 2:\d\d PM/);
    expect(theirs.all().map(({ startsAt }) => startsAt)).toEqual(mine.blocks.map(({ startsAt }) => startsAt));
    // Nothing changed, so nothing is written again.
    theirs.asked = [];
    await sync();
    expect(theirs.asked.some((one) => /batch/.test(one))).toBe(false);
  });

  it("can show only that they are busy", async () => {
    await send("/calendar/plan", "PUT", ada, plan({}, { shows: "busy" }));
    await connect(provider);
    expect(new Set(theirs.all().map(({ title, note }) => `${title}|${note}`))).toEqual(new Set(["Busy|"]));
    await send("/calendar/plan", "PUT", ada, plan());
    expect(theirs.all().filter(({ title }) => title === "Busy")).toEqual([]);
    expect(theirs.all()).toHaveLength(56);
  });

  it("follows changes made in the app", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    await send("/calendar/changes/2026-12-30/asr", "PUT", ada, { startsAt: at("2026-12-30", 15, 30) });
    expect(block("2026-12-30", "asr")!.startsAt).toBe(at("2026-12-30", 15, 30));
    await send("/calendar/changes/2026-12-30/asr", "PUT", ada, { startsAt: null });
    expect(block("2026-12-30", "asr")).toBeUndefined();
    await send("/calendar/plan", "PUT", ada, plan({ asr: { on: false } }));
    expect(theirs.all()).toHaveLength(28);
  });

  it("keeps what they move in the calendar itself, and puts it back inside when they go too far", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    theirs.drag(block("2026-12-29", "dhuhr")!.id, at("2026-12-29", 13, 40), 25);
    theirs.drag(block("2026-12-30", "dhuhr")!.id, at("2026-12-30", 19), 15);
    vi.setSystemTime(NOW + 3_600_000);
    await sync();
    expect(block("2026-12-29", "dhuhr")).toMatchObject({ startsAt: at("2026-12-29", 13, 40), endsAt: at("2026-12-29", 14, 5) });
    const { blocks } = await read();
    expect(blocks.find(({ day, slot }) => day === "2026-12-29" && slot === "dhuhr")).toMatchObject({ isChanged: true, startsAt: at("2026-12-29", 13, 40) });
    const back = blocks.find(({ day, slot }) => day === "2026-12-30" && slot === "dhuhr")!;
    expect(block("2026-12-30", "dhuhr")!.endsAt).toBe(back.endsAt);
    expect(back.endsAt).toBeLessThanOrEqual(back.closes);
  });

  it("leaves a day out when they delete it there, until they want it back", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    theirs.events.delete(block("2026-12-31", "asr")!.id);
    await sync();
    await sync();
    expect(block("2026-12-31", "asr")).toBeUndefined();
    expect((await read()).blocks.find(({ day, slot }) => day === "2026-12-31" && slot === "asr")!.isSkipped).toBe(true);
    await send("/calendar/changes/2026-12-31/asr", "DELETE", ada);
    expect(block("2026-12-31", "asr")).toBeDefined();
  });

  it("adds the next day as each one passes, and leaves past prayers alone", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    vi.setSystemTime(NOW + 3 * DAY + 6 * 3_600_000);
    await syncCalendars(env, Date.now());
    const today = dayOf(Date.now(), ZONE);
    expect(theirs.all()).toHaveLength(56 + 6);
    expect(block(addDays(today, 27), "asr")).toBeDefined();
    expect(block("2026-12-28", "dhuhr")).toBeDefined();
  });

  it("tries again after a refusal, without doubling anything or mistaking it for a move", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    theirs.refuse = 7;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await connect(provider);
    expect(theirs.all()).toHaveLength(49);
    expect((await read()).link!.problem).toBe("later");
    await sync();
    expect(theirs.all()).toHaveLength(56);
    theirs.refuse = 10;
    await send("/calendar/plan", "PUT", ada, plan({ dhuhr: { minute: 13 * 60 + 5 } }));
    await sync();
    const { blocks, link } = await read();
    expect(link!.problem).toBeNull();
    expect(blocks.filter(({ isChanged, isSkipped }) => isChanged || isSkipped)).toEqual([]);
    expect(theirs.all().map(({ startsAt }) => startsAt)).toEqual(blocks.map(({ startsAt }) => startsAt));
  });

  it("finds its own blocks again when a run stopped before writing them down", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    await env.MAIN_DB.prepare("DELETE FROM calendar_blocks").run();
    await sync();
    expect(theirs.all()).toHaveLength(56);
    expect((await read()).blocks.some(({ isChanged, isSkipped }) => isChanged || isSkipped)).toBe(false);
  });

  it("waits when the service is down, and asks them to reconnect when the permission is gone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    theirs.isDown = true;
    expect((await send("/calendar/changes/2026-12-30/asr", "PUT", ada, { startsAt: at("2026-12-30", 15, 30) })).status).toBe(200);
    expect((await read()).link!.problem).toBe("later");
    theirs.isDown = false;
    await sync();
    expect(block("2026-12-30", "asr")!.startsAt).toBe(at("2026-12-30", 15, 30));
    theirs.tokens.clear();
    await sync();
    expect((await read()).link!.problem).toBe("reconnect");
    expect(await connect(provider)).toMatch(/yes$/);
    expect((await read()).link!.problem).toBeNull();
    expect(theirs.all()).toHaveLength(56);
    expect(block("2026-12-30", "asr")!.startsAt).toBe(at("2026-12-30", 15, 30));
  });

  it("clears the blocks to come when the membership ends, and when they disconnect", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    await env.MAIN_DB.prepare("DELETE FROM grants").run();
    await sync();
    expect(theirs.all()).toEqual([]);
    await give("ada@example.com", await signIn(OWNER, { finish: false }));
    await sync();
    expect(theirs.all()).toHaveLength(56);
    expect(await (await send("/calendar/link", "DELETE", ada)).json()).toEqual({ isClear: true });
    expect(theirs.all()).toEqual([]);
    expect((await read()).link).toBeNull();
    expect((await read()).plan).not.toBeNull();
  });

  it("goes with the account", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect(provider);
    expect((await send("/me", "DELETE", ada)).status).toBe(200);
    expect(theirs.all()).toEqual([]);
    for (const table of ["prayer_plans", "calendar_links", "calendar_blocks"]) expect(await env.MAIN_DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).toEqual({ n: 0 });
  });
});

describe("connecting", () => {
  it("keeps the token locked, and works only for whoever asked, within a few minutes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await send("/calendar/plan", "PUT", ada, plan());
    const page = (await (await send("/calendar/connect", "POST", ada, { provider: "google" })).json<{ url: string }>()).url;
    expect(new URL(page).searchParams.get("scope")).not.toContain("calendar.events ");
    const back = new URL(await theirs.agree(page));
    const grace = await signIn("grace@example.com");
    const land = async (cookie: string | undefined, search = back.search) => (await call(back.pathname + search, { cookie })).headers.get("location");
    expect(await land(grace)).toMatch(/no$/);
    expect(await land(undefined)).toMatch(/no$/);
    expect(await land(ada, "?error=access_denied")).toMatch(/no$/);
    vi.setSystemTime(NOW + 16 * 60_000);
    expect(await land(ada)).toMatch(/no$/);
    vi.setSystemTime(NOW);
    expect(await land(ada)).toMatch(/yes$/);
    expect(await land(ada)).toMatch(/no$/);
    const { token } = (await env.MAIN_DB.prepare("SELECT token FROM calendar_links").first<{ token: string }>())!;
    expect(token).not.toContain("refresh");
    expect(JSON.stringify(await read())).not.toContain("token");
  });

  it("refuses when they untick the calendar on Google's page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await send("/calendar/plan", "PUT", ada, plan());
    theirs.scope.google = "openid email";
    expect(await connect("google")).toMatch(/no$/);
    expect((await read()).link).toBeNull();
  });

  it("clears the first calendar when they move to another", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect("google");
    const first = theirs.all().map(({ id }) => id);
    theirs.account = "ada@new.example";
    expect(await connect("microsoft")).toMatch(/yes$/);
    expect((await read()).link).toMatchObject({ provider: "microsoft", account: "ada@new.example" });
    expect(theirs.all()).toHaveLength(56);
    expect(first.filter((id) => theirs.events.has(id))).toEqual([]);
    expect(theirs.asked).toContain("google POST /revoke");
  });

  it("doesn't let two runs write at once", async () => {
    await send("/calendar/plan", "PUT", ada, plan());
    await connect("google");
    await env.MAIN_DB.prepare("UPDATE calendar_links SET busy_until = ?").bind(Date.now() + 60_000).run();
    await send("/calendar/plan", "PUT", ada, plan({ asr: { on: false } }));
    expect(theirs.all()).toHaveLength(56);
    expect((await read()).link!.isWaiting).toBe(true);
    vi.setSystemTime(NOW + 61_000);
    await syncCalendars(env, Date.now());
    expect(theirs.all()).toHaveLength(28);
  });
});

describe("the calendar file", () => {
  it("holds the coming blocks as busy, in lines every calendar can read", async () => {
    await send("/calendar/plan", "PUT", ada, plan({ dhuhr: { minute: 13 * 60 } }));
    await send("/calendar/changes/2026-12-29/asr", "PUT", ada, { startsAt: null });
    const reply = await call("/api/calendar/file", { cookie: ada });
    expect(reply.headers.get("content-type")).toContain("text/calendar");
    const file = await reply.text();
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(55);
    expect(file).toContain("DTSTART:20261229T180000Z\r\nDTEND:20261229T181500Z\r\nSUMMARY:Dhuhr prayer");
    expect(file.match(/TRANSP:OPAQUE/g)).toHaveLength(55);
    expect(file.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
    expect(file).not.toMatch(/[^\r]\n/);
  });
});
