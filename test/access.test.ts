import { afterEach, describe, expect, it, vi } from "vitest";
import type { Given, Me } from "../shared/types";
import { addEpisode, call, count, env, OWNER, signIn } from "./helpers";

const DAY = 86_400_000;
afterEach(() => { vi.useRealTimers(); });

const give = (cookie: string, email: string, expiresAt: number | null = null, tier = "member") => call("/api/admin/access", { method: "POST", cookie, body: { emails: [email], tier, groupIds: [], episodeIds: [], expiresAt } });
const list = async (cookie: string) => (await call("/api/admin/access", { cookie })).json<Given[]>();
const me = async (cookie: string) => (await call("/api/me", { cookie })).json<Me>();
const listen = (cookie: string, id: string) => call(`/api/audio/${id}`, { cookie }).then((response) => response.arrayBuffer().then(() => response.status));

describe("private access", () => {
  it("starts when someone joins with that email, however it was typed", async () => {
    const owner = await signIn(OWNER);
    const paid = await addEpisode({ isFree: false });
    expect((await give(owner, "  Ada@Example.com ")).status).toBe(200);
    expect(await list(owner)).toMatchObject([{ tier: "member", expiresAt: null, people: [{ email: "ada@example.com", joined: false }] }]);

    const ada = await signIn("ada@example.com");
    const grace = await signIn("grace@example.com");
    expect(await list(owner)).toMatchObject([{ people: [{ joined: true }] }]);
    expect(await me(ada)).toMatchObject({ paying: true, trackers: true, isAdmin: false, access: { tier: "member", expiresAt: null } });
    expect(await me(grace)).toMatchObject({ paying: false, trackers: false, access: null });
    expect([await listen(ada, paid), await listen(grace, paid)]).toEqual([200, 402]);
    expect((await call("/api/me/font", { method: "PUT", cookie: ada, body: { font: "baloo" } })).status).toBe(200);
    expect((await call(`/api/episodes/${paid}/reflections`, { method: "POST", cookie: ada, body: { positionMs: 0, message: "" } })).status).toBe(201);

    // Counted, but not as someone who paid.
    const beat = (cookie: string) => call("/api/listens", { method: "POST", cookie, body: { listenId: crypto.randomUUID(), episodeId: paid, startMs: 0, positionMs: 0, secondsListened: 0 } });
    expect([(await beat(ada)).status, (await beat(grace)).status]).toEqual([200, 402]);
    expect(await count(env.LISTENING_DB, "SELECT COUNT(*) AS n FROM play_events WHERE access = 'gift'")).toBe(1);
  });

  it("stops on the end date, and straight away when removed", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    const paid = await addEpisode({ isFree: false });
    await give(owner, "ada@example.com", Date.now() + DAY);
    expect(await listen(ada, paid)).toBe(200);
    vi.useFakeTimers({ now: Date.now() + DAY + 1000, toFake: ["Date"] });
    expect(await listen(ada, paid)).toBe(402);
    expect(await me(ada)).toMatchObject({ paying: false, trackers: false, access: null });

    await give(owner, "ada@example.com");
    expect(await listen(ada, paid)).toBe(200);
    const [given] = await list(owner);
    expect((await call(`/api/admin/access/${given!.id}`, { method: "DELETE", cookie: owner })).status).toBe(200);
    expect(await listen(ada, paid)).toBe(402);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM admin_log WHERE target = 'ada@example.com'")).toBe(3);
  });

  it("refuses bad details, and anyone but the owner", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    expect((await give(owner, "ada")).status).toBe(400);
    expect((await give(owner, "ada@example.com", null, "owner")).status).toBe(400);
    expect((await give(owner, "ada@example.com", Date.now() - 1000)).status).toBe(400);
    expect((await call("/api/admin/access", { method: "POST", cookie: owner, body: { emails: ["ada@example.com"], tier: "member", groupIds: [], episodeIds: [] } })).status).toBe(400);
    // Someone with access is still not an owner, so can't pass it on.
    await give(owner, "ada@example.com");
    expect((await give(ada, "grace@example.com")).status).toBe(403);
    expect((await list(owner)).length).toBe(1);
  });

  it("is forgotten when they delete their account", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    await give(owner, "ada@example.com");
    await call("/api/me", { method: "DELETE", cookie: ada });
    expect(await list(owner)).toEqual([]);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM admin_log WHERE target LIKE '%ada%'")).toBe(0);
  });
});

describe("tags, groups and segments", () => {
  const put = (cookie: string, path: string, body: unknown) => call(`/api/admin/${path}`, { method: "PUT", cookie, body });
  const post = (cookie: string, path: string, body: unknown) => call(`/api/admin/${path}`, { method: "POST", cookie, body });
  const read = async (cookie: string, path: string) => (await call(`/api/${path}`, { cookie })).json<any>();
  const idOf = async (owner: string, email: string) => (await read(owner, `admin/people?find=${email}`))[0].id as string;

  it("opens a group of episodes for a tag, including ones added later, and only while the tag lasts", async () => {
    const [owner, ada, grace] = [await signIn(OWNER), await signIn("ada@example.com"), await signIn("grace@example.com")];
    const [first, second, other] = [await addEpisode({ isFree: false }), await addEpisode({ isFree: false }), await addEpisode({ isFree: false })];
    const [groupId, tagId] = [crypto.randomUUID(), crypto.randomUUID()];
    expect((await put(owner, `episode-groups/${groupId}`, { name: "Ramadan", episodeIds: [first] })).status).toBe(200);
    expect((await put(owner, `tags/${tagId}`, { name: "Students", groupIds: [groupId], episodeIds: [], expiresAt: Date.now() + DAY })).status).toBe(200);
    expect(await listen(ada, first)).toBe(402);
    await post(owner, `tags/${tagId}/people`, { userIds: [await idOf(owner, "ada")], on: true });
    expect([await listen(ada, first), await listen(ada, second), await listen(grace, first)]).toEqual([200, 402, 402]);
    await put(owner, `episode-groups/${groupId}`, { name: "Ramadan", episodeIds: [first, second] });
    expect([await listen(ada, second), await listen(ada, other)]).toEqual([200, 402]);
    expect((await read(ada, "library")).opened.map((e: { id: string }) => e.id).sort()).toEqual([first, second].sort());
    expect(await me(ada)).toMatchObject({ paying: false });
    expect(JSON.stringify([await me(ada), await read(ada, "library")])).not.toContain("Students"); // Tags are the owner's business.
    expect((await put(owner, `tags/${crypto.randomUUID()}`, { name: "students", groupIds: [], episodeIds: [], expiresAt: null })).status).toBe(409);
    vi.useFakeTimers({ now: Date.now() + 2 * DAY, toFake: ["Date"] });
    expect(await listen(ada, first)).toBe(402);
  });

  it("gives several people single episodes at once, and removes them together or one by one", async () => {
    const [owner, ada, grace] = [await signIn(OWNER), await signIn("ada@example.com"), await signIn("grace@example.com")];
    const id = await addEpisode({ isFree: false });
    const body = { emails: ["Ada@example.com", "grace@example.com", "later@example.com"], tier: null, groupIds: [], episodeIds: [id], expiresAt: null };
    expect((await post(owner, "access", { ...body, episodeIds: [] })).status).toBe(400);
    expect((await post(owner, "access", { ...body, emails: [] })).status).toBe(400);
    expect((await post(owner, "access", body)).status).toBe(200);
    expect([await listen(ada, id), await listen(grace, id), await listen(await signIn("later@example.com"), id)]).toEqual([200, 200, 200]);
    const [given] = await list(owner);
    expect(given!.people).toHaveLength(3);
    await call(`/api/admin/access/${given!.id}?email=ada@example.com`, { method: "DELETE", cookie: owner });
    expect([await listen(ada, id), await listen(grace, id)]).toEqual([402, 200]);
    await call(`/api/admin/access/${given!.id}`, { method: "DELETE", cookie: owner });
    expect(await listen(grace, id)).toBe(402);
    expect(await list(owner)).toEqual([]);
  });

  it("combines filters, and works out a segment afresh each time", async () => {
    const owner = await signIn(OWNER);
    for (const name of ["ada", "grace", "cy"]) await signIn(`${name}@example.com`);
    const [ada, grace, cy] = [await idOf(owner, "ada"), await idOf(owner, "grace"), await idOf(owner, "cy@")];
    const now = Date.now();
    await env.LISTENING_DB.batch([[ada, now], [grace, now - 40 * DAY]].map(([id, at]) => env.LISTENING_DB.prepare("INSERT INTO listener_stats VALUES (?, ?, 0, 60, 0)").bind(id, at)));
    const tagId = crypto.randomUUID();
    await put(owner, `tags/${tagId}`, { name: "Teachers", groupIds: [], episodeIds: [], expiresAt: null });
    await post(owner, `tags/${tagId}/people`, { userIds: [ada, cy], on: true });
    await give(owner, "cy@example.com");
    const find = async (query: string) => ((await read(owner, `admin/people?${query}`)) as { id: string }[]).map(({ id }) => id).sort();
    expect(await find("activity=active")).toEqual([ada]);
    expect(await find("activity=quiet")).toEqual([grace]);
    expect(await find(`activity=never&tagId=${tagId}`)).toEqual([cy]);
    expect(await find(`level=free&tagId=${tagId}`)).toEqual([ada]);
    expect(await find("find=teach")).toEqual([ada, cy].sort());

    const segmentId = crypto.randomUUID();
    expect((await put(owner, `segments/${segmentId}`, { name: "All", filter: {} })).status).toBe(400);
    await put(owner, `segments/${segmentId}`, { name: "Gone quiet", filter: { activity: "quiet" } });
    expect(await read(owner, "admin/segments")).toMatchObject([{ name: "Gone quiet", people: 1 }]);
    expect(await find(`segmentId=${segmentId}&find=ada`)).toEqual([]);
    await env.LISTENING_DB.prepare("UPDATE listener_stats SET last_active_at = 5").run();
    expect(await find(`segmentId=${segmentId}`)).toEqual([ada, grace].sort());
    await call(`/api/admin/segments/${segmentId}`, { method: "DELETE", cookie: owner });
    expect(await find(`segmentId=${segmentId}`)).toEqual([]);

    expect(await read(owner, `admin/members/${cy}`)).toMatchObject({ tags: [{ name: "Teachers" }], access: { tier: "member" }, given: [{ tier: "member" }] });
  });
});
