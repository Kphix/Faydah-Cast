import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AdminEpisode, Dashboard, DraftState, Episode } from "../shared/types";
import { runDrafts } from "../src/drafts";
import { cleanTag } from "../src/hashtags";
import { addEpisode, call, env, OWNER, signIn } from "./helpers";

const DRAFT = { title: "Patience in hardship", summary: "Why patience is a strength.", description: "What does patience look like?", hashtags: ["#Sabr", "Islam", "sabr", "الصبر", "patience talk", "faith", "reminder"] };
const VIDEOS = [
  { id: "a", snippet: { title: "Talk #sabr", description: "" }, statistics: { viewCount: "500" } },
  // Found by the search, but the hashtag isn't really on it.
  { id: "b", snippet: { title: "Islam in Spain", description: "#Islamic" }, statistics: { viewCount: "9000000" } },
  { id: "c", snippet: { title: "درس", description: "#الصبر" }, statistics: { viewCount: "7000" } },
];

let ai: () => Response;
let youtube = 200;
let asked: Request[] = [];
let bodies: any[] = [];
const reply = (content: string, finish_reason = "stop") => Response.json({ choices: [{ finish_reason, message: { content } }] });
const refuse = (code: number) => new Response(`${code}: no`, { status: 429 });

beforeEach(() => {
  [ai, youtube, asked, bodies] = [() => reply(JSON.stringify(DRAFT)), 200, [], []];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
    const request = new Request(input as RequestInfo, options as RequestInit);
    asked.push(request);
    const url = new URL(request.url);
    if (url.origin === "https://ai.test") {
      bodies.push(await request.json());
      return ai();
    }
    expect(url.origin).toBe("https://www.googleapis.com");
    if (youtube !== 200) return Response.json({}, { status: youtube });
    if (url.pathname.endsWith("/videos")) return Response.json({ items: VIDEOS });
    const found: Record<string, string> = { "#Sabr": "a", "#Islam": "b", "#الصبر": "c" };
    const id = found[url.searchParams.get("q")!];
    return Response.json({ items: id ? [{ id: { videoId: id } }] : [] });
  });
});
afterEach(() => vi.restoreAllMocks());

const path = (id: string) => `/api/admin/episodes/${id}/draft`;
const ask = (id: string, cookie: string) => call(path(id), { method: "POST", cookie, body: { words: "Patience is light." } });
const state = async (id: string, cookie: string) => (await call(path(id), { cookie })).json<DraftState>();
const episode = async (id: string) => (await call(`/api/episodes/${id}`)).json<Episode>();

test("a draft is written once, with its hashtags checked, and nobody sees it until it is used", async () => {
  const owner = await signIn(OWNER);
  const id = await addEpisode({ isFree: false });
  const before = await episode(id);
  expect((await ask(id, owner)).status).toBe(200);
  await Promise.all([runDrafts(env, Date.now()), runDrafts(env, Date.now())]);

  expect(bodies).toHaveLength(1);
  expect(bodies[0].messages[1].content).toContain("<transcript>\nPatience is light.\n</transcript>");
  expect(bodies[0].messages[0].content).toContain("everything you write is public");
  // Keys never go in an address, where they could end up in a log.
  expect(asked.every(({ url }) => !url.includes("key="))).toBe(true);

  const { draft, status } = await state(id, owner);
  expect(status).toBe("done");
  expect(draft!.hashtags).toEqual([
    { tag: "Sabr", views: 500, chosen: true }, { tag: "Islam", views: 0, chosen: true }, { tag: "الصبر", views: 7000, chosen: true },
    { tag: "patiencetalk", views: 0, chosen: true }, { tag: "faith", views: 0, chosen: true }, { tag: "reminder", views: 0, chosen: false },
  ]);
  expect(await episode(id)).toEqual(before);
  expect(await env.MAIN_DB.prepare("SELECT words FROM drafts").first("words")).toBeNull();

  const place = async () => (await call(`/api/admin/episodes/${id}`, { cookie: owner })).json<AdminEpisode>();
  const waiting = async () => (await (await call("/api/admin/dashboard", { cookie: owner })).json<Dashboard>()).drafts.map((one) => one.id);
  expect((await place()).post).toBe("ready");
  expect(await waiting()).toContain(id);

  const mine = { ...draft!, title: "Sabr", summary: "My own words." };
  expect((await call(path(id), { method: "PUT", cookie: owner, body: mine })).status).toBe(200);
  expect(await episode(id)).toMatchObject({ title: "Sabr", summary: "My own words.", description: DRAFT.description });
  expect(await state(id, owner)).toMatchObject({ draft: mine, used: true });
  expect((await place()).post).toBe("used");
  expect(await waiting()).not.toContain(id);
});

test("hashtags are marked as unchecked when YouTube can't be asked", async () => {
  const owner = await signIn(OWNER);
  const id = await addEpisode();
  youtube = 403;
  await ask(id, owner);
  await runDrafts(env, Date.now());
  const { hashtags } = (await state(id, owner)).draft!;
  expect(hashtags.every(({ views }) => views === null)).toBe(true);
  expect(hashtags.map(({ chosen }) => chosen)).toEqual([true, true, true, true, true, false]);
  expect(cleanTag("#Du'a & more")).toBe("Duamore");
});

test("a summary that runs over ends at a whole sentence, with no stray asterisks", async () => {
  const owner = await signIn(OWNER);
  const id = await addEpisode();
  ai = () => reply(JSON.stringify({ ...DRAFT, summary: `Why *patience* is a **strength**. ${"It goes on and on ".repeat(12)}` }));
  await ask(id, owner);
  await runDrafts(env, Date.now());
  expect((await state(id, owner)).draft!.summary).toBe("Why patience is a strength.");
});

test("problems are explained, and a busy service is asked again", async () => {
  const owner = await signIn(OWNER);
  const id = await addEpisode();
  const run = async (answer: () => Response) => {
    ai = answer;
    await ask(id, owner);
    await runDrafts(env, Date.now());
    return state(id, owner);
  };
  expect((await run(() => refuse(3036))).problem).toMatch(/Try again tomorrow/);
  expect((await run(() => refuse(5006))).problem).toMatch(/couldn't write this one/);
  expect((await run(() => reply(""))).status).toBe("failed");
  expect((await run(() => reply('{"title":"Only a title"}'))).status).toBe("failed");
  expect((await run(() => reply('{"title":', "length"))).status).toBe("failed");
  expect((await run(() => refuse(3040))).status).toBe("working");
  ai = () => reply(JSON.stringify(DRAFT));
  await runDrafts(env, Date.now());
  expect((await state(id, owner)).status).toBe("done");
});

test("only the owner can ask for, read or use a draft", async () => {
  const listener = await signIn("someone@example.com");
  const id = await addEpisode();
  for (const cookie of [undefined, listener]) {
    for (const method of ["GET", "POST", "PUT"]) {
      expect((await call(path(id), { method, cookie, body: method === "GET" ? undefined : {} })).status).toBeGreaterThanOrEqual(401);
    }
  }
  const owner = await signIn(OWNER);
  expect((await call(path(id), { method: "PUT", cookie: owner, body: DRAFT })).status).toBe(409);
  expect(asked).toHaveLength(0);
});
