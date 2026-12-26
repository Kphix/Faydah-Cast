import { afterEach, describe, expect, it, vi } from "vitest";
import { brand } from "../brand/brand";
import { sendAnnouncements, wakingTime } from "../src/announcements";
import { decode, encode, lock } from "../src/push";
import { addEpisode, call, count, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const send = (path: string, cookie: string, body: unknown = {}, method = "POST") => call(`/api${path}`, { method, cookie, body });
const draft = { kind: "news", audience: "everyone", targetId: null, episodeId: null, title: "Assalamu alaikum", message: "A new series starts today.", sendAt: null };
const NOON = Date.parse("2026-12-25T12:00:00Z");

let phones = 0;
async function listener(email: string, kinds: string[], timeZone = "UTC") {
  const cookie = await signIn(email);
  const endpoint = `https://fcm.googleapis.com/${email}/${phones++}`;
  expect((await send("/phones", cookie, { endpoint, ...PHONE_KEYS, timeZone })).status).toBe(200);
  for (const purpose of kinds) expect((await send("/me/consents", cookie, { purpose, given: true }, "PUT")).status).toBe(200);
  return { cookie, endpoint };
}

/** Stands in for the companies that deliver to phones. */
function delivery(answer: (address: string) => number = () => 201) {
  const reached: string[] = [];
  const bodies: Uint8Array[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as string, init as RequestInit);
    reached.push(request.url);
    bodies.push(new Uint8Array(await request.arrayBuffer()));
    return new Response(null, { status: answer(request.url) });
  });
  return { reached, bodies };
}

/** Unlocks a message the way a phone does, written separately from the code that locks it. */
async function unlock(body: Uint8Array): Promise<string> {
  const hmac = async (key: Uint8Array, ...parts: Uint8Array[]) => {
    const secret = await crypto.subtle.importKey("raw", new Uint8Array(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return new Uint8Array(await crypto.subtle.sign("HMAC", secret, new Uint8Array(parts.flatMap((part) => [...part]))));
  };
  const text = (value: string) => new TextEncoder().encode(value);
  const [salt, theirs, locked] = [body.slice(0, 16), body.slice(21, 86), body.slice(86)];
  const mine = decode(PHONE_KEYS.p256dh);
  const jwk = { kty: "EC", crv: "P-256", x: encode(mine.slice(1, 33)), y: encode(mine.slice(33)), d: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94" };
  const own = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const other = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: other } as unknown as SubtleCryptoDeriveKeyAlgorithm, own, 256));
  const one = new Uint8Array([1]);
  const secret = await hmac(await hmac(decode(PHONE_KEYS.auth), shared), text("WebPush: info\0"), mine, theirs, one);
  const base = await hmac(salt, secret);
  const key = (await hmac(base, text("Content-Encoding: aes128gcm\0"), one)).slice(0, 16);
  const iv = (await hmac(base, text("Content-Encoding: nonce\0"), one)).slice(0, 12);
  const open = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]), locked));
  expect(open.at(-1)).toBe(2);
  return new TextDecoder().decode(open.slice(0, -1));
}

describe("notifications", () => {
  it("locks a message so the phone, and only the phone, can read it", async () => {
    expect(await unlock(await lock("When I grow up, I want to be a watermelon", PHONE_KEYS))).toBe("When I grow up, I want to be a watermelon");
  });

  it("reaches only people who agreed to that kind, and stops when they change their mind", async () => {
    const owner = await signIn(OWNER);
    const ada = await listener("ada@example.com", ["news"]);
    await listener("ben@example.com", ["episodes"]);
    await listener("cy@example.com", []);
    const { reached, bodies } = delivery();
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    expect(await (await send("/admin/announcements/reach", owner, draft)).json()).toEqual({ people: 1 });
    expect((await send("/admin/announcements", owner, draft)).status).toBe(201);
    expect(reached).toEqual([ada.endpoint]);

    const { web_push, notification } = JSON.parse(await unlock(bodies[0]!));
    expect(web_push).toBe(8030);
    expect(notification).toMatchObject({ title: draft.title, body: draft.message });
    const id = new URL(notification.navigate).searchParams.get("n");
    await Promise.all([sendAnnouncements(env, NOON + 60_000), sendAnnouncements(env, NOON + 60_000)]);
    expect(reached).toHaveLength(1);

    await call(`/api/opened/${id}`, { method: "POST", body: {} });
    const page = await (await call("/api/admin/announcements", { cookie: owner })).json<{ sent: unknown[] }>();
    expect(page.sent).toMatchObject([{ people: 1, opened: 1, waiting: 0 }]);

    await send("/me/consents", ada.cookie, { purpose: "news", given: false }, "PUT");
    expect(await (await send("/admin/announcements/reach", owner, draft)).json()).toEqual({ people: 0 });
  });

  it("waits for morning where each listener is, and can be stopped before then", async () => {
    const owner = await signIn(OWNER);
    const london = await listener("ada@example.com", ["news"], "Europe/London");
    const sydney = await listener("ben@example.com", ["news"], "Australia/Sydney"); // 11 PM there.
    const sleepy = await listener("cy@example.com", ["news"], "Australia/Sydney");
    const { reached } = delivery();
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    await send("/admin/announcements", owner, draft);
    expect(reached).toEqual([london.endpoint]);
    // Someone who says no overnight isn't woken by it in the morning.
    await send("/me/consents", sleepy.cookie, { purpose: "news", given: false }, "PUT");
    await sendAnnouncements(env, NOON + 6.9 * 3_600_000);
    expect(reached).toHaveLength(1);
    await sendAnnouncements(env, NOON + 7 * 3_600_000);
    expect(reached).toEqual([london.endpoint, sydney.endpoint]);

    const { id } = await (await send("/admin/announcements", owner, { ...draft, sendAt: NOON + 3_600_000 })).json<{ id: string }>();
    expect((await send(`/admin/announcements/${id}/stop`, owner)).status).toBe(200);
    await sendAnnouncements(env, NOON + 9 * 3_600_000);
    expect(reached).toHaveLength(2);
    expect(wakingTime(NOON, "America/Denver")).toBe(Date.parse("2026-12-25T13:00:00Z")); // 5 AM there.
  });

  it("tries again after a failure, three times at most, and forgets phones that are gone", async () => {
    const owner = await signIn(OWNER);
    await listener("ada@example.com", ["news"]);
    const gone = await listener("ben@example.com", ["news"]);
    const { reached } = delivery((address) => (address === gone.endpoint ? 410 : 500));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    await send("/admin/announcements", owner, draft);
    for (let minute = 1; minute <= 30; minute++) await sendAnnouncements(env, NOON + minute * 60_000);
    expect(reached.filter((address) => address !== gone.endpoint)).toHaveLength(3);
    expect(reached.filter((address) => address === gone.endpoint)).toHaveLength(1);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM push_subscriptions")).toBe(1);
  });

  it("chooses by access and topic, and needs a second yes to aim offers at a topic", async () => {
    const owner = await signIn(OWNER);
    const topicId = crypto.randomUUID();
    await env.MAIN_DB.prepare("INSERT INTO topics VALUES (?, 'Gratitude', 0)").bind(topicId).run();
    const ada = await listener("ada@example.com", ["news", "offers"]);
    await listener("ben@example.com", ["news", "offers"]);
    await send("/me/topics", ada.cookie, { topicIds: [topicId] }, "PUT");
    await send("/admin/access", owner, { emails: ["ada@example.com"], tier: brand.tiers[0]!.id, groupIds: [], episodeIds: [], expiresAt: null });
    const reach = async (part: object) => (await (await send("/admin/announcements/reach", owner, { ...draft, ...part })).json<{ people: number }>()).people;
    expect([await reach({}), await reach({ audience: "members" }), await reach({ audience: "free" }), await reach({ audience: "topic", targetId: topicId })]).toEqual([2, 1, 1, 1]);
    expect(await reach({ kind: "offers", audience: "topic", targetId: topicId })).toBe(0);
    await send("/me/consents", ada.cookie, { purpose: "targeting", given: true }, "PUT");
    expect(await reach({ kind: "offers", audience: "topic", targetId: topicId })).toBe(1);
  });

  it("tests on the owner's own phone, and won't link to an episode nobody can open", async () => {
    const owner = await signIn(OWNER);
    expect((await send("/admin/announcements/test", owner, draft)).status).toBe(409);
    await send("/phones", owner, { endpoint: "https://fcm.googleapis.com/mine", ...PHONE_KEYS, timeZone: "UTC" });
    await listener("ada@example.com", ["news"]);
    const { reached } = delivery();
    expect((await send("/admin/announcements/test", owner, draft)).status).toBe(200);
    expect(reached).toEqual(["https://fcm.googleapis.com/mine"]);
    expect((await send("/admin/announcements", owner, { ...draft, episodeId: await addEpisode({ published: false }) })).status).toBe(409);
    expect((await send("/phones", owner, { endpoint: "https://fcm.googleapis.com/x", p256dh: "AAAA", auth: PHONE_KEYS.auth })).status).toBe(400);
  });

  it("goes away with the account", async () => {
    const owner = await signIn(OWNER);
    const ada = await listener("ada@example.com", ["news"]);
    delivery();
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    await send("/admin/announcements", owner, draft);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM announcement_deliveries")).toBe(1);
    await call("/api/me", { method: "DELETE", cookie: ada.cookie });
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM announcement_deliveries")).toBe(0);
  });
});

describe("members list", () => {
  it("shows the owner who is listening, but never what they wrote", async () => {
    const owner = await signIn(OWNER);
    const ada = await listener("ada@example.com", ["email"]);
    await signIn("ben@example.com");
    await send("/admin/access", owner, { emails: ["ada@example.com"], tier: brand.tiers[0]!.id, groupIds: [], episodeIds: [], expiresAt: null });
    const episode = await addEpisode();
    expect((await send(`/episodes/${episode}/reflections`, ada.cookie, { positionMs: 0, message: "Only for me" })).status).toBe(201);
    await env.LISTENING_DB.prepare("INSERT INTO listener_stats SELECT ?, 5000, 2, 600, 0").bind((await env.MAIN_DB.prepare("SELECT \"id\" AS id FROM \"user\" WHERE \"email\" = 'ada@example.com'").first<{ id: string }>())!.id).run();

    const read = async (query: string) => (await call(`/api/admin/members?${query}`, { cookie: owner })).text();
    const page = await read("find=ADA");
    expect(JSON.parse(page)).toMatchObject({ total: 1, members: [{ email: "ada@example.com", minutes: 10, finished: 2, lastActiveAt: 5000, emailConsent: true, notifications: true, access: { expiresAt: null } }] });
    expect(page).not.toContain("Only for me");
    expect(JSON.parse(await read("")).total).toBe(3);
    expect(JSON.parse(await read("level=members")).total).toBe(1);
    expect(JSON.parse(await read("level=free")).total).toBe(2);
    expect(JSON.parse(await read("find=%25")).total).toBe(0);
    expect(await (await call("/api/admin/dashboard", { cookie: owner })).json()).toEqual({ accounts: 3, newThisWeek: 3, withAccess: 1, reachable: 1, feedbackThisWeek: 0, drafts: [], chapters: [] });
  });
});
