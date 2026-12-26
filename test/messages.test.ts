import { afterEach, describe, expect, it, vi } from "vitest";
import { sendOwnerAlerts } from "../src/alerts";
import { call, count, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const NOON = Date.parse("2026-12-25T12:00:00Z");
const send = (path: string, cookie: string, body: unknown = {}, method = "POST") => call(`/api${path}`, { method, cookie, body });
const read = async (path: string, cookie: string) => (await call(`/api${path}`, { cookie })).json<any>();
const phone = (cookie: string, name: string, timeZone = "UTC") => send("/phones", cookie, { endpoint: `https://fcm.googleapis.com/${name}`, ...PHONE_KEYS, timeZone });

function delivery() {
  const reached: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => { reached.push(String(input)); return new Response(null, { status: 201 }); });
  return reached;
}

describe("questions", () => {
  it("go to the owner, and the reply comes back to that listener alone", async () => {
    const [owner, ada, ben] = [await signIn(OWNER), await signIn("ada@example.com"), await signIn("ben@example.com")];
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect((await send("/messages", ada, { message: "When is the next one?" })).status).toBe(201);
    const [first] = await read("/admin/messages", owner);
    expect(first).toMatchObject({ email: "ada@example.com", waiting: true, latest: "When is the next one?" });
    expect((await read("/me", owner)).waiting).toBe(1);

    expect((await send(`/admin/messages/${first.userId}`, owner, { message: "On Friday." })).status).toBe(201);
    expect(log.mock.calls.flat()).toContain("[reply] ada@example.com"); // No phone, so by email.
    expect((await read("/me", owner)).waiting).toBe(0);
    expect((await read("/me", ada)).hasReply).toBe(true);
    expect((await read("/messages", ada)).messages).toMatchObject([{ fromOwner: false }, { fromOwner: true, message: "On Friday." }]);
    await send("/messages/read", ada);
    expect((await read("/me", ada)).hasReply).toBe(false);

    expect(await read("/messages", ben)).toEqual({ messages: [], voices: [], blocked: false });
    expect((await call(`/api/admin/messages/${first.userId}`, { cookie: ben })).status).toBe(403);
    expect((await call("/api/messages")).status).toBe(401);
  });

  it("are limited each day, and stop from someone who is blocked", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    for (let i = 0; i < 10; i++) expect((await send("/messages", ada, { message: `Question ${i}` })).status).toBe(201);
    expect((await send("/messages", ada, { message: "One more" })).status).toBe(429);
    const [{ userId }] = await read("/admin/messages", owner);
    await send(`/admin/messages/${userId}/block`, owner, { blocked: true }, "PUT");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 86_400_000 });
    expect((await send("/messages", ada, { message: "Again" })).status).toBe(403);
    expect((await read("/me", owner)).waiting).toBe(0);
    await send(`/admin/messages/${userId}/block`, owner, { blocked: false }, "PUT");
    expect((await send("/messages", ada, { message: "Thank you" })).status).toBe(201);
    await send("/me", ada, undefined, "DELETE");
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM messages")).toBe(0);
  });
});

describe("owner alerts", () => {
  it("gather new listeners, tell the owner once about each question, and wait at night", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    const owner = await signIn(OWNER);
    await phone(owner, "owner");
    await read("/me", owner);
    const reached = delivery();
    vi.setSystemTime(NOON + 60_000);
    const ada = await signIn("ada@example.com");
    await signIn("ben@example.com");
    await sendOwnerAlerts(env, NOON + 2 * 60_000);
    expect(reached).toHaveLength(0);
    await Promise.all([sendOwnerAlerts(env, NOON + 10 * 60_000), sendOwnerAlerts(env, NOON + 10 * 60_000)]);
    expect(reached).toHaveLength(1);
    expect(await read("/admin/news", owner)).toMatchObject({ joinedCount: 2, questions: 0 });
    await send("/admin/news/seen", owner);
    expect((await read("/admin/news", owner)).joinedCount).toBe(0);

    vi.setSystemTime(NOON + 11 * 60_000);
    await send("/messages", ada, { message: "One" });
    await sendOwnerAlerts(env, NOON + 11 * 60_000);
    vi.setSystemTime(NOON + 12 * 60_000);
    await send("/messages", ada, { message: "Two" }); // Still the same unanswered conversation.
    await sendOwnerAlerts(env, NOON + 12 * 60_000);
    expect(reached).toHaveLength(2);

    const night = NOON + 11 * 3_600_000;
    vi.setSystemTime(night);
    await signIn("cy@example.com");
    await sendOwnerAlerts(env, night + 60_000);
    expect(reached).toHaveLength(2);
    await sendOwnerAlerts(env, night + 7 * 3_600_000);
    expect(reached).toHaveLength(3);
    expect(new Set(reached)).toEqual(new Set(["https://fcm.googleapis.com/owner"]));
  });

  it("stay quiet when switched off, and never go to a listener", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    await phone(ada, "ada");
    await phone(owner, "owner");
    expect((await send("/admin/alerts", owner, { signups: false, questions: false, sales: false }, "PUT")).status).toBe(200);
    const reached = delivery();
    await send("/messages", ada, { message: "One" });
    await sendOwnerAlerts(env, Date.parse("2027-01-01T12:00:00Z"));
    expect(reached).toHaveLength(0);
    expect((await read("/me", ada)).waiting).toBe(0);
  });
});
