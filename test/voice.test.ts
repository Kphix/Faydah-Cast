import { afterEach, describe, expect, it, vi } from "vitest";
import { clearVoices } from "../src/voice";
import { call, count, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const MP3 = new Uint8Array([0xff, 0xfb, 0x50, 0xc4, ...Array.from({ length: 96 }, (_, i) => i)]);
const send = (path: string, cookie: string, body: unknown = {}, method = "POST") => call(`/api${path}`, { method, cookie, body });
const read = async (path: string, cookie: string) => (await call(`/api${path}`, { cookie })).json<any>();
const upload = (cookie: string, raw: BodyInit = MP3, ms = 4000) => call(`/api/admin/voice?ms=${ms}`, { method: "POST", cookie, raw });
const record = async (cookie: string) => (await (await upload(cookie)).json<{ id: string }>()).id;
const files = async () => (await env.MEDIA.list({ prefix: "voice/" })).objects.length;
const idOf = async (owner: string, email: string): Promise<string> => (await read(`/admin/people?find=${email}`, owner))[0].id;

describe("voice messages", () => {
  it("answer one listener, and only they can play it", async () => {
    const [owner, ada, ben] = [await signIn(OWNER), await signIn("ada@example.com"), await signIn("ben@example.com")];
    vi.spyOn(console, "log").mockImplementation(() => {});
    const before = await files();
    const id = await record(owner);
    const userId = await idOf(owner, "ada@example.com");
    // Ada hasn't written, so this also starts the conversation.
    expect((await send(`/admin/messages/${userId}`, owner, { message: "", voiceId: id })).status).toBe(201);
    expect((await read("/messages", ada)).messages).toMatchObject([{ fromOwner: true, message: "", voice: { id, durationMs: 4000 } }]);
    expect((await read("/me", ada)).hasReply).toBe(true);

    const played = await call(`/api/voice/${id}`, { cookie: ada, headers: { range: "bytes=0-9" } });
    expect([played.status, played.headers.get("content-type"), (await played.arrayBuffer()).byteLength]).toEqual([206, "audio/mpeg", 10]);
    expect((await call(`/api/voice/${id}`, { cookie: ben })).status).toBe(404);
    expect((await call(`/api/voice/${id}`)).status).toBe(401);
    expect((await send(`/admin/messages/${userId}`, owner, { message: "" })).status).toBe(400);

    await call("/api/me", { method: "DELETE", cookie: ada });
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM voice_notes")).toBe(0);
    expect(await files()).toBe(before);
  });

  it("go to the people chosen, count who played them, and can be taken back", async () => {
    const [owner, ada, ben] = [await signIn(OWNER), await signIn("ada@example.com"), await signIn("ben@example.com")];
    const id = await record(owner);
    const people = await send(`/admin/voice/${id}/send`, owner, { userIds: [await idOf(owner, "ada@example.com")] });
    expect(await people.json()).toEqual({ people: 1 });
    expect((await read("/messages", ada)).voices).toMatchObject([{ id, durationMs: 4000 }]);
    expect((await read("/messages", ben)).voices).toEqual([]);
    await send(`/voice/${id}/heard`, ben);
    expect((await read("/admin/voice", owner)).sent).toMatchObject([{ id, people: 1, heard: 0 }]);
    await send(`/voice/${id}/heard`, ada);
    expect((await read("/admin/voice", owner)).sent).toMatchObject([{ id, people: 1, heard: 1 }]);
    expect((await read("/me", ada)).hasReply).toBe(true);
    await send("/messages/read", ada);
    expect((await read("/me", ada)).hasReply).toBe(false);
    await send(`/admin/voice/${id}`, owner, undefined, "DELETE");
    expect((await call(`/api/voice/${id}`, { cookie: ada })).status).toBe(404);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM voice_notes")).toBe(0);
  });

  it("tell the phones of exactly those people who take news", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-25T12:00:00Z") });
    const reached: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => { reached.push(String(input)); return new Response(null, { status: 201 }); });
    const [owner, ada, ben, cyd] = [await signIn(OWNER), await signIn("ada@example.com"), await signIn("ben@example.com"), await signIn("cyd@example.com")];
    for (const [cookie, name] of [[ada, "ada"], [ben, "ben"], [cyd, "cyd"]] as const) {
      await send("/phones", cookie, { endpoint: `https://fcm.googleapis.com/${name}`, ...PHONE_KEYS, timeZone: "UTC" });
      await send("/me/consents", cookie, { purpose: "news", given: name !== "ben" }, "PUT");
    }
    const id = await record(owner);
    await send(`/admin/voice/${id}/send`, owner, { userIds: [await idOf(owner, "ada@example.com"), await idOf(owner, "ben@example.com")] });
    expect(reached).toEqual(["https://fcm.googleapis.com/ada"]);
    // They aren't mixed in with the notifications the owner wrote.
    expect((await read("/admin/announcements", owner)).sent).toEqual([]);
  });

  it("welcome new listeners only, until switched off", async () => {
    const [owner, early] = [await signIn(OWNER), await signIn("early@example.com")];
    const first = await record(owner);
    await send("/admin/voice/welcome", owner, { voiceId: first, on: true }, "PUT");
    const ada = await signIn("ada@example.com");
    expect((await read("/messages", ada)).voices).toMatchObject([{ id: first }]);
    expect((await read("/messages", early)).voices).toEqual([]);

    const second = await record(owner);
    await send("/admin/voice/welcome", owner, { voiceId: second, on: true }, "PUT");
    expect((await call(`/api/voice/${first}`, { cookie: ada })).status).toBe(200);
    expect((await read("/messages", await signIn("ben@example.com"))).voices).toMatchObject([{ id: second }]);
    await send("/admin/voice/welcome", owner, { voiceId: second, on: false }, "PUT");
    expect((await read("/messages", await signIn("cyd@example.com"))).voices).toEqual([]);
  });

  it("are the owner's alone to record, must be real recordings, and unused ones are cleared", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    expect((await upload(ada)).status).toBe(403);
    expect((await call("/api/admin/voice", { cookie: ada })).status).toBe(403);
    expect((await upload(owner, "<html>not audio</html>")).status).toBe(400);
    expect((await upload(owner, MP3, 400)).status).toBe(400);
    expect((await upload(owner, MP3, 10 * 60_000)).status).toBe(400);
    expect((await upload(owner, new Uint8Array(3_000_001).fill(255))).status).toBe(413);
    await record(owner);
    await clearVoices(env, Date.now());
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM voice_notes")).toBe(1);
    await clearVoices(env, Date.now() + 2 * 86_400_000);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM voice_notes")).toBe(0);
  });
});
