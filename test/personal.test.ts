import { afterEach, describe, expect, it, vi } from "vitest";
import { brand } from "../brand/brand";
import { greetings } from "../brand/greetings";
import { listenTimes } from "../brand/listenTimes";
import { publicKey } from "../src/push";
import { nextOn, sendDueReminders } from "../src/reminders";
import { nightly } from "../src/stats";
import { sunIsUp, timeOfDay } from "../web/src/dawn";
import { addEpisode, call, count, PHONE_KEYS, DURATION_MS, env, openShop, OWNER, signIn } from "./helpers";

const DAY = 86_400_000;
const send = (path: string, method: string, cookie: string, body: unknown = {}) => call(`/api${path}`, { method, cookie, body });
const read = async <T = any>(path: string, cookie?: string) => (await call(`/api${path}`, { cookie })).json<T>();
const FEATURES = { ...brand.features };
afterEach(() => { Object.assign(brand.features, FEATURES); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("dawn greeting", () => {
  // First light and sunrise from published timetables, checked half an hour inside and outside.
  const cases: [string, [number, number], string, string][] = [
    ["Mecca in December", [21.4, 39.8], "2026-12-25T02:45:00Z", "2026-12-25T04:30:00Z"],
    ["Lagos in June", [6.5, 3.4], "2026-06-21T05:00:00Z", "2026-06-21T06:10:00Z"],
    ["Toronto in March", [43.7, -79.4], "2026-03-20T10:45:00Z", "2026-03-20T12:00:00Z"],
    ["Edmonton in June, where the sky never fully darkens", [53.6, -113.5], "2026-06-21T10:45:00Z", "2026-06-21T11:45:00Z"],
    ["Jakarta, where the local day is ahead of UTC", [-6.2, 106.8], "2026-12-24T21:45:00Z", "2026-12-24T23:20:00Z"],
  ];
  it.each(cases)("follows the sun in %s", (_name, place, during, after) => {
    expect(timeOfDay(new Date(during), place)).toBe("dawn");
    expect(timeOfDay(new Date(after), place)).not.toBe("dawn");
  });
  it("falls back to the clock, and always has words to show", () => {
    expect(["dawn", "morning", "afternoon", "evening", "night"]).toContain(timeOfDay(new Date(), null));
    expect(timeOfDay(new Date("2026-06-21T12:00:00Z"), [78, 15])).not.toBe("dawn"); // Midnight sun.
    for (const time of Object.values(greetings)) expect(time.compliments.length).toBeGreaterThan(0);
  });
});

describe("lists and suggestions", () => {
  it("keeps favourites and saved apart, and private", async () => {
    const [a, b] = [await addEpisode(), await addEpisode()];
    const [ada, grace] = [await signIn("ada@example.com"), await signIn("grace@example.com")];
    await send(`/favourites/${a}`, "PUT", ada);
    await send(`/saved/${b}`, "PUT", ada);
    expect(await read("/library", ada)).toMatchObject({ favourites: [{ id: a }], saved: [{ id: b }] });
    expect(await read("/library", grace)).toMatchObject({ favourites: [], saved: [] });
    await send(`/favourites/${a}`, "DELETE", ada);
    expect((await read("/library", ada)).favourites).toEqual([]);
  });

  it("recommends unheard episodes by topic from the first visit, then by show", async () => {
    const owner = await signIn(OWNER);
    const [tagged, other, sameShow, hidden] = [await addEpisode(), await addEpisode(), await addEpisode(), await addEpisode({ published: false })];
    await env.MAIN_DB.prepare("UPDATE episodes SET show_id = (SELECT show_id FROM episodes WHERE id = ?) WHERE id IN (?, ?)").bind(other, sameShow, hidden).run();
    await send("/admin/topics", "POST", owner, { name: "Patience" });
    expect((await send("/admin/topics", "POST", owner, { name: "patience" })).status).toBe(409);
    const [topic] = await read("/topics");
    await env.MAIN_DB.prepare("INSERT INTO episode_topics VALUES (?, ?)").bind(tagged, topic.id).run();

    const ada = await signIn("ada@example.com");
    expect((await read("/library", ada)).recommended).toEqual([]);
    await send("/me/topics", "PUT", ada, { topicIds: [topic.id] });
    expect((await read("/library", ada)).recommended.map((e: { id: string }) => e.id)).toEqual([tagged]);
    await send("/listens", "POST", ada, { listenId: crypto.randomUUID(), episodeId: other, startMs: 0, positionMs: 0, secondsListened: 0 });
    expect((await read("/library", ada)).recommended.map((e: { id: string }) => e.id)).toEqual([tagged, sameShow]);
  });

  it("only the owner can change topics, and an episode keeps its own", async () => {
    const [id, owner, ada] = [await addEpisode(), await signIn(OWNER), await signIn("ada@example.com")];
    expect((await send("/admin/topics", "POST", ada, { name: "X" })).status).toBe(403);
    await send("/admin/topics", "POST", owner, { name: "Patience" });
    const [topic] = await read("/topics");
    expect((await send(`/admin/topics/${topic.id}`, "DELETE", ada)).status).toBe(403);
    const save = (topicIds?: string[]) => send(`/admin/episodes/${id}`, "PUT", owner, { title: "T", description: "", number: null, publishAt: null, status: "published", topicIds });
    expect(await (await save([topic.id])).json()).toMatchObject({ topicIds: [topic.id] });
    expect(await (await save()).json()).toMatchObject({ topicIds: [topic.id] });
    await send(`/admin/topics/${topic.id}`, "DELETE", owner);
    expect(await read(`/admin/episodes/${id}`, owner)).toMatchObject({ topicIds: [] });
  });

  it("shows trending only once enough people listen", async () => {
    const ids = [await addEpisode(), await addEpisode(), await addEpisode()];
    const play = (id: string, people: number, from = 0) => env.LISTENING_DB.batch(Array.from({ length: people }, (_, i) => env.LISTENING_DB.prepare("INSERT INTO play_events (listen_id, user_id, episode_id, access, started_at, updated_at, start_ms, end_ms, duration_ms, seconds_listened, reached_end, is_replay) VALUES (?, ?, ?, 'free', ?, ?, 0, 1, ?, 1, 0, 0)")
      .bind(crypto.randomUUID(), `user${from + i}`, id, Date.now() - DAY, Date.now() - DAY, DURATION_MS)));
    await play(ids[0]!, 5); await play(ids[1]!, 7); await play(ids[2]!, 4);
    await nightly(env, Date.now());
    expect((await read("/home")).trending).toEqual([]);
    await play(ids[2]!, 2, 4);
    await nightly(env, Date.now());
    expect((await read("/home")).trending.map((e: { id: string }) => e.id)).toEqual([ids[1], ids[2], ids[0]]);
  });
});

describe("reminders", () => {
  const phone = "https://web.push.apple.com/abc";

  it("emails each reminder once, and clears it when they press play", async () => {
    const [id, ada] = [await addEpisode(), await signIn("ada@example.com")];
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const sent = () => log.mock.calls.flat().filter((line) => String(line).startsWith("[reminder]"));
    expect((await send(`/reminders/${id}`, "PUT", ada, { at: Date.now() - 1000 })).status).toBe(400);
    const at = Date.now() + 60_000;
    expect((await send(`/reminders/${id}`, "PUT", ada, { at })).status).toBe(200);
    await sendDueReminders(env, Date.now());
    expect(sent()).toHaveLength(0);
    await Promise.all([sendDueReminders(env, at), sendDueReminders(env, at)]);
    expect(sent()).toEqual(["[reminder] ada@example.com An episode"]);

    vi.useFakeTimers({ toFake: ["Date"], now: at + 1000 });
    expect((await read("/library", ada)).reminders).toHaveLength(1);
    await send("/listens", "POST", ada, { listenId: crypto.randomUUID(), episodeId: id, startMs: 0, positionMs: 0, secondsListened: 0 });
    expect((await read("/library", ada)).reminders).toHaveLength(0);
  });

  it("sends the phone a signed and locked message, and falls back to email when the phone is gone", async () => {
    const [id, ada] = [await addEpisode(), await signIn("ada@example.com")];
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await send("/phones", "POST", ada, { endpoint: phone, ...PHONE_KEYS });
    let status = 201;
    const calls: Request[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => { calls.push(new Request(input as string, init as RequestInit)); return new Response(null, { status }); });
    const at = Date.now() + 1000;
    await send(`/reminders/${id}`, "PUT", ada, { at });
    await sendDueReminders(env, at);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get("content-encoding")).toBe("aes128gcm");
    expect(await calls[0]!.text()).not.toContain("An episode");
    const [, pass, key] = /^vapid t=([^,]+), k=(.+)$/.exec(calls[0]!.headers.get("authorization")!)!;
    expect(key).toBe(publicKey(env));
    const [head, claims, signature] = pass!.split(".");
    const bytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
    const verifier = await crypto.subtle.importKey("raw", bytes(key!), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, bytes(signature!), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(bytes(claims!)))).toMatchObject({ aud: "https://web.push.apple.com" });
    expect(log.mock.calls.flat().filter((line) => String(line).startsWith("[reminder]"))).toHaveLength(0);

    status = 410;
    await send(`/reminders/${id}`, "PUT", ada, { at: at + 5000 });
    await sendDueReminders(env, at + 5000);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM push_subscriptions")).toBe(0);
    expect(log.mock.calls.flat().filter((line) => String(line).startsWith("[reminder]"))).toHaveLength(1);
  });

  it("comes round on the days they chose, once each time, until they remove it", async () => {
    const NOON = Date.UTC(2027, 0, 20, 12); // A Wednesday.
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    const [id, ada] = [await addEpisode(), await signIn("ada@example.com")];
    await send("/phones", "POST", ada, { endpoint: phone, ...PHONE_KEYS, timeZone: "UTC" });
    const calls = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null, { status: 201 }));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const mine = async () => (await read("/library", ada)).reminders[0];
    const set = (body: object) => send(`/reminders/${id}`, "PUT", ada, body);

    expect((await set({ days: [], minute: 780, timeZone: "UTC" })).status).toBe(400);
    expect((await set({ days: [7], minute: 780, timeZone: "UTC" })).status).toBe(400);
    expect((await set({ days: [5, 3, 3], minute: 780, timeZone: "UTC", moment: "commute" })).status).toBe(200);
    const [wednesday, friday] = [NOON + 3_600_000, NOON + 2 * DAY + 3_600_000];
    expect(await mine()).toMatchObject({ days: [3, 5], remindAt: wednesday, moment: "commute", isDue: false });

    await Promise.all([sendDueReminders(env, wednesday), sendDueReminders(env, wednesday)]);
    await sendDueReminders(env, wednesday + DAY);
    expect(calls).toHaveBeenCalledTimes(1);
    vi.setSystemTime(wednesday + 1000);
    expect(await mine()).toMatchObject({ remindAt: friday, isDue: true });
    // Pressing play settles this time and keeps the next.
    await send("/listens", "POST", ada, { listenId: crypto.randomUUID(), episodeId: id, startMs: 0, positionMs: 0, secondsListened: 0 });
    expect(await mine()).toMatchObject({ remindAt: friday, isDue: false });

    // Too late to be any use, so that time is skipped. Without a phone it never becomes an email.
    await sendDueReminders(env, friday + 3 * 3_600_000);
    expect(calls).toHaveBeenCalledTimes(1);
    await env.MAIN_DB.prepare("DELETE FROM push_subscriptions").run();
    await sendDueReminders(env, wednesday + 7 * DAY);
    expect(log.mock.calls.flat().filter((line) => String(line).startsWith("[reminder]"))).toEqual([]);
    vi.setSystemTime(wednesday + 7 * DAY);
    expect(await mine()).toMatchObject({ remindAt: friday + 7 * DAY, isDue: true });

    // They travel, and it keeps the same time on the clock.
    await send("/phones", "POST", ada, { endpoint: phone, ...PHONE_KEYS, timeZone: "Asia/Tokyo" });
    expect((await mine()).remindAt).toBe(friday + 7 * DAY - 9 * 3_600_000);
    await send(`/reminders/${id}`, "DELETE", ada);
    expect(await mine()).toBeUndefined();
  });

  it("finds the next chosen day where they are, through a change of clocks", () => {
    const zone = "America/New_York";
    expect(nextOn(Date.UTC(2027, 0, 20, 12), "3", 7 * 60, zone)).toBe(Date.UTC(2027, 0, 27, 12)); // It is 7:00 there now, so next week.
    expect(nextOn(Date.UTC(2027, 0, 21, 3), "3", 23 * 60, zone)).toBe(Date.UTC(2027, 0, 21, 4)); // Still Wednesday there.
    expect(nextOn(Date.UTC(2027, 2, 13, 15), "0123456", 7 * 60, zone)).toBe(Date.UTC(2027, 2, 14, 11)); // Clocks go forward that night.
  });

  it("can be kept for members", async () => {
    const [id, ada, owner] = [await addEpisode(), await signIn("ada@example.com"), await signIn(OWNER)];
    const before = listenTimes.tier;
    listenTimes.tier = "member";
    try {
      expect((await send(`/reminders/${id}`, "PUT", ada, { at: Date.now() + DAY })).status).toBe(402);
      expect((await send(`/reminders/${id}`, "PUT", owner, { at: Date.now() + DAY })).status).toBe(200);
    } finally {
      listenTimes.tier = before;
    }
  });

  it("never sends to an address that isn't a real push service", async () => {
    const ada = await signIn("ada@example.com");
    for (const endpoint of ["https://evil.example/x", "http://web.push.apple.com/x", "https://web.push.apple.com.evil.example/", "https://localhost/", "https://web.push.apple.com:8443/x", "nonsense"]) {
      expect((await send("/phones", "POST", ada, { endpoint, ...PHONE_KEYS })).status, endpoint).toBe(400);
    }
  });
});

describe("reflections", () => {
  const add = (cookie: string, id: string, message = "Mine alone", positionMs = 61_000) => send(`/episodes/${id}/reflections`, "POST", cookie, { positionMs, message });

  it("are for the owner alone until someone can buy", async () => {
    const [id, ada, owner] = [await addEpisode(), await signIn("ada@example.com"), await signIn(OWNER)];
    expect((await add(ada, id)).status).toBe(402);
    expect(await read("/reflections", ada)).toMatchObject({ limit: 0 });
    expect((await add(owner, id)).status).toBe(201);
  });

  it("limits free listeners for good, even when they tap quickly, and not the owner", async () => {
    await openShop("ada@example.com");
    const [id, paid, ada, owner] = [await addEpisode(), await addEpisode({ isFree: false }), await signIn("ada@example.com"), await signIn(OWNER)];
    expect((await add(ada, paid)).status).toBe(402);
    const replies = await Promise.all(Array.from({ length: brand.freeReflections + 3 }, () => add(ada, id)));
    expect(replies.filter((reply) => reply.status === 201)).toHaveLength(brand.freeReflections);
    expect(replies.filter((reply) => reply.status === 402)).toHaveLength(3);
    for (let i = 0; i < brand.freeReflections + 1; i++) expect((await add(owner, i % 2 ? id : paid)).status).toBe(201);
    const mine = await read("/reflections", ada);
    expect((await send(`/reflections/${mine.items[0].id}`, "DELETE", ada)).status).toBe(200);
    expect((await add(ada, id)).status).toBe(402); // Deleting one doesn't give a free one back.
    expect(await read("/reflections", ada)).toMatchObject({ limit: 10, written: 10 });
  });

  it("are readable only by the person who wrote them", async () => {
    const [id, ada, grace, owner] = [await addEpisode(), await signIn("ada@example.com"), await signIn("grace@example.com"), await signIn(OWNER)];
    await openShop("ada@example.com", "grace@example.com");
    const { id: note } = await (await add(ada, id, "A private thought")).json<{ id: string }>();
    for (const other of [grace, owner]) {
      expect((await read("/reflections", other)).items).toEqual([]);
      expect((await send(`/reflections/${note}`, "PUT", other, { message: "x" })).status).toBe(404);
      expect((await send(`/reflections/${note}`, "DELETE", other)).status).toBe(404);
    }
    for (const path of ["/admin/stats?days=7", "/admin/feedback", `/admin/episodes/${id}`]) {
      expect(await (await call(`/api${path}`, { cookie: owner })).text()).not.toContain("private thought");
    }
    await send(`/reflections/${note}`, "PUT", ada, { message: "Changed" });
    expect((await read("/reflections", ada)).items).toMatchObject([{ message: "Changed", positionMs: 61_000 }]);
  });

  it("tells the owner about a moment only once three people mark it", async () => {
    const [id, owner] = [await addEpisode(), await signIn(OWNER)];
    await env.LISTENING_DB.prepare("INSERT INTO episode_totals VALUES (?, 3, 0)").bind(id).run();
    await openShop("ada@example.com", "grace@example.com", "alan@example.com");
    const moment = async () => (await read("/admin/stats?days=7", owner)).episodes[0].topMoment;
    for (const name of ["ada", "grace"]) {
      const cookie = await signIn(`${name}@example.com`);
      for (const at of [61_000, 119_000]) await add(cookie, id, "", at);
    }
    expect(await moment()).toBeNull();
    await add(await signIn("alan@example.com"), id, "", 90_000);
    expect(await moment()).toEqual({ minute: 1, listeners: 3 });
  });
});

describe("feedback, names and invitations", () => {
  it("brings feedback to the owner alone", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    expect((await send("/feedback", "POST", ada, { message: " " })).status).toBe(400);
    for (let i = 0; i < 10; i++) expect((await send("/feedback", "POST", ada, { message: "More please" })).status).toBe(201);
    expect((await send("/feedback", "POST", ada, { message: "More" })).status).toBe(429);
    expect((await call("/api/admin/feedback", { cookie: ada })).status).toBe(403);
    const [first] = await read("/admin/feedback", owner);
    expect(first).toMatchObject({ email: "ada@example.com", message: "More please", handled: false });
    await send(`/admin/feedback/${first.id}`, "PUT", owner, { handled: true });
    expect((await read("/admin/feedback", owner)).filter((item: { handled: boolean }) => item.handled)).toHaveLength(1);
  });

  it("remembers a name, and lets it go", async () => {
    const ada = await signIn("ada@example.com");
    await send("/me/name", "PUT", ada, { name: " Ada " });
    expect(await read("/me", ada)).toMatchObject({ name: "Ada" });
    await send("/me/name", "PUT", ada, { name: "" });
    expect(await read("/me", ada)).toMatchObject({ name: null });
  });

  it("invites at most twice in seven days, three days after closing, and never repeats a message", async () => {
    const ada = await signIn("ada@example.com");
    const ask = async () => (await send("/invite", "POST", ada)).json<{ id: number; kind: string } | null>();
    const close = async (id: number) => send(`/invite/${id}`, "PUT", ada, { outcome: "closed" });
    const start = Date.now() + 3 * DAY;
    const day = (n: number) => vi.setSystemTime(start + n * DAY);
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    await openShop("ada@example.com");
    await addEpisode({ isFree: false, publishAt: start - 1000 });
    const first = await ask();
    expect(first).toMatchObject({ kind: "newEpisodes" });
    day(1); // Left open for a day, so the three days start when it is closed.
    await close(first!.id);
    day(3.9);
    expect(await ask()).toBeNull();
    day(4.1);
    expect(await ask()).toBeNull(); // Only the same message is true.
    await env.MAIN_DB.prepare("UPDATE profiles SET reflections_written = 8").run();
    const second = await ask();
    expect(second).toMatchObject({ kind: "fewLeft" });
    await close(second!.id);
    await addEpisode({ isFree: false, publishAt: start + 4 * DAY });
    day(6.9);
    expect(await ask()).toBeNull();
    day(7.2);
    expect(await ask()).toMatchObject({ kind: "newEpisodes" });
    brand.invites.perWeek = 1; // The weekly cap holds even when the rest days have passed.
    await env.MAIN_DB.prepare("UPDATE upgrade_invites SET answered_at = 0").run();
    expect(await ask()).toBeNull();
    brand.invites.perWeek = 2;
  });

  it("invites free listeners when switched on, never the owner or a newcomer", async () => {
    const ada = await signIn("ada@example.com");
    const ask = async (cookie: string) => (await send("/invite", "POST", cookie)).json<{ id: number; kind: string } | null>();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3 * DAY });
    expect(await ask(ada)).toBeNull(); // Nobody is invited to what they can't buy.
    await openShop("ada@example.com", "new@example.com", OWNER);
    expect(await ask(ada)).toBeNull(); // Nothing true to say yet.
    await addEpisode({ isFree: false });
    const shown = (await Promise.all([ask(ada), ask(ada)])).filter(Boolean);
    expect(shown).toMatchObject([{ kind: "newEpisodes", titles: ["An episode"] }]);
    await send(`/invite/${shown[0]!.id}`, "PUT", ada, { outcome: "closed" });
    const owner = await signIn(OWNER);
    expect(await ask(owner)).toBeNull();
    expect(await ask(await signIn("new@example.com"))).toBeNull();
    expect((await read("/admin/stats?days=7", owner)).invites).toEqual([{ kind: shown[0]!.kind, shown: 1, closed: 1, accepted: 0 }]);
    vi.setSystemTime(Date.now() + 6 * DAY);
    expect(await ask(ada)).toBeNull();
    vi.setSystemTime(Date.now() + 1.1 * DAY);
    expect(await ask(ada)).toBeNull(); // That episode is no longer new.
    await env.MAIN_DB.prepare("UPDATE profiles SET reflections_written = 8 WHERE user_id = (SELECT \"id\" FROM \"user\" WHERE \"email\" = 'ada@example.com')").run();
    expect(await ask(ada)).toMatchObject({ kind: "fewLeft", left: 2, written: 8 });
  });

  it("deletes every personal record with the account", async () => {
    const [id, ada] = [await addEpisode(), await signIn("ada@example.com")];
    await send(`/favourites/${id}`, "PUT", ada);
    await send(`/reminders/${id}`, "PUT", ada, { at: Date.now() + DAY });
    await send("/phones", "POST", ada, { endpoint: "https://fcm.googleapis.com/x", ...PHONE_KEYS });
    await openShop("ada@example.com", "grace@example.com", "alan@example.com");
    expect((await send(`/episodes/${id}/reflections`, "POST", ada, { positionMs: 0, message: "x" })).status).toBe(201);
    await send("/feedback", "POST", ada, { message: "x" });
    await env.MAIN_DB.batch([env.MAIN_DB.prepare("INSERT INTO topics VALUES ('t', 'T', 0)"), env.MAIN_DB.prepare('INSERT INTO listener_topics SELECT "id", \'t\' FROM "user"'), env.MAIN_DB.prepare('INSERT INTO upgrade_invites (user_id, kind, shown_at) SELECT "id", \'fewLeft\', 0 FROM "user"')]);
    await send("/me", "DELETE", ada);
    for (const table of ["favourite_episodes", "reminders", "push_subscriptions", "reflections", "feedback", "listener_topics", "upgrade_invites"]) {
      expect(await count(env.MAIN_DB, `SELECT COUNT(*) AS n FROM ${table}`), table).toBe(0);
    }
  });
});

describe("look", () => {
  it("lets only paying listeners choose fonts", async () => {
    const free = await signIn("ada@example.com");
    expect((await call("/api/me/font", { method: "PUT", cookie: free, body: { font: "baloo" } })).status).toBe(403);
    // Someone who paid once and stopped goes back to the app's own fonts.
    await env.MAIN_DB.prepare("UPDATE profiles SET font = 'baloo'").run();
    expect(await (await call("/api/me", { cookie: free })).json()).toMatchObject({ paying: false, font: null });

    const owner = await signIn(OWNER);
    expect((await call("/api/me/font", { method: "PUT", cookie: owner, body: { font: "baloo" } })).status).toBe(200);
    expect(await (await call("/api/me", { cookie: owner })).json()).toMatchObject({ paying: true, font: "baloo" });
    expect((await call("/api/me/font", { method: "PUT", cookie: owner, body: { font: "x\"; color: red" } })).status).toBe(400);
    expect((await call("/api/me/font", { method: "PUT", cookie: owner, body: { font: null } })).status).toBe(200);
    expect((await call("/api/me", { cookie: owner }).then((r) => r.json()) as { font: null }).font).toBeNull();
  });

  it("knows whether the sun is up", () => {
    const edmonton: [number, number] = [53.55, -113.47];
    // On 25 December 2026 the sun is up from about 08:49 to 16:19 in Edmonton, which is 7 hours behind UTC.
    expect(sunIsUp(new Date("2026-12-25T15:30:00Z"), edmonton)).toBe(false);
    expect(sunIsUp(new Date("2026-12-25T16:05:00Z"), edmonton)).toBe(true);
    expect(sunIsUp(new Date("2026-12-25T23:05:00Z"), edmonton)).toBe(true);
    expect(sunIsUp(new Date("2026-12-25T23:40:00Z"), edmonton)).toBe(false);
  });
});
