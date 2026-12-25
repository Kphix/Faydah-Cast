import { afterEach, describe, expect, it, vi } from "vitest";
import type { GivenAccess, Me } from "../shared/types";
import { addEpisode, call, count, env, OWNER, signIn } from "./helpers";

const DAY = 86_400_000;
afterEach(() => { vi.useRealTimers(); });

const give = (cookie: string, email: string, expiresAt: number | null = null, tier = "member") => call("/api/admin/access", { method: "POST", cookie, body: { email, tier, expiresAt } });
const list = async (cookie: string) => (await call("/api/admin/access", { cookie })).json<GivenAccess[]>();
const me = async (cookie: string) => (await call("/api/me", { cookie })).json<Me>();
const listen = (cookie: string, id: string) => call(`/api/audio/${id}`, { cookie }).then((response) => response.arrayBuffer().then(() => response.status));

describe("private access", () => {
  it("starts when someone joins with that email, however it was typed", async () => {
    const owner = await signIn(OWNER);
    const paid = await addEpisode({ isFree: false });
    expect((await give(owner, "  Ada@Example.com ")).status).toBe(200);
    expect(await list(owner)).toMatchObject([{ email: "ada@example.com", tier: "member", expiresAt: null, joined: false }]);

    const ada = await signIn("ada@example.com");
    const grace = await signIn("grace@example.com");
    expect(await list(owner)).toMatchObject([{ joined: true }]);
    expect(await me(ada)).toMatchObject({ paying: true, isAdmin: false, access: { tier: "member", expiresAt: null } });
    expect(await me(grace)).toMatchObject({ paying: false, access: null });
    expect([await listen(ada, paid), await listen(grace, paid)]).toEqual([200, 402]);
    expect((await call("/api/me/font", { method: "PUT", cookie: ada, body: { font: "rubik" } })).status).toBe(200);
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
    expect(await me(ada)).toMatchObject({ paying: false, access: null });

    // Giving again replaces what they had, so there is only ever one to remove.
    await give(owner, "ada@example.com");
    expect(await listen(ada, paid)).toBe(200);
    const [given, ...others] = await list(owner);
    expect(others).toEqual([]);
    expect((await call(`/api/admin/access/${given!.id}`, { method: "DELETE", cookie: owner })).status).toBe(200);
    expect(await listen(ada, paid)).toBe(402);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM admin_log WHERE target = 'ada@example.com'")).toBe(3);
  });

  it("refuses bad details, and anyone but the owner", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    expect((await give(owner, "ada")).status).toBe(400);
    expect((await give(owner, "ada@example.com", null, "owner")).status).toBe(400);
    expect((await give(owner, "ada@example.com", Date.now() - 1000)).status).toBe(400);
    expect((await call("/api/admin/access", { method: "POST", cookie: owner, body: { email: "ada@example.com", tier: "member" } })).status).toBe(400);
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
