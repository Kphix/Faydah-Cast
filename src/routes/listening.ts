import { Hono } from "hono";
import { brand } from "../../brand/brand";
import { moods } from "../../brand/moods";
import type { Library, LibraryItem, MoodEpisodes, Progress } from "../../shared/types";
import { heardAs, mustBeOpen, OPENED, openedValues } from "../access";
import { readyListener } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { EPISODE_COLUMNS, EPISODE_TABLES, type EpisodeRow, FOR_MEMBERS, IS_LIVE, liveEpisode, toEpisode } from "../episodes";
import { listReminders } from "../reminders";
import { recommended } from "../suggest";
import { fail, readJson, uuid, whole } from "../util";

/** The two lists a listener can keep, and the table behind each. */
const MARKS = { saved: "saved_episodes", favourites: "favourite_episodes" };

/** The fastest speed the player offers, used to spot impossible listening times. */
const MAX_SPEED = 2;
/** An episode counts as finished this close to its end, so nobody has to sit through the outro. */
const END_FRACTION = 0.95;
const MOOD_SHOWN = 6;
const MAX_EPISODE_MS = 24 * 3_600_000;

interface ProgressRow { episode_id: string; position_ms: number; finished: number }
const toProgress = (row: ProgressRow): Progress => ({ positionMs: row.position_ms, finished: row.finished === 1 });

/** Adds each listener's own place to a list of episodes, keeping the order of the ids given. */
async function withProgress(c: AppContext, userId: string, ids: string[], known?: ProgressRow[]): Promise<LibraryItem[]> {
  if (ids.length === 0) return [];
  const marks = ids.map(() => "?").join(", ");
  const [episodes, progress] = await Promise.all([
    c.env.MAIN_DB.prepare(`SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.id IN (${marks})`)
      .bind(Date.now(), ...ids).all<EpisodeRow>(),
    known ?? c.env.LISTENING_DB.prepare(`SELECT episode_id, position_ms, finished FROM playback_progress WHERE user_id = ? AND episode_id IN (${marks})`)
      .bind(userId, ...ids).all<ProgressRow>().then((r) => r.results),
  ]);
  return ids.flatMap((id) => {
    const row = episodes.results.find((episode) => episode.id === id);
    const place = progress.find((p) => p.episode_id === id);
    return row ? [{ ...toEpisode(row), progress: place ? toProgress(place) : null }] : [];
  });
}

export const listening = new Hono<AppEnv>()
  /**
   * Called when playback starts, about once a minute, and on pause. Each call carries the running
   * total for that listen, so a repeated or late call never counts the same minute twice.
   */
  .post("/listens", async (c) => {
    const listener = readyListener(c);
    const body = await readJson(c);
    const listenId = uuid(body.listenId, "Listen");
    const episodeId = uuid(body.episodeId, "Episode");
    const startMs = whole(body.startMs, "Start", 0, MAX_EPISODE_MS);
    const positionMs = whole(body.positionMs, "Position", 0, MAX_EPISODE_MS);
    const repeats = whole(body.repeats ?? 0, "Repeats", 0, 100_000);
    const claimed = whole(body.secondsListened, "Seconds", 0, MAX_EPISODE_MS / 1000);

    const episode = await liveEpisode(c.env, episodeId);
    if (!episode) fail(404, "That episode isn't here.");
    await mustBeOpen(c.env, listener, episode);

    const now = Date.now();
    const position = Math.min(positionMs, episode.durationMs);
    const reachedEnd = position >= episode.durationMs * END_FRACTION ? 1 : 0;
    const db = c.env.LISTENING_DB;
    // The time heard can never pass the real time gone by at top speed, whatever the app claims.
    await db.batch([
      db.prepare(
        `INSERT INTO play_events (listen_id, user_id, episode_id, access, started_at, updated_at, start_ms, end_ms, duration_ms, seconds_listened, reached_end, is_replay)
         VALUES (?1, ?2, ?3, ?11, ?4, ?4, ?5, ?6, ?7, 0, ?8,
           EXISTS (SELECT 1 FROM playback_progress WHERE user_id = ?2 AND episode_id = ?3 AND finished = 1))
         ON CONFLICT (listen_id) DO UPDATE SET
           updated_at = ?4,
           end_ms = ?6,
           seconds_listened = MAX(seconds_listened, MIN(?9, (?4 - started_at) * ${MAX_SPEED} / 1000)),
           reached_end = MAX(reached_end, ?8),
           repeats = MAX(repeats, MIN(?10, (?4 - started_at) * ${MAX_SPEED} / duration_ms))
         WHERE user_id = ?2 AND episode_id = ?3`,
      ).bind(listenId, listener.id, episodeId, now, Math.min(startMs, episode.durationMs), position, episode.durationMs, reachedEnd, claimed, repeats,
        await heardAs(c.env, listener, episode)),
      db.prepare(
        `INSERT INTO playback_progress (user_id, episode_id, position_ms, finished, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (user_id, episode_id) DO UPDATE SET position_ms = ?3, finished = MAX(finished, ?4), updated_at = ?5`,
      ).bind(listener.id, episodeId, position, reachedEnd, now),
    ]);
    // Pressing play is what a due reminder was for, so it has done its job.
    if (claimed === 0) await c.env.MAIN_DB.prepare("DELETE FROM reminders WHERE user_id = ? AND episode_id = ? AND remind_at <= ?").bind(listener.id, episodeId, now).run();
    return c.json({ ok: true });
  })
  /** Where this listener is up to in everything they played recently, by episode. */
  .get("/progress", async (c) => {
    const listener = readyListener(c);
    const { results } = await c.env.LISTENING_DB.prepare("SELECT episode_id, position_ms, finished FROM playback_progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500")
      .bind(listener.id).all<ProgressRow>();
    return c.json(Object.fromEntries(results.map((row) => [row.episode_id, toProgress(row)])));
  })
  /**
   * Episodes for each mood the owner marked some for, unheard ones first. All moods come together,
   * so what someone taps stays on their phone.
   */
  .get("/moods", async (c) => {
    const listener = readyListener(c);
    const [{ results }, { results: played }] = await Promise.all([
      c.env.MAIN_DB.prepare(`SELECT m.mood, ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} JOIN episode_moods m ON m.episode_id = e.id WHERE ${IS_LIVE} ORDER BY e.publish_at DESC LIMIT 400`)
        .bind(Date.now()).all<EpisodeRow & { mood: string }>(),
      c.env.LISTENING_DB.prepare("SELECT episode_id FROM playback_progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500").bind(listener.id).all<{ episode_id: string }>(),
    ]);
    const heard = new Set(played.map((row) => row.episode_id));
    return c.json(moods.flatMap(({ id }): MoodEpisodes[] => {
      const suits = results.filter((row) => row.mood === id);
      const episodes = [...suits.filter((row) => !heard.has(row.id)), ...suits.filter((row) => heard.has(row.id))].slice(0, MOOD_SHOWN).map(toEpisode);
      return episodes.length > 0 ? [{ id, episodes }] : [];
    }));
  })
  .get("/library", async (c) => {
    const listener = readyListener(c);
    const marked = (table: string) => c.env.MAIN_DB.prepare(`SELECT episode_id FROM ${table} WHERE user_id = ? ORDER BY created_at DESC LIMIT 90`)
      .bind(listener.id).all<{ episode_id: string }>().then(({ results }) => results.map((row) => row.episode_id));
    const [recent, savedIds, favouriteIds, reminders] = await Promise.all([
      c.env.LISTENING_DB.prepare("SELECT episode_id, position_ms, finished FROM playback_progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500")
        .bind(listener.id).all<ProgressRow>().then(({ results }) => results),
      marked(MARKS.saved), marked(MARKS.favourites),
      listReminders(c.env, listener.id),
    ]);
    const lately = recent.slice(0, 50);
    const playedIds = recent.map((row) => row.episode_id);
    const now = Date.now();
    const [history, saved, favourites, suggested, opened] = await Promise.all([
      withProgress(c, listener.id, lately.map((row) => row.episode_id), lately),
      withProgress(c, listener.id, savedIds),
      withProgress(c, listener.id, favouriteIds),
      brand.features.recommended ? recommended(c.env, listener.id, playedIds, favouriteIds) : [],
      c.env.MAIN_DB.prepare(`SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND ${FOR_MEMBERS} AND e.id IN (${OPENED}) ORDER BY e.publish_at DESC LIMIT 200`)
        .bind(now, now, ...openedValues(listener, now)).all<EpisodeRow>().then(({ results }) => results.map(toEpisode)),
    ]);
    const library: Library = { history, saved, favourites, reminders, recommended: suggested, opened };
    return c.json(library);
  })
  .put("/:list{saved|favourites}/:episodeId", async (c) => {
    const listener = readyListener(c);
    const id = c.req.param("episodeId");
    if (!(await liveEpisode(c.env, id))) fail(404, "That episode isn't here.");
    await c.env.MAIN_DB.prepare(`INSERT INTO ${MARKS[c.req.param("list") as keyof typeof MARKS]} (user_id, episode_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`)
      .bind(listener.id, id, Date.now()).run();
    return c.json({ ok: true });
  })
  .delete("/:list{saved|favourites}/:episodeId", async (c) => {
    const listener = readyListener(c);
    await c.env.MAIN_DB.prepare(`DELETE FROM ${MARKS[c.req.param("list") as keyof typeof MARKS]} WHERE user_id = ? AND episode_id = ?`)
      .bind(listener.id, c.req.param("episodeId")).run();
    return c.json({ ok: true });
  });
