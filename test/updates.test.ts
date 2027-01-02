import { afterEach, describe, expect, it, vi } from "vitest";
import { brand } from "../brand/brand";
import { daily } from "../brand/daily";
import type { AdminPost, DailyReminder, Me, PostPage, Shelves, Update } from "../shared/types";
import { nextAt } from "../src/daily";
import worker from "../src/index";
import { DAY_MS } from "../src/util";
import { addEpisode, call, count, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

const NOON = Date.UTC(2027, 0, 20, 12);
const PDF = new TextEncoder().encode("%PDF-1.7 a very short book");
const send = (path: string, cookie: string, body: unknown, method = "PUT") => call(`/api${path}`, { method, cookie, body });
const read = async <T>(path: string, cookie?: string) => (await call(`/api${path}`, { cookie })).json<T>();
const run = (at: number) => worker.scheduled({ cron: "* * * * *", scheduledTime: at, noRetry() {} } as ScheduledController, env);

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const clock = (now: number) => vi.useFakeTimers({ toFake: ["Date"], now });
/** Stands in for the companies that deliver to phones, and says which phones were reached. */
function delivery() {
  const reached: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => { reached.push(new Request(input as string, init as RequestInit).url.split("/").at(-1)!); return new Response(null, { status: 201 }); });
  return reached;
}
async function listener(email: string, { timeZone = "UTC", news = true } = {}) {
  const cookie = await signIn(email);
  await send("/phones", cookie, { endpoint: `https://fcm.googleapis.com/${email.split("@")[0]}`, ...PHONE_KEYS, timeZone }, "POST");
  if (news) await send("/me/consents", cookie, { purpose: "news", given: true });
  return cookie;
}
const settings = { title: "A title", body: "Some words", isFree: true, published: true, notify: false };
async function share(owner: string, kind: string, change: object = {}): Promise<string> {
  const { id } = await (await send("/admin/posts", owner, { kind, title: "A title" }, "POST")).json<{ id: string }>();
  if (kind === "pdf") expect((await call(`/api/admin/posts/${id}/file`, { method: "PUT", cookie: owner, raw: PDF, headers: { "content-length": String(PDF.length) } })).status).toBe(200);
  expect((await send(`/admin/posts/${id}`, owner, { ...settings, ...change })).status).toBe(200);
  return id;
}

describe("notes and PDFs", () => {
  it("are only made by the owner, and a draft is hidden from everyone else", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    for (const path of ["/admin/posts", "/admin/posts/x"]) expect((await call(`/api${path}`, { cookie: ada })).status).toBe(403);
    expect((await send("/admin/posts", ada, { kind: "note", title: "Mine" }, "POST")).status).toBe(403);
    const id = await share(owner, "note", { published: false });
    expect((await call(`/api/posts/${id}`, { cookie: ada })).status).toBe(404);
    expect((await read<Shelves>("/browse")).posts).toEqual([]);
    expect((await read<PostPage>(`/posts/${id}`, owner)).body).toBe("Some words");
  });

  it("lets a listener read and download a free PDF, but not a visitor", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    const id = await share(owner, "pdf", { title: "أذكار الصباح" });
    expect((await call(`/api/posts/${id}/file`)).status).toBe(401);
    const file = await call(`/api/posts/${id}/file?download`, { cookie: ada });
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF);
    expect(file.headers.get("content-disposition")).toBe(`attachment; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent("أذكار الصباح")}.pdf`);
    const part = await call(`/api/posts/${id}/file`, { cookie: ada, headers: { range: "bytes=0-4" } });
    expect([part.status, await part.text()]).toEqual([206, "%PDF-"]);
  });

  it("keeps members' words and files from everyone else", async () => {
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    const [note, pdf] = [await share(owner, "note", { isFree: false }), await share(owner, "pdf", { isFree: false })];
    expect(await read<PostPage>(`/posts/${note}`)).toMatchObject({ title: "A title", body: null, locked: "signIn" });
    expect(await read<PostPage>(`/posts/${note}`, ada)).toMatchObject({ body: null, locked: "members" });
    expect((await call(`/api/posts/${pdf}/file`, { cookie: ada })).status).toBe(402);
    expect(JSON.stringify([await read("/browse"), await read("/updates", ada)])).not.toContain("Some words");
    await send("/admin/access", owner, { emails: ["ada@example.com"], tier: brand.tiers[0]!.id, groupIds: [], episodeIds: [], expiresAt: null }, "POST");
    expect(await read<PostPage>(`/posts/${note}`, ada)).toMatchObject({ body: "Some words", locked: null });
    expect((await call(`/api/posts/${pdf}/file`, { cookie: ada })).status).toBe(200);
  });

  it("refuses a file that isn't a PDF, and publishing a PDF without one", async () => {
    const owner = await signIn(OWNER);
    const { id } = await (await send("/admin/posts", owner, { kind: "pdf", title: "Book" }, "POST")).json<{ id: string }>();
    expect((await send(`/admin/posts/${id}`, owner, settings)).status).toBe(409);
    const raw = new TextEncoder().encode("<html>no</html>");
    expect((await call(`/api/admin/posts/${id}/file`, { method: "PUT", cookie: owner, raw, headers: { "content-length": String(raw.length) } })).status).toBe(415);
    expect((await env.MEDIA.list({ prefix: `documents/${id}` })).objects).toEqual([]);
  });

  it("deletes its files with it", async () => {
    const owner = await signIn(OWNER);
    const id = await share(owner, "pdf");
    expect((await call(`/api/admin/posts/${id}`, { method: "DELETE", cookie: owner })).status).toBe(200);
    expect((await env.MEDIA.list({ prefix: `documents/${id}` })).objects).toEqual([]);
    expect((await read<AdminPost[]>("/admin/posts", owner))).toEqual([]);
  });

  it("notifies only members about something for members", async () => {
    clock(NOON);
    const owner = await signIn(OWNER);
    await listener("ada@example.com");
    await listener("ben@example.com");
    await send("/admin/access", owner, { emails: ["ada@example.com"], tier: brand.tiers[0]!.id, groupIds: [], episodeIds: [], expiresAt: null }, "POST");
    const reached = delivery();
    await share(owner, "note", { isFree: false, notify: true });
    expect(reached).toEqual(["ada"]);
    await share(owner, "note", { notify: true });
    expect(reached.sort()).toEqual(["ada", "ada", "ben"]);
  });
});

describe("what's new", () => {
  it("counts what arrived since they joined or last looked", async () => {
    await addEpisode({ publishAt: Date.now() - DAY_MS });
    const [owner, ada] = [await signIn(OWNER), await signIn("ada@example.com")];
    expect((await read<Me>("/me", ada)).updates).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await share(owner, "news");
    expect((await read<Me>("/me", ada)).updates).toBe(1);
    expect((await read<Update[]>("/updates", ada)).map(({ kind, unread }) => [kind, unread])).toEqual([["news", true], ["episode", false]]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await send("/me/updates-seen", ada, {});
    expect((await read<Me>("/me", ada)).updates).toBe(0);
  });

  it("reminds someone who has been away once, only if something is new, and again after another visit", async () => {
    clock(NOON);
    const ada = await listener("ada@example.com");
    await listener("ben@example.com", { news: false });
    const reached = delivery();
    await addEpisode({ publishAt: NOON - 1 });
    const later = NOON + brand.away.days * DAY_MS + 60_000;
    await run(later);
    expect(reached).toEqual([]);
    await addEpisode({ publishAt: NOON + DAY_MS });
    await run(later - 2 * 3_600_000);
    expect(reached).toEqual([]);
    await run(later);
    await run(later + DAY_MS);
    expect(reached).toEqual(["ada"]);
    vi.setSystemTime(later + 2 * DAY_MS);
    await read("/me", ada);
    await addEpisode({ publishAt: later + 3 * DAY_MS });
    await run(later + 6 * DAY_MS);
    expect(reached).toEqual(["ada", "ada"]);
  });

  it("waits for the morning", async () => {
    clock(NOON);
    await listener("ada@example.com", { timeZone: "Asia/Tokyo" });
    await addEpisode({ publishAt: NOON + 1000 });
    const reached = delivery();
    await run(NOON + 4 * DAY_MS + 3 * 3_600_000); // Midnight in Tokyo.
    expect(reached).toEqual([]);
    await run(NOON + 4 * DAY_MS + 10 * 3_600_000);
    expect(reached).toEqual(["ada"]);
  });
});

describe("daily reminders", () => {
  it("knows the next time a clock will say so, through a change of clocks", () => {
    const zone = "America/New_York";
    expect(nextAt(Date.UTC(2027, 0, 20, 11, 30), 7 * 60, zone)).toBe(Date.UTC(2027, 0, 20, 12));
    expect(nextAt(Date.UTC(2027, 0, 20, 12), 7 * 60, zone)).toBe(Date.UTC(2027, 0, 21, 12));
    expect(nextAt(Date.UTC(2027, 2, 13, 15), 7 * 60, zone)).toBe(Date.UTC(2027, 2, 14, 11)); // Clocks go forward that night.
    expect(nextAt(Date.UTC(2027, 10, 6, 15), 7 * 60, zone)).toBe(Date.UTC(2027, 10, 7, 12)); // And back.
  });

  it("comes each day at the time they chose, until they switch it off", async () => {
    clock(NOON);
    const ada = await listener("ada@example.com", { news: false });
    const reached = delivery();
    const kind = daily.reminders[0]!.id;
    expect(await (await send(`/daily-reminders/${kind}`, ada, { minute: 13 * 60, timeZone: "UTC" })).json<DailyReminder[]>()).toEqual([{ kind, minute: 780 }]);
    const due = NOON + 3_600_000;
    await run(due - 60_000);
    expect(reached).toEqual([]);
    await Promise.all([run(due), run(due)]);
    await run(due + 60_000);
    expect(reached).toEqual(["ada"]);
    await run(due + DAY_MS + 3 * 3_600_000); // Too late to be any use, so that day is skipped.
    expect(reached).toHaveLength(1);
    await run(due + 2 * DAY_MS);
    expect(reached).toHaveLength(2);
    await send(`/daily-reminders/${kind}`, ada, { minute: null });
    await run(due + 3 * DAY_MS);
    expect(reached).toHaveLength(2);
    expect((await send("/daily-reminders/other", ada, { minute: 1, timeZone: "UTC" })).status).toBe(404);
  });

  it("says a new line each day, in the language each phone uses the app in", async () => {
    clock(NOON);
    const ada = await listener("ada@example.com", { news: false });
    const relief = daily.reminders.find(({ id }) => id === "relief")!;
    expect(relief.arabic).toHaveLength(relief.lines.length);
    await send("/phones", ada, { endpoint: "https://fcm.googleapis.com/tablet", ...PHONE_KEYS, timeZone: "UTC", language: "ar" }, "POST");
    await send("/daily-reminders/relief", ada, { minute: 13 * 60, timeZone: "UTC" });
    delivery();
    const said: string[] = [];
    const encode = TextEncoder.prototype.encode;
    vi.spyOn(TextEncoder.prototype, "encode").mockImplementation(function (this: TextEncoder, text = "") { said.push(text); return encode.call(this, text); });
    for (let day = 0; day < relief.lines.length; day++) await run(NOON + 3_600_000 + day * DAY_MS);
    const sent = (lines: [string, string][]) => lines.filter(([title, under]) => said.some((text) => text.includes(JSON.stringify(title)) && text.includes(JSON.stringify(under)))).length;
    expect([sent(relief.lines), sent(relief.arabic!)]).toEqual([7, 7]);
    await send("/phones", ada, { endpoint: "https://fcm.googleapis.com/tablet", ...PHONE_KEYS, timeZone: "UTC", language: "en" }, "POST");
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE language = 'en'")).toBe(2);
  });

  it("follows them to another time zone", async () => {
    clock(NOON);
    const ada = await listener("ada@example.com", { news: false });
    await send(`/daily-reminders/${daily.reminders[0]!.id}`, ada, { minute: 13 * 60, timeZone: "UTC" });
    await send("/phones", ada, { endpoint: "https://fcm.googleapis.com/ada", ...PHONE_KEYS, timeZone: "Asia/Tokyo" }, "POST");
    expect(await count(env.MAIN_DB, "SELECT next_at AS n FROM daily_reminders")).toBe(Date.UTC(2027, 0, 21, 4));
  });
});

describe("muting", () => {
  it("stops every kind of notification until they turn it off", async () => {
    clock(NOON);
    const owner = await signIn(OWNER);
    const ada = await listener("ada@example.com");
    const reached = delivery();
    await send(`/daily-reminders/${daily.reminders[0]!.id}`, ada, { minute: 13 * 60, timeZone: "UTC" });
    await send("/me/muted", ada, { muted: true });
    expect((await read<Me>("/me", ada)).muted).toBe(true);
    await share(owner, "news", { notify: true });
    await run(NOON + 3_600_000);
    await run(NOON + 4 * DAY_MS);
    expect(reached).toEqual([]);
    await send("/me/muted", ada, { muted: false });
    await share(owner, "news", { notify: true });
    expect(reached).toEqual(["ada"]);
  });

  it("deletes their reminders with their account", async () => {
    const ada = await listener("ada@example.com");
    await send(`/daily-reminders/${daily.reminders[0]!.id}`, ada, { minute: 60, timeZone: "UTC" });
    await call("/api/me", { method: "DELETE", cookie: ada });
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM daily_reminders")).toBe(0);
  });
});

it("puts an audiobook's chapters in order", async () => {
  const [second, first] = [await addEpisode({ publishAt: 1000 }), await addEpisode({ publishAt: 2000 })];
  const show = (await env.MAIN_DB.prepare("SELECT show_id AS id FROM episodes WHERE id = ?").bind(second).first<{ id: string }>())!.id;
  await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("UPDATE shows SET is_audiobook = 1 WHERE id = ?").bind(show),
    env.MAIN_DB.prepare("UPDATE episodes SET show_id = ?, number = 1 WHERE id = ?").bind(show, first),
    env.MAIN_DB.prepare("UPDATE episodes SET number = 2 WHERE id = ?").bind(second),
  ]);
  const page = await read<{ show: { isAudiobook: boolean }; episodes: { id: string }[] }>(`/shows/${show}`);
  expect([page.show.isAudiobook, page.episodes.map(({ id }) => id)]).toEqual([true, [first, second]]);
});
