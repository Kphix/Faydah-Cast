import { describe, expect, it, vi } from "vitest";
import { nightly } from "../src/stats";
import { parseRange } from "../src/routes/audio";
import { addEpisode, AUDIO, call, count, DURATION_MS, env, OWNER, signIn } from "./helpers";

const beat = (cookie: string, body: Record<string, unknown>) => call("/api/listens", { method: "POST", cookie, body: { startMs: 0, ...body } });

describe("audio", () => {
  it("plays a free episode, whole or in part", async () => {
    const id = await addEpisode();
    const cookie = await signIn("ada@example.com");
    const whole = await call(`/api/audio/${id}`, { cookie });
    expect(whole.status).toBe(200);
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(AUDIO);
    const part = await call(`/api/audio/${id}`, { cookie, headers: { range: "bytes=100-199" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 100-199/1000");
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(AUDIO.slice(100, 200));
    expect(part.headers.get("cache-control")).toBe("private, no-store");
  });

  it("reads byte ranges the way browsers send them", () => {
    expect(parseRange("bytes=0-1", 1000)).toEqual({ offset: 0, length: 2 });
    expect(parseRange("bytes=500-", 1000)).toEqual({ offset: 500, length: 500 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ offset: 900, length: 100 });
    expect(parseRange("bytes=900-5000", 1000)).toEqual({ offset: 900, length: 100 });
    expect(parseRange("bytes=1000-", 1000)).toBe("unsatisfiable");
    expect(parseRange("bytes=0-1,5-6", 1000)).toBeNull();
    expect(parseRange(undefined, 1000)).toBeNull();
  });

  it("needs a signed-in listener who has seen the notice", async () => {
    const id = await addEpisode();
    expect((await call(`/api/audio/${id}`)).status).toBe(401);
    expect((await call(`/api/audio/${id}`, { cookie: "better-auth.session_token=forged.value" })).status).toBe(401);
    expect((await call(`/api/audio/${id}`, { cookie: await signIn("ada@example.com", { finish: false }) })).status).toBe(403);
  });

  it("hides drafts, scheduled episodes, hidden shows and paid episodes", async () => {
    const cookie = await signIn("ada@example.com");
    const cases: [Parameters<typeof addEpisode>[0], number][] = [
      [{ published: false }, 404], [{ publishAt: Date.now() + 60_000 }, 404], [{ showPublished: false }, 404], [{ isFree: false }, 402],
    ];
    for (const [options, status] of cases) {
      const id = await addEpisode(options);
      expect((await call(`/api/audio/${id}`, { cookie })).status).toBe(status);
      expect((await beat(cookie, { listenId: crypto.randomUUID(), episodeId: id, positionMs: 0, secondsListened: 0 })).status).toBe(status);
      if (status === 404) expect((await call(`/api/episodes/${id}`)).status).toBe(404);
    }
    const home = await (await call("/api/home")).json<{ latest: { isFree: boolean }[] }>();
    expect(home.latest.map((episode) => episode.isFree)).toEqual([false]);
  });
});

describe("listening records", () => {
  it("saves the place, and counts a repeated report once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const id = await addEpisode();
    const cookie = await signIn("ada@example.com");
    const listenId = crypto.randomUUID();
    await beat(cookie, { listenId, episodeId: id, positionMs: 0, secondsListened: 0 });
    vi.advanceTimersByTime(60_000);
    for (let i = 0; i < 3; i++) await beat(cookie, { listenId, episodeId: id, positionMs: 60_000, secondsListened: 60 });
    expect(await (await call("/api/progress", { cookie })).json()).toMatchObject({ [id]: { positionMs: 60_000, finished: false } });
    expect(await count(env.LISTENING_DB, "SELECT SUM(seconds_listened) AS n FROM play_events")).toBe(60);
    vi.useRealTimers();
  });

  it("does not believe more listening than time allows", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const id = await addEpisode();
    const cookie = await signIn("ada@example.com");
    const listenId = crypto.randomUUID();
    await beat(cookie, { listenId, episodeId: id, positionMs: 0, secondsListened: 5000 });
    vi.advanceTimersByTime(10_000);
    await beat(cookie, { listenId, episodeId: id, positionMs: DURATION_MS, secondsListened: 5000 });
    expect(await count(env.LISTENING_DB, "SELECT seconds_listened AS n FROM play_events")).toBe(20);
    vi.useRealTimers();
  });

  it("counts a repeated track as one play, and keeps the extra rounds apart", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const id = await addEpisode();
    const cookie = await signIn("ada@example.com");
    const listenId = crypto.randomUUID();
    const total = (column: string) => count(env.LISTENING_DB, `SELECT ${column} AS n FROM episode_daily_stats`);
    await beat(cookie, { listenId, episodeId: id, positionMs: 0, secondsListened: 0, repeats: 0 });
    vi.advanceTimersByTime(4 * DURATION_MS);
    await beat(cookie, { listenId, episodeId: id, positionMs: DURATION_MS, secondsListened: (4 * DURATION_MS) / 1000, repeats: 5000 });
    // Four lengths of real time at double speed is eight rounds, whatever the app claims.
    expect(await count(env.LISTENING_DB, "SELECT repeats AS n FROM play_events")).toBe(8);
    await nightly(env, Date.now() + 86_400_000);
    expect([await total("plays"), await total("listeners"), await total("replays"), await total("repeats")]).toEqual([1, 1, 0, 8]);
    expect(await total("seconds")).toBe(DURATION_MS / 1000);
    vi.useRealTimers();
  });

  it("keeps audio for repeating in its own section", async () => {
    const [talk, dhikr] = [await addEpisode(), await addEpisode()];
    await env.MAIN_DB.batch([
      env.MAIN_DB.prepare("UPDATE shows SET is_invocations = 1 WHERE id = (SELECT show_id FROM episodes WHERE id = ?)").bind(dhikr),
      env.MAIN_DB.prepare("UPDATE episodes SET usual_times = 33 WHERE id = ?").bind(dhikr),
    ]);
    const ids = (list: { id: string }[]) => list.map((episode) => episode.id);
    expect(ids((await (await call("/api/home")).json<{ latest: { id: string }[] }>()).latest)).toEqual([talk]);
    expect(await (await call("/api/invocations")).json()).toMatchObject([{ id: dhikr, isInvocation: true, usualTimes: 33 }]);
  });

  it("keeps one listener's data away from another", async () => {
    const id = await addEpisode();
    const [ada, grace] = [await signIn("ada@example.com"), await signIn("grace@example.com")];
    const listenId = crypto.randomUUID();
    await beat(ada, { listenId, episodeId: id, positionMs: 120_000, secondsListened: 0 });
    await call(`/api/saved/${id}`, { method: "PUT", cookie: ada });

    // Grace reuses Ada's listen id. Ada's record must not move.
    await beat(grace, { listenId, episodeId: id, positionMs: 5_000, secondsListened: 0 });
    expect(await count(env.LISTENING_DB, "SELECT end_ms AS n FROM play_events WHERE listen_id = ?", listenId)).toBe(120_000);
    expect(await (await call("/api/progress", { cookie: ada })).json()).toMatchObject({ [id]: { positionMs: 120_000 } });
    expect(await (await call("/api/progress", { cookie: grace })).json()).toMatchObject({ [id]: { positionMs: 5_000 } });
    expect(await (await call("/api/library", { cookie: grace })).json()).toMatchObject({ saved: [] });
    expect(await (await call("/api/library", { cookie: ada })).json()).toMatchObject({ saved: [{ id, progress: { positionMs: 120_000 } }] });
  });

  it("deletes everything about a listener, and nobody else", async () => {
    const id = await addEpisode();
    const [ada, grace] = [await signIn("ada@example.com"), await signIn("grace@example.com")];
    for (const cookie of [ada, grace]) {
      await beat(cookie, { listenId: crypto.randomUUID(), episodeId: id, positionMs: 1000, secondsListened: 0 });
      await call(`/api/saved/${id}`, { method: "PUT", cookie });
    }
    expect((await call("/api/me", { method: "DELETE", cookie: ada })).status).toBe(200);
    expect(await (await call("/api/me", { cookie: ada })).json()).toBeNull();
    for (const table of ['"user"', '"session"', "profiles", "saved_episodes"]) {
      expect(await count(env.MAIN_DB, `SELECT COUNT(*) AS n FROM ${table}`), table).toBe(1);
    }
    for (const table of ["play_events", "playback_progress"]) {
      expect(await count(env.LISTENING_DB, `SELECT COUNT(*) AS n FROM ${table}`), table).toBe(1);
    }
  });
});

describe("nightly summary", () => {
  const DAY = 86_400_000;
  const noonYesterday = () => Math.floor(Date.now() / DAY) * DAY - DAY / 2;

  const play = (user: string, episode: string, values: { at?: number; end: number; seconds: number; replay?: number }) =>
    env.LISTENING_DB.prepare("INSERT INTO play_events (listen_id, user_id, episode_id, access, started_at, updated_at, start_ms, end_ms, duration_ms, seconds_listened, reached_end, is_replay) VALUES (?, ?, ?, 'free', ?, ?, 0, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), user, episode, values.at ?? noonYesterday(), values.at ?? noonYesterday(), values.end, DURATION_MS,
        values.seconds, values.end >= DURATION_MS * 0.95 ? 1 : 0, values.replay ?? 0).run();

  it("adds up plays, finishers and stopping points, and can run twice", async () => {
    const id = await addEpisode();
    await play("ada", id, { end: 300_000, seconds: 300 }); // Ada finishes over two sittings.
    await play("ada", id, { end: DURATION_MS, seconds: 300 });
    await play("ada", id, { end: DURATION_MS, seconds: 600, replay: 1 });
    await play("grace", id, { end: 150_000, seconds: 150 }); // Grace stops a quarter of the way in.
    await play("alan", id, { end: DURATION_MS, seconds: 5 }); // Alan only skipped to the end.
    await play("alan", id, { at: Date.now(), end: 0, seconds: 0 });

    await nightly(env, Date.now());
    await nightly(env, Date.now());

    const stats = await (await call("/api/admin/stats?days=7", { cookie: await signIn(OWNER) })).json();
    expect(stats).toMatchObject({
      playsToday: 1, minutes: 23, accounts: 1, activeListeners: 3,
      episodes: [{ episodeId: id, listeners: 3, plays: 5, replays: 1, minutes: 23, stops: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0] }],
    });
    expect((stats as { episodes: { finishRate: number }[] }).episodes[0]!.finishRate).toBeCloseTo(1 / 3);
  });

  it("clears out expired codes and sessions but leaves live ones", async () => {
    const cookie = await signIn("ada@example.com");
    await nightly(env, Date.now());
    expect(await (await call("/api/me", { cookie })).json()).toMatchObject({ email: "ada@example.com" });
    await nightly(env, Date.now() + 91 * DAY);
    expect(await count(env.MAIN_DB, 'SELECT COUNT(*) AS n FROM "session"')).toBe(0);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM code_requests")).toBe(0);
  });
});
