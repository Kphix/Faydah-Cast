import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { brand } from "../brand/brand";
import { homeLayout } from "../shared/home";
import type { AdminEpisode, KidsStories, Me } from "../shared/types";
import { addEpisode, call, count, env, OWNER, signIn } from "./helpers";

const usual = brand.features.kidsStories;
const turn = (on: boolean) => { (brand.features as { kidsStories: boolean }).kidsStories = on; };
beforeEach(() => turn(true));
afterEach(() => turn(usual));

const read = async <T>(path: string, cookie?: string) => (await call(`/api${path}`, { cookie })).json() as Promise<T>;
const status = async (path: string, cookie?: string) => (await call(`/api${path}`, { cookie })).status;
const leave = async (cookie: string, code: string) => (await call("/api/kids/leave", { method: "POST", cookie, body: { code } })).status;
const setCode = async (cookie: string, code: string, old?: string) => (await call("/api/kids/code", { method: "PUT", cookie, body: { code, old } })).status;
const age = () => env.MAIN_DB.prepare('UPDATE "session" SET "createdAt" = ?').bind(new Date(Date.now() - 3_600_000).toISOString()).run();

describe("Children's stories", () => {
  it("show in Kids stories and nowhere else", async () => {
    const cookie = await signIn("mum@example.com");
    const [story, episode] = [await addEpisode({ childAges: "5-8" }), await addEpisode()];
    const { stories } = await read<KidsStories>("/kids", cookie);
    expect(stories.map(({ id, ages }) => [id, ages])).toEqual([[story, "5-8"]]);
    const home = await read<{ latest: { id: string }[]; shows: { id: string }[] }>("/home", cookie);
    expect(home.latest.map(({ id }) => id)).toEqual([episode]);
    expect(home.shows).toHaveLength(1);
    expect((await read<{ shows: unknown[] }>("/browse", cookie)).shows).toHaveLength(1);
    expect(await status(`/episodes/${story}`, cookie)).toBe(404);
    expect(JSON.stringify(await read("/search?q=episode", cookie))).not.toContain(story);
    expect(JSON.stringify(await read("/updates", cookie))).not.toContain(story);
    expect((await call("/api/listens", { method: "POST", cookie, body: { id: crypto.randomUUID(), episodeId: story, startMs: 0, positionMs: 1000, heardMs: 1000 } })).status).not.toBe(200);
  });
  it("keep a show in the lists while it also holds ordinary episodes", async () => {
    await addEpisode({ childAges: "5-8" });
    const mixed = await addEpisode({ childAges: "9-12" });
    const show = (await env.MAIN_DB.prepare("SELECT show_id FROM episodes WHERE id = ?").bind(mixed).first<{ show_id: string }>())!.show_id;
    await env.MAIN_DB.prepare("INSERT INTO episodes (id, show_id, title, status, publish_at, created_at, updated_at) VALUES (?, ?, 'For all', 'published', 1, 0, 0)").bind(crypto.randomUUID(), show).run();
    expect((await read<{ shows: { id: string }[] }>("/home")).shows.map(({ id }) => id)).toEqual([show]);
  });
  it("leave out drafts, stories to come, and ones only members can play", async () => {
    const cookie = await signIn("mum@example.com");
    await addEpisode({ childAges: "5-8", published: false });
    await addEpisode({ childAges: "5-8", publishAt: Date.now() + 3_600_000 });
    const locked = await addEpisode({ childAges: "5-8", isFree: false });
    expect(await read<KidsStories>("/kids", cookie)).toEqual({ stories: [], locked: 1 });
    expect(await status(`/audio/${locked}`, cookie)).toBe(402);
    expect((await call(`/api/kids/plays/${locked}`, { method: "POST", cookie, body: {} })).status).toBe(404);
  });
  it("are only for the owner until they are switched on", async () => {
    turn(false);
    const story = await addEpisode({ childAges: "5-8" });
    const [mum, owner] = [await signIn("mum@example.com"), await signIn(OWNER)];
    expect((await read<Me>("/me", mum)).kids).toBeNull();
    expect((await read<KidsStories>("/kids", mum)).stories).toEqual([]);
    expect(await status(`/audio/${story}`, mum)).toBe(404);
    expect((await read<Me>("/me", owner)).kids).toEqual({ hasCode: false });
    expect((await read<KidsStories>("/kids", owner)).stories).toHaveLength(1);
    expect(await status(`/audio/${story}`, owner)).toBe(200);
    turn(true);
    expect((await read<Me>("/me", mum)).kids).toEqual({ hasCode: false });
    expect(await status(`/audio/${story}`, mum)).toBe(200);
  });
  it("count plays without saying whose", async () => {
    const [mum, owner] = [await signIn("mum@example.com"), await signIn(OWNER)];
    const story = await addEpisode({ childAges: "5-8" });
    for (let i = 0; i < 2; i++) expect((await call(`/api/kids/plays/${story}`, { method: "POST", cookie: mum, body: {} })).status).toBe(200);
    expect(await read(`/admin/episodes/${story}/story-plays`, owner)).toEqual({ days: 30, plays: 2 });
    expect(await status(`/admin/episodes/${story}/story-plays`, mum)).not.toBe(200);
    expect(await count(env.LISTENING_DB, "SELECT COUNT(*) AS n FROM play_events")).toBe(0);
  });
});

describe("The parent's code", () => {
  it("is needed to leave, and is never kept as it was typed", async () => {
    const cookie = await signIn("mum@example.com");
    expect(await setCode(cookie, "12345")).toBe(400);
    expect(await setCode(cookie, "2580")).toBe(200);
    expect(await leave(cookie, "1111")).toBe(403);
    expect(await leave(cookie, "2580")).toBe(200);
    const { code_hash } = (await env.MAIN_DB.prepare("SELECT code_hash FROM kids_codes").first<{ code_hash: string }>())!;
    expect(code_hash).not.toContain("2580");
  });
  it("stops someone who keeps guessing, even when they then guess right", async () => {
    const cookie = await signIn("mum@example.com");
    await setCode(cookie, "2580");
    for (let i = 0; i < 5; i++) expect(await leave(cookie, `000${i}`)).toBe(403);
    expect(await leave(cookie, "2580")).toBe(429);
    await env.MAIN_DB.prepare("UPDATE kids_codes SET wrong_at = wrong_at - 400000").run();
    expect(await leave(cookie, "2580")).toBe(200);
  });
  it("changes with the old one, or straight after signing in again", async () => {
    let cookie = await signIn("mum@example.com");
    await setCode(cookie, "2580");
    await age();
    expect(await setCode(cookie, "1234")).toBe(400);
    expect(await setCode(cookie, "1234", "9999")).toBe(403);
    expect(await setCode(cookie, "1234", "2580")).toBe(200);
    cookie = await signIn("mum@example.com", { finish: false });
    expect(await setCode(cookie, "4321")).toBe(200);
    expect(await leave(cookie, "4321")).toBe(200);
  });
  it("goes with the account", async () => {
    const cookie = await signIn("mum@example.com");
    await setCode(cookie, "2580");
    await call("/api/me", { method: "DELETE", cookie });
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM kids_codes")).toBe(0);
  });
});

describe("Marking a story for children", () => {
  it("saves the age group and questions, and refuses an unknown group", async () => {
    const owner = await signIn(OWNER);
    const id = await addEpisode();
    const episode = await read<AdminEpisode>(`/admin/episodes/${id}`, owner);
    const put = (body: object) => call(`/api/admin/episodes/${id}`, { method: "PUT", cookie: owner, body: { ...episode, ...body } });
    expect((await put({ childAges: "3-4" })).status).toBe(400);
    expect((await put({ childQuestions: ["a", "b", "c"] })).status).toBe(400);
    const saved = await (await put({ childAges: "9-12", childQuestions: ["What would you have done?", " "] })).json() as AdminEpisode;
    expect([saved.childAges, saved.childQuestions]).toEqual(["9-12", ["What would you have done?"]]);
    const added = await (await call(`/api/admin/shows/${saved.showId}/episodes`, { method: "POST", cookie: owner, body: { title: "Next" } })).json() as AdminEpisode;
    expect(added.childAges).toBe("9-12");
    expect(((await (await put({ childAges: null })).json()) as AdminEpisode).childAges).toBeNull();
  });
});

it("puts Kids stories under Keep listening on a home page arranged before it existed", () => {
  expect(homeLayout({ order: ["shows", "keep", "latest"], hidden: [] }).order.slice(0, 5)).toEqual(["hijri", "shows", "keep", "kids", "latest"]);
});
