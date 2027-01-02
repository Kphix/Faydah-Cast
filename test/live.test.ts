import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { brand } from "../brand/brand";
import type { LiveClass, LiveHome, LivePageData, Me, ToHost, ToListener } from "../shared/types";
import { arrange } from "../src/live";
import { nightly } from "../src/stats";
import { call, count, env, ORIGIN, OWNER, PHONE_KEYS, signIn } from "./helpers";

const switchable = brand.features as { liveClasses: boolean };
const level = brand.live as { tier: string };
const [usual, tier] = [switchable.liveClasses, level.tier];
const sockets: WebSocket[] = [];
let ai: () => Response;
let bodies: any[] = [];
let reached: string[] = [];
beforeEach(() => {
  [bodies, reached] = [[], []];
  switchable.liveClasses = true;
  level.tier = brand.tiers.at(-1)!.id;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
    const request = new Request(input as RequestInfo, options as RequestInit);
    if (!request.url.startsWith("https://ai.test")) { reached.push(request.url); return new Response(null, { status: 201 }); }
    bodies.push(await request.json());
    return ai();
  });
});
afterEach(async () => {
  for (const socket of sockets.splice(0)) try { socket.close(); } catch { /* Already closed. */ }
  switchable.liveClasses = usual;
  level.tier = tier;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const post = (path: string, cookie?: string, body: unknown = {}, method = "POST") => call(`/api${path}`, { method, cookie, body });
const read = async <T>(path: string, cookie: string) => (await call(`/api${path}`, { cookie })).json<T>();
const start = async (owner: string, body = {}) => (await (await post("/admin/live", owner, { title: "Patience", ...body })).json<{ id: string }>()).id;
const look = (id: string, owner: string) => read<LiveClass>(`/admin/live/${id}`, owner);
async function member(email: string, at = level.tier) {
  await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("INSERT INTO grants (id, tier, created_at) VALUES (?, ?, 0)").bind(email, at),
    env.MAIN_DB.prepare("INSERT INTO grant_people (grant_id, email) VALUES (?, ?)").bind(email, email),
  ]);
  return signIn(email);
}
async function line<T>(path: string, cookie: string) {
  const response = await call(`/api${path}`, { cookie, headers: { upgrade: "websocket", origin: ORIGIN } });
  expect(response.status).toBe(101);
  const socket = response.webSocket!;
  const messages: T[] = [];
  let code = 0;
  socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data as string) as T));
  socket.addEventListener("close", (event) => { code = event.code; });
  socket.accept();
  sockets.push(socket);
  return { socket, messages, code: () => code };
}
const type = async (id: string, cookie: string, message: string) => {
  await env.MAIN_DB.prepare("UPDATE live_messages SET created_at = created_at - 10000").run(); // So they don't have to wait between messages.
  return post(`/live/${id}/messages`, cookie, { message });
};
const sorts = (groups: unknown) => () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ groups }) } }] });
const sorted = (id: string, owner: string) => vi.waitFor(async () => { const now = await look(id, owner); expect(now.sorting).not.toBe("working"); return now; }, 3000);

test("the owner's voice reaches everyone listening, until the class ends", async () => {
  const [owner, ada] = [await signIn(OWNER), await member("ada@example.com")];
  const id = await start(owner);
  expect((await post("/admin/live", owner, { title: "Another" })).status).toBe(409);
  expect((await read<Me>("/me", ada)).live).toMatchObject({ id, title: "Patience", open: true });

  const host = await line<ToHost>(`/admin/live/${id}/line`, owner);
  const listener = await line<ToListener>(`/live/${id}/line`, ada);
  const sound = await call(`/api/live/${id}/sound`, { cookie: ada });
  expect(sound.headers.get("content-type")).toBe("audio/mpeg");
  expect(sound.headers.get("cache-control")).toContain("no-store");
  const reader = sound.body!.getReader();
  host.socket.send(new Uint8Array([1, 2, 3]));
  expect([...(await reader.read()).value!]).toEqual([1, 2, 3]);
  // Nothing a listener sends down the line is ever heard.
  listener.socket.send(new Uint8Array([9, 9, 9]));
  listener.socket.send("muted");
  host.socket.send(new Uint8Array([4]));
  expect([...(await reader.read()).value!]).toEqual([4]);
  // Someone who joins now starts with the last moments.
  const late = (await call(`/api/live/${id}/sound`, { cookie: ada })).body!.getReader();
  expect([...(await late.read()).value!].slice(0, 3)).toEqual([1, 2, 3]);
  await late.cancel();

  host.socket.send("muted");
  await vi.waitFor(() => expect(listener.messages.at(-1)).toMatchObject({ type: "state", muted: true, here: true }));
  expect((await post(`/admin/live/${id}/end`, owner)).status).toBe(200);
  expect((await reader.read()).done).toBe(true);
  await vi.waitFor(() => expect(listener.messages.at(-1)).toEqual({ type: "ended" }));
  expect((await call(`/api/live/${id}/sound`, { cookie: ada })).status).toBe(410);
  expect((await read<Me>("/me", ada)).live).toBeNull();
  expect(await look(id, owner)).toMatchObject({ mostListening: 2, endedAt: expect.any(Number) });
});

test("only the right level can join, and only the owner can give or read a class", async () => {
  const [owner, ada, free] = [await signIn(OWNER), await member("ada@example.com"), await signIn("free@example.com")];
  const id = await start(owner);
  expect((await read<Me>("/me", free)).live).toMatchObject({ open: false });
  expect((await call(`/api/live/${id}/sound`, { cookie: free })).status).toBe(402);
  expect((await type(id, free, "Hello")).status).toBe(402);
  // Members pay for the level below.
  expect(tier).toBe("premium");
  const below = await member("below@example.com", "member");
  expect((await read<Me>("/me", below)).live).toMatchObject({ open: false });
  for (const path of ["sound", "line"]) expect((await call(`/api/live/${id}/${path}`, { cookie: below, headers: { upgrade: "websocket", origin: ORIGIN } })).status).toBe(402);
  expect((await type(id, below, "Hello")).status).toBe(402);
  expect((await read<LivePageData>("/live", free)).mine).toEqual([]);
  expect((await call(`/api/live/${id}/sound`)).status).toBe(401);
  for (const [method, path] of [["GET", ""], ["POST", ""], ["GET", `/${id}`], ["GET", `/${id}/line`], ["POST", `/${id}/end`], ["POST", `/${id}/sort`], ["POST", `/${id}/mark`], ["DELETE", `/${id}`]] as const) {
    for (const cookie of [undefined, ada]) expect((await call(`/api/admin/live${path}`, { method, cookie, body: method === "GET" ? undefined : {} })).status, path).toBe(cookie ? 403 : 401);
  }
  // Another website can't open a line with someone's cookie.
  const upgrade = { upgrade: "websocket", origin: "https://elsewhere.example" };
  expect((await call(`/api/live/${id}/line`, { cookie: ada, headers: upgrade })).status).toBe(403);
  expect((await call(`/api/admin/live/${id}/line`, { cookie: owner, headers: upgrade })).status).toBe(403);

  switchable.liveClasses = false;
  expect((await read<Me>("/me", ada)).live).toBeNull();
  expect((await call(`/api/live/${id}/sound`, { cookie: ada })).status).toBe(404);
  expect((await read<Me>("/me", owner)).live).toMatchObject({ open: true });
});

test("the newest device of the owner's takes over, and a class left alone ends by itself", async () => {
  const [owner, ada] = [await signIn(OWNER), await member("ada@example.com")];
  const id = await start(owner);
  const first = await line<ToHost>(`/admin/live/${id}/line`, owner);
  const second = await line<ToHost>(`/admin/live/${id}/line`, owner);
  await vi.waitFor(() => expect(first.code()).toBe(4001));
  const listener = await line<ToListener>(`/live/${id}/line`, ada);
  await vi.waitFor(() => expect(listener.messages[0]).toMatchObject({ here: true }));
  const room = env.LIVE_ROOMS.get(env.LIVE_ROOMS.idFromName(id));
  expect(await runInDurableObject(room, (_, state) => state.storage.getAlarm())).toBeNull();
  second.socket.close();
  await vi.waitFor(() => expect(listener.messages.at(-1)).toMatchObject({ here: false }));
  expect(await runDurableObjectAlarm(room)).toBe(true);
  expect((await look(id, owner)).endedAt).not.toBeNull();
  await vi.waitFor(() => expect(listener.messages.at(-1)).toEqual({ type: "ended" }));
});

test("messages are private, limited, and sorted by the AI without names", async () => {
  const [owner, ada, ben] = [await signIn(OWNER), await member("ada@example.com"), await member("ben@example.com")];
  await post("/me/name", ada, { name: "Ada" }, "PUT");
  const id = await start(owner);
  const listener = await line<ToListener>(`/live/${id}/line`, ada);
  expect((await type(id, ada, "What is sabr?")).status).toBe(201);
  expect((await post(`/live/${id}/messages`, ada, { message: "Too soon" })).status).toBe(429);
  await type(id, ben, "Salam alaikum");
  await type(id, ben, "Please explain sabr");
  await type(id, ben, "The sound is low");
  expect((await type(id, ben, "x".repeat(301))).status).toBe(400);
  expect((await read<LivePageData>("/live", ada)).mine.map(({ message }) => message)).toEqual(["What is sabr?"]);

  // The AI repeats one, makes one up, and forgets the last.
  ai = sorts([{ kind: "greeting", heading: "", messages: [2] }, { kind: "question", heading: "What does **sabr** mean?", messages: [1, 3, 3, 77] }, { kind: "question", heading: "Again", messages: [1] }]);
  expect((await post(`/admin/live/${id}/sort`, owner)).status).toBe(200);
  const now = await sorted(id, owner);
  expect(JSON.stringify(bodies)).not.toMatch(/Ada|example\.com/);
  expect(now.groups.map(({ kind, heading, messages }) => [kind, heading, messages.length])).toEqual([["question", "What does sabr mean?", 2], ["greeting", null, 1]]);
  expect(now.unsorted.map(({ message }) => message)).toEqual(["The sound is low"]);

  const ids = now.groups[0]!.messages.map((one) => one.id);
  await post(`/admin/live/${id}/mark`, owner, { ids, as: "answered", on: true });
  await vi.waitFor(() => expect(listener.messages.at(-1)).toEqual({ type: "answered", ids: [ids[0]], answered: true }));
  expect((await read<LivePageData>("/live", ada)).mine[0]!.answered).toBe(true);

  // Ending sorts whatever is new, and keeps what was already answered.
  ai = sorts([{ kind: "comment", heading: "", messages: [4] }, { kind: "question", heading: "Sabr", messages: [1, 3] }, { kind: "greeting", heading: "", messages: [2] }]);
  await post(`/admin/live/${id}/end`, owner);
  const after = await sorted(id, owner);
  expect(after).toMatchObject({ sorting: "done", unsorted: [] });
  expect(after.groups[0]!.messages.every((one) => one.answered)).toBe(true);
  expect((await type(id, ada, "Late")).status).toBe(410);

  await post(`/admin/live/${id}/mark`, owner, { ids: [after.groups[1]!.messages[0]!.id], as: "hidden", on: true });
  expect((await look(id, owner)).hidden).toHaveLength(1);
  await post("/me", ada, undefined, "DELETE");
  expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM live_messages")).toBe(3);
  await nightly(env, Date.now() + 91 * 86_400_000);
  expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM live_messages")).toBe(0);
});

test("a problem with sorting is explained and loses nothing", async () => {
  const [owner, ada] = [await signIn(OWNER), await member("ada@example.com")];
  const id = await start(owner);
  expect((await post(`/admin/live/${id}/sort`, owner)).status).toBe(409);
  await type(id, ada, "What is sabr?");
  ai = () => new Response("3036: no", { status: 429 });
  await post(`/admin/live/${id}/sort`, owner);
  expect(await sorted(id, owner)).toMatchObject({ sorting: "failed", problem: expect.stringMatching(/tomorrow/), unsorted: [{ message: "What is sabr?" }] });
  await env.MAIN_DB.prepare("UPDATE live_classes SET sorting = 'working', sorting_at = 1").run(); // One that was lost on the way.
  expect((await look(id, owner)).sorting).toBe("failed");
  ai = sorts([{ kind: "question", heading: "", messages: [1] }]);
  expect((await post(`/admin/live/${id}/sort`, owner)).status).toBe(200);
  expect((await sorted(id, owner)).groups).toHaveLength(1);
  await post(`/admin/live/${id}/end`, owner);
  expect((await post(`/admin/live/${id}`, owner, undefined, "DELETE")).status).toBe(200);
  expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM live_messages")).toBe(0);
});

test("the most asked comes first", () => {
  const typed = [1, 2, 3, 4].map((id) => ({ id: id * 10, message: "" }));
  expect(arrange(typed, { groups: [{ kind: "question", heading: "One", messages: [1] }, { kind: "question", heading: "Two", messages: [2, 4] }, { kind: "comment", heading: "", messages: [3] }] }).map(({ ids }) => ids)).toEqual([[20, 40], [10], [30]]);
});

test("a start is told only to people who can join, agreed, and aren't asleep", async () => {
  const NOON = Date.parse("2027-01-02T12:00:00Z");
  const owner = await signIn(OWNER);
  const phone = async (cookie: string, name: string, news = true, timeZone = "UTC") => {
    await post("/phones", cookie, { endpoint: `https://fcm.googleapis.com/${name}`, ...PHONE_KEYS, timeZone });
    await env.MAIN_DB.prepare(`INSERT INTO marketing_consents (user_id, purpose, given, wording, created_at) SELECT user_id, 'news', ?, 'x', 0 FROM push_subscriptions WHERE endpoint LIKE '%/' || ?`).bind(news ? 1 : 0, name).run();
  };
  await phone(await member("ada@example.com"), "ada");
  await phone(await member("no@example.com"), "no", false);
  await phone(await member("asleep@example.com"), "asleep", true, "Asia/Tokyo");
  await phone(await signIn("free@example.com"), "free");
  vi.useFakeTimers({ toFake: ["Date"], now: NOON + 2 * 3_600_000 });
  expect((await read<LiveHome>("/admin/live", owner)).reachable).toBe(2);
  const id = await start(owner, { notify: true });
  expect(reached).toEqual(["https://fcm.googleapis.com/ada"]);
  await post(`/admin/live/${id}/end`, owner);
  reached = [];
  switchable.liveClasses = false; // While it is being tried, nobody is told.
  await start(owner, { notify: true });
  expect(reached).toEqual([]);
});
