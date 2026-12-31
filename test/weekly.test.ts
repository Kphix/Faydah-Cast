import { afterEach, describe, expect, it, vi } from "vitest";
import { sendAnnouncements } from "../src/announcements";
import { allowedHour, pickGoodHours, usualHour } from "../src/goodTime";
import { DAY_MS } from "../src/util";
import { sendWeekly } from "../src/weekly";
import { call, count, env, openShop, OWNER, PHONE_KEYS, signIn } from "./helpers";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const START = Date.parse("2026-12-01T19:05:00Z");
const send = (path: string, cookie: string | undefined, body: unknown = {}, method = "POST") => call(`/api${path}`, { method, cookie, body });
const at = (days: number) => vi.setSystemTime(START + days * DAY_MS);
const next = async (cookie: string) => (await send("/weekly", cookie)).json<any>();
const answer = (cookie: string, id: number, body: unknown) => send(`/weekly/${id}`, cookie, body, "PUT");
const poll = { question: "Where would you look for the tasbih?", choices: ["Tools", "Home"], days: 7, audience: "everyone", targetId: null };
const HOUR = 3_600_000;

/** Signs people in, then moves on to the day their first message may come. */
async function settled(...emails: string[]) {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(0);
  const cookies = [];
  for (const email of emails) cookies.push(await signIn(email));
  at(8);
  return cookies;
}
/** Sessions last a while, but not through a whole season. */
const again = (email: string) => signIn(email, { finish: false });

describe("the weekly message", () => {
  it("leaves new people alone for a week, then takes turns, one a week", async () => {
    let [ada] = await settled("ada@example.com") as [string];
    at(6);
    expect(await next(ada)).toBeNull();
    at(8);
    const rating = await next(ada);
    expect(rating).toEqual({ id: rating.id, kind: "rating", question: "" });
    expect((await next(ada)).id).toBe(rating.id); // Still there on another visit.
    expect((await answer(ada, rating.id, { stars: 4, message: "" })).status).toBe(200);
    expect(await next(ada)).toBeNull();
    at(14);
    expect(await next(ada)).toBeNull();
    at(15.1);
    const thanks = await next(ada); // No question is open, so the next in line takes its place.
    expect(thanks).toMatchObject({ kind: "thanks", title: "", voice: null });
    await answer(ada, thanks.id, { read: true });
    at(23);
    ada = await again("ada@example.com");
    expect(await next(ada)).toBeNull(); // Neither a rating nor thanks comes round so soon.
    at(30);
    expect((await next(ada)).kind).toBe("rating");
    at(33.1); // Left alone, it goes away by itself.
    expect(await next(ada)).toBeNull();
  });
  it("counts stars without a name, and sends words with an email as feedback", async () => {
    const [ada, owner] = await settled("ada@example.com", OWNER) as [string, string];
    const { id } = await next(ada);
    expect((await answer(ada, id, { stars: 9 })).status).toBe(400);
    expect((await answer(owner, id, { stars: 1 })).status).toBe(404);
    await answer(ada, id, { stars: 2, message: "Larger words please" });
    await answer(ada, id, { stars: 5, message: "Twice" });
    expect((await env.MAIN_DB.prepare("SELECT * FROM ratings").all()).results).toEqual([{ month: "2026-12", stars: 2, people: 1 }]);
    expect((await env.MAIN_DB.prepare("SELECT message FROM feedback").all()).results).toEqual([{ message: "Larger words please" }]);
    const kept = await env.MAIN_DB.prepare("SELECT * FROM weekly_messages").first<Record<string, unknown>>();
    expect(Object.keys(kept!)).toEqual(["id", "user_id", "kind", "about_id", "sent_at", "seen_at", "outcome", "answered_at"]);
    expect((await (await call("/api/admin/touch", { cookie: owner })).json<any>()).ratings).toBeNull(); // Too few to show.
    await env.MAIN_DB.prepare("INSERT INTO ratings VALUES ('2026-12', 5, 2)").run();
    expect((await (await call("/api/admin/touch", { cookie: owner })).json<any>()).ratings).toEqual([0, 1, 0, 0, 2]);
  });
  it("rests for four weeks after two are closed in a row", async () => {
    let [ada] = await settled("ada@example.com") as [string];
    await answer(ada, (await next(ada)).id, { closed: true });
    at(16);
    await answer(ada, (await next(ada)).id, { closed: true });
    at(40);
    ada = await again("ada@example.com");
    expect(await next(ada)).toBeNull();
    at(45);
    expect((await next(ada)).kind).toBe("rating");
  });
  it("never comes on the same day as an invitation to upgrade", async () => {
    const [ada, ben] = await settled("ada@example.com", "ben@example.com") as [string, string];
    await openShop("ada@example.com", "ben@example.com");
    await env.MAIN_DB.prepare("UPDATE profiles SET reflections_written = 8").run();
    expect((await (await send("/invite", ada)).json<any>()).kind).toBe("fewLeft");
    expect(await next(ada)).toBeNull();
    expect((await next(ben)).kind).toBe("rating");
    expect(await (await send("/invite", ben)).json()).toBeNull();
    at(9.1);
    expect((await next(ada)).kind).toBe("rating");
    // Ben left the page a day ago, so the invitation may come.
    expect((await (await send("/invite", ben)).json<any>())?.kind).toBe("fewLeft");
  });
  it("stops for someone who switches it off, and for everyone when the owner does", async () => {
    const [ada, ben, owner] = await settled("ada@example.com", "ben@example.com", OWNER) as [string, string, string];
    await next(ada);
    await send("/me/switches", ada, { name: "checkIns", on: false }, "PUT");
    expect(await next(ada)).toBeNull();
    const { settings } = await (await call("/api/admin/touch", { cookie: owner })).json<any>();
    const body = { ...settings, voiceId: null, rating: "How are we doing?", turn: ["thanks", "rating", "question", "news"] };
    expect((await send("/admin/touch", owner, { ...body, turn: ["thanks"] }, "PUT")).status).toBe(400);
    expect((await send("/admin/touch", ben, body, "PUT")).status).toBe(403);
    expect((await send("/admin/touch", owner, { ...body, on: false }, "PUT")).status).toBe(200);
    expect(await next(ben)).toBeNull();
    await send("/admin/touch", owner, body, "PUT");
    expect((await next(ben)).kind).toBe("thanks");
    expect((await send("/me/switches", ben, { name: "constructor", on: false }, "PUT")).status).toBe(400);
  });
});

describe("questions", () => {
  it("counts choices without saying whose they are, then becomes news", async () => {
    const [ada, ben, cat, owner] = await settled("ada@example.com", "ben@example.com", "cat@example.com", OWNER) as [string, string, string, string];
    expect((await send("/admin/polls", owner, { ...poll, choices: ["One", ""] })).status).toBe(400);
    expect((await send("/admin/polls", ada, poll)).status).toBe(403);
    const { id } = await (await send("/admin/polls", owner, poll)).json<{ id: string }>();
    const cards = [await next(ada), await next(ben), await next(cat)];
    expect(cards[0]).toMatchObject({ kind: "question", question: poll.question, choices: poll.choices });
    expect((await answer(ada, cards[0].id, { choice: 2 })).status).toBe(400);
    await answer(ada, cards[0].id, { choice: 1 });
    await answer(ada, cards[0].id, { choice: 0 }); // Only the first answer counts.
    await answer(ben, cards[1].id, { choice: 1 });
    const asked = async () => (await (await call("/api/admin/polls", { cookie: owner })).json<any>())[0];
    expect(await asked()).toMatchObject({ answers: 2, results: null });
    expect((await send(`/admin/polls/${id}/news`, owner)).status).toBe(409);
    await answer(cat, cards[2].id, { choice: 0 });
    expect(await asked()).toMatchObject({ answers: 3, results: [{ name: "Tools", votes: 1 }, { name: "Home", votes: 2 }] });

    const news = await (await send(`/admin/polls/${id}/news`, owner)).json<{ id: string }>();
    const post = await (await call(`/api/admin/posts/${news.id}`, { cookie: owner })).json<any>();
    const save = (opens: string) => send(`/admin/posts/${news.id}`, owner, { title: "The tasbih is on Home now", body: "Two of you asked, and it moved.", isFree: true, published: true, notify: false, opens }, "PUT");
    expect(post).toMatchObject({ fromPoll: true });
    expect((await save("https://elsewhere.example")).status).toBe(400);
    expect((await save("/daily/tasbih")).status).toBe(200);
    expect(await (await call(`/api/posts/${news.id}`, { cookie: ada })).json()).toMatchObject({ opens: "/daily/tasbih", results: [{ name: "Tools", votes: 1 }, { name: "Home", votes: 2 }] });
    at(16);
    // The question was answered, so it isn't asked again. Thanks is next in line, and then the news.
    const thanks = await next(ada);
    expect(thanks.kind).toBe("thanks");
    await answer(ada, thanks.id, { read: true });
    at(24);
    expect(await next(await again("ada@example.com"))).toMatchObject({ kind: "news", postId: news.id, title: "The tasbih is on Home now" });
  });
  it("only asks the people it is for, while it is open", async () => {
    const [ada, ben, owner] = await settled("ada@example.com", "ben@example.com", OWNER) as [string, string, string];
    const userId = (await env.MAIN_DB.prepare(`SELECT "id" FROM "user" WHERE "email" = 'ada@example.com'`).first<{ id: string }>())!.id;
    const tag = crypto.randomUUID();
    await env.MAIN_DB.batch([env.MAIN_DB.prepare("INSERT INTO tags (id, name, created_at) VALUES (?, 'Teachers', 0)").bind(tag), env.MAIN_DB.prepare("INSERT INTO user_tags (tag_id, user_id) VALUES (?, ?)").bind(tag, userId)]);
    const { id } = await (await send("/admin/polls", owner, { ...poll, audience: "tag", targetId: tag })).json<{ id: string }>();
    expect((await next(ben)).kind).toBe("rating");
    const card = await next(ada);
    expect(card.kind).toBe("question");
    await send(`/admin/polls/${id}/end`, owner);
    expect((await answer(ada, card.id, { choice: 0 })).status).toBe(409);
    expect(await next(ada)).toBeNull();
    expect((await send(`/admin/polls/${id}`, owner, {}, "DELETE")).status).toBe(200);
  });
});

describe("a good time", () => {
  it("is the hour someone listens on most days, once there are enough days", () => {
    const day = (n: number, hour: number) => START - 19 * HOUR - 5 * 60_000 - n * DAY_MS + hour * HOUR;
    expect(usualHour([1, 2, 3, 4].map((n) => day(n, 20)), "UTC")).toBeNull();
    // Many times on one day count once.
    expect(usualHour([...[1, 2, 3, 4, 5].map((n) => day(n, 20)), day(6, 7), day(6, 7) + 60_000, day(6, 7) + 120_000, day(6, 7) + 180_000, day(6, 7) + 240_000, day(6, 7) + 300_000], "UTC")).toBe(20);
    expect(usualHour([1, 2, 3, 4, 5].map((n) => day(n, 2)), "America/Regina")).toBe(20);
  });
  it("is never in quiet hours", () => {
    expect([allowedHour(20), allowedHour(23), allowedHour(3)]).toEqual([20, 21, 6]);
  });
  it("is worked out only for people who said yes, and goes when they change their mind", async () => {
    const [ada] = await settled("ada@example.com", "ben@example.com") as [string];
    const { results: people } = await env.MAIN_DB.prepare('SELECT "id" FROM "user"').all<{ id: string }>();
    for (const { id } of people) {
      await env.MAIN_DB.prepare("INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, time_zone, created_at) VALUES (?, ?, 'p', 'a', 'UTC', 0)").bind(`https://phone.example/${id}`, id).run();
      for (let n = 1; n <= 6; n++) await env.LISTENING_DB.prepare("INSERT INTO play_events (listen_id, user_id, episode_id, access, started_at, updated_at, start_ms, end_ms, duration_ms, seconds_listened) VALUES (?, ?, 'e', 'free', ?, ?, 0, 60000, 60000, 60)").bind(crypto.randomUUID(), id, Date.now() - n * DAY_MS + HOUR, Date.now()).run();
    }
    const hours = async () => (await env.MAIN_DB.prepare('SELECT good_hour FROM profiles f JOIN "user" u ON u."id" = f.user_id ORDER BY u."email"').all<{ good_hour: number | null }>()).results.map((row) => row.good_hour);
    await pickGoodHours(env, Date.now());
    expect(await hours()).toEqual([null, null]);
    await send("/me/switches", ada, { name: "goodTime", on: true }, "PUT");
    expect(await hours()).toEqual([20, null]);
    await send("/me/switches", ada, { name: "goodTime", on: false }, "PUT");
    expect(await hours()).toEqual([null, null]);
  });
});

describe("the weekly message on phones", () => {
  const phone = async (cookie: string, name: string, timeZone = "UTC") => {
    expect((await send("/phones", cookie, { endpoint: `https://fcm.googleapis.com/${name}`, ...PHONE_KEYS, timeZone })).status).toBe(200);
  };
  const delivery = () => {
    const reached: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => { reached.push(new Request(input as string, init as RequestInit).url.split("/").at(-1)!); return new Response(null, { status: 201 }); });
    return reached;
  };
  it("reaches only those who agreed to news, once, at their hour, and waits on Home", async () => {
    const [ada, ben, cat] = await settled("ada@example.com", "ben@example.com", "cat@example.com") as [string, string, string];
    await phone(ada, "ada-old");
    vi.setSystemTime(Date.now() + 1000);
    await phone(ada, "ada");
    await phone(ben, "ben");
    await phone(cat, "cat", "America/Regina");
    for (const cookie of [ada, cat]) await send("/me/consents", cookie, { purpose: "news", given: true }, "PUT");
    await send("/me/consents", ben, { purpose: "news", given: false }, "PUT");
    const reached = delivery();
    expect(await sendWeekly(env, Date.now(), 0)).toBe(0);
    await sendWeekly(env, Date.now() - 2 * HOUR, 40);
    expect(reached).toEqual([]);
    expect(await sendWeekly(env, Date.now(), 40)).toBe(1); // 7 PM for Ada, and 1 PM for Cat.
    await sendWeekly(env, Date.now() + 60_000, 40);
    expect(reached).toEqual(["ada"]);
    await sendWeekly(env, Date.now() + 6 * HOUR, 40);
    expect(reached).toEqual(["ada", "cat"]);
    expect((await next(ada)).kind).toBe("rating");
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM weekly_messages")).toBe(2);
    await env.MAIN_DB.prepare("UPDATE profiles SET good_hour = 9, good_time_since = 1").run();
    await sendWeekly(env, Date.now() + 8 * DAY_MS, 40);
    expect(reached).toEqual(["ada", "cat"]);
    await sendWeekly(env, Date.now() + 8 * DAY_MS - 10 * HOUR, 40);
    expect(reached).toEqual(["ada", "cat", "ada"]);
  });
  it("lets the owner's own notification wait for each person's good time", async () => {
    const [ada, ben, owner] = await settled("ada@example.com", "ben@example.com", OWNER) as [string, string, string];
    vi.setSystemTime(Date.parse("2026-12-09T12:00:00Z"));
    await phone(ada, "ada");
    await phone(ben, "ben");
    for (const cookie of [ada, ben]) await send("/me/consents", cookie, { purpose: "news", given: true }, "PUT");
    await env.MAIN_DB.prepare(`UPDATE profiles SET good_hour = 14, good_time_since = 1 WHERE user_id = (SELECT "id" FROM "user" WHERE "email" = 'ada@example.com')`).run();
    expect((await send("/admin/announcements", owner, { kind: "news", audience: "everyone", targetId: null, episodeId: null, title: "Salam", message: "A new series.", sendAt: null, atGoodTime: true })).status).toBe(201);
    const reached = delivery();
    for (const [hour, expected] of [[12, []], [14, ["ada"]], [19, ["ada", "ben"]]] as const) {
      await sendAnnouncements(env, Date.parse(`2026-12-09T${hour}:01:00Z`));
      expect(reached).toEqual(expected);
    }
  });
});
