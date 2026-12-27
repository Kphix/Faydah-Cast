import { afterEach, describe, expect, it, vi } from "vitest";
import { HOME_PARTS, homeLayout } from "../shared/home";
import { addEpisode, call, env, openShop, OWNER, signIn } from "./helpers";

const DAY = 86_400_000;
const send = (path: string, method: string, cookie: string, body: unknown = {}) => call(`/api${path}`, { method, cookie, body });
const read = async (path: string, cookie?: string) => (await call(`/api${path}`, { cookie })).json<any>();
const audio = async (cookie: string, id: string) => (await call(`/api/audio/${id}`, { cookie })).status;
const saved = { title: "An episode", status: "published", publishAt: null, isFree: true };

afterEach(() => { vi.useRealTimers(); });

describe("an episode that becomes one for members", () => {
  it("is free until its date, and locked everywhere from then on", async () => {
    const [id, owner, ada] = [await addEpisode(), await signIn(OWNER), await signIn("ada@example.com")];
    const start = Date.now();
    const paidFrom = start + 3 * DAY;
    await env.MAIN_DB.batch([
      env.MAIN_DB.prepare("INSERT INTO transcripts (audio_file_id, status, draft_key, live_key, created_at, updated_at) SELECT audio_file_id, 'done', 'w', 'w', 0, 0 FROM episodes WHERE id = ?").bind(id),
    ]);
    await env.MEDIA.put("w", "[]");
    expect((await send(`/admin/episodes/${id}`, "PUT", owner, { ...saved, paidFrom })).status).toBe(200);
    expect(await read(`/episodes/${id}`)).toMatchObject({ isFree: true, paidFrom });
    expect(await audio(ada, id)).toBe(200);
    expect((await call(`/api/episodes/${id}/words`, { cookie: ada })).status).toBe(200);
    expect((await read("/updates", ada))[0]).toMatchObject({ isFree: true });

    vi.useFakeTimers({ toFake: ["Date"], now: paidFrom - 1 });
    expect(await audio(ada, id)).toBe(200);
    vi.setSystemTime(paidFrom);
    expect(await audio(ada, id)).toBe(402);
    expect((await call(`/api/episodes/${id}/words`, { cookie: ada })).status).toBe(402);
    expect(await audio(owner, id)).toBe(200);
    expect(await read(`/episodes/${id}`)).toMatchObject({ isFree: false, paidFrom: null });
    expect((await read("/updates", ada))[0]).toMatchObject({ isFree: false });
    expect(await read(`/offers?episode=${id}`, ada)).toMatchObject({ open: false });
  });

  it("refuses a day that has passed, keeps one that was announced, and forgets it when the choice changes", async () => {
    const [id, owner] = [await addEpisode(), await signIn(OWNER)];
    const put = (body: object) => send(`/admin/episodes/${id}`, "PUT", owner, { ...saved, ...body });
    const now = Date.now();
    expect((await put({ paidFrom: now - DAY })).status).toBe(400);
    expect((await put({ paidFrom: now + DAY, publishAt: now + 2 * DAY })).status).toBe(400);
    expect((await put({ paidFrom: now + DAY })).status).toBe(200);
    expect(await read(`/admin/episodes/${id}`, owner)).toMatchObject({ isFree: true, paidFrom: now + DAY });
    expect((await put({})).status).toBe(200); // A page that doesn't know about dates leaves it alone.
    vi.useFakeTimers({ toFake: ["Date"], now: now + 2 * DAY });
    expect((await put({ paidFrom: now + DAY })).status).toBe(200);
    expect(await (await put({ isFree: false, paidFrom: now + DAY })).json()).toMatchObject({ isFree: false, paidFrom: null });
  });

  it("invites free listeners with the real title and date, only in its last seven days", async () => {
    const [id, ada] = [await addEpisode(), await signIn("ada@example.com")];
    const ask = async () => (await send("/invite", "POST", ada)).json<any>();
    const start = Date.now() + 3 * DAY;
    await openShop("ada@example.com");
    await env.MAIN_DB.prepare("UPDATE episodes SET paid_from = ? WHERE id = ?").bind(start + 8 * DAY, id).run();
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    expect(await ask()).toBeNull();
    vi.setSystemTime(start + 2 * DAY);
    expect(await ask()).toMatchObject({ kind: "becomingPaid", title: "An episode", paidFrom: start + 8 * DAY });
    await env.MAIN_DB.prepare("DELETE FROM upgrade_invites").run();
    vi.setSystemTime(start + 8 * DAY);
    expect((await ask())?.kind).not.toBe("becomingPaid");
  });
});

describe("moods", () => {
  it("offers only moods with an episode people can see, unheard ones first", async () => {
    const [heard, fresh, hidden] = [await addEpisode(), await addEpisode({ publishAt: Date.now() - DAY }), await addEpisode({ published: false })];
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    const mark = (id: string, moods: unknown, status = "published") => send(`/admin/episodes/${id}`, "PUT", owner, { ...saved, status, moods });
    expect(await read("/moods", ada)).toEqual([]);
    expect((await mark(heard, ["calm", "made-up"])).status).toBe(200);
    await mark(fresh, ["calm"]);
    await mark(hidden, ["tired"], "draft");
    expect((await mark(heard, "calm")).status).toBe(400);
    expect(await read(`/admin/episodes/${heard}`, owner)).toMatchObject({ moods: ["calm"] });
    await env.LISTENING_DB.prepare("INSERT INTO playback_progress (user_id, episode_id, position_ms, finished, updated_at) SELECT ?, ?, 1, 0, 0").bind(await userId("ada@example.com"), heard).run();
    const moods = await read("/moods", ada);
    expect(moods.map((mood: any) => [mood.id, mood.episodes.map((one: any) => one.id)])).toEqual([["calm", [fresh, heard]]]);
    expect((await call("/api/moods")).status).toBe(401);
  });
});

describe("the walkthrough", () => {
  it("is offered to someone new, waits a day when put off, and stays away once hidden", async () => {
    const [ada, grace] = [await signIn("ada@example.com"), await signIn("grace@example.com")];
    const isOffered = async (cookie: string) => (await read("/me", cookie)).tour;
    expect(await isOffered(ada)).toBe(true);
    expect((await send("/me/tour", "PUT", ada, { again: true })).status).toBe(200);
    expect(await isOffered(ada)).toBe(false);
    await env.MAIN_DB.prepare("UPDATE profiles SET tour_from = tour_from - 86400000 WHERE user_id = ?").bind(await userId("ada@example.com")).run();
    expect(await isOffered(ada)).toBe(true);
    await send("/me/tour", "PUT", ada, { again: false });
    expect(await isOffered(ada)).toBe(false);
    expect(await isOffered(grace)).toBe(true);
    expect((await call("/api/me/tour", { method: "PUT", body: { again: false } })).status).toBe(401);
  });
});

describe("arranging the home page", () => {
  it("keeps each listener's own order, and ignores parts it doesn't know", async () => {
    const [ada, grace] = [await signIn("ada@example.com"), await signIn("grace@example.com")];
    expect((await send("/me/home", "PUT", ada, { order: ["latest", "nonsense", "keep"], hidden: ["shows", 5] })).status).toBe(200);
    expect((await read("/me", ada)).home).toEqual({ order: ["hijri", "latest", "keep", ...HOME_PARTS.filter((part) => !["hijri", "latest", "keep"].includes(part))], hidden: ["shows"] });
    expect((await read("/me", grace)).home).toEqual(homeLayout(null));
    expect((await send("/me/home", "PUT", ada, { order: "latest" })).status).toBe(400);
  });
});

const userId = async (email: string) => (await env.MAIN_DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?').bind(email).first<string>("id"))!;
