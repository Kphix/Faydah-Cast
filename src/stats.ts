import { checkMemberships } from "./payments";
import { pickGoodHours } from "./goodTime";
import { forgetSearches } from "./searches";
import type { EpisodeStats, Stats } from "../shared/types";
import type { Bindings } from "./env";
import { DAY_MS, utcDay } from "./util";
import { clearVoices } from "./voice";

/** Someone who jumps to the end has not finished: they must also have heard this much of it. */
const HEARD_FRACTION = 0.5;
/** Old trivia goes after this long. The privacy notice says so. */
const KEEP_TRIVIA_MS = 90 * DAY_MS;
/** What people typed in live classes goes after this long. The privacy notice says so. */
const KEEP_LIVE_MS = 90 * DAY_MS;
/** Recent days are added up again each night, because a phone can report late. */
const RECOUNTED_DAYS = 3;

const MIN_BOOKMARKERS = 3;
/** Leaves out the extra rounds of a repeated track, so an hour of one short dhikr can't outweigh every episode. */
const FAIR_SECONDS = "CASE WHEN repeats > 0 THEN MIN(seconds_listened, duration_ms / 1000) ELSE seconds_listened END";

interface DailyRow { episode_id: string; access: string; listeners: number; plays: number; seconds: number; replays: number; repeats: number }
interface StopRow { episode_id: string; access: string; tenth: number; stops: number }

/** Adds up one UTC day of listening. Safe to run again: it replaces that day's figures. */
export async function summariseDay(env: Bindings, day: string): Promise<void> {
  const from = Date.parse(`${day}T00:00:00Z`);
  const db = env.LISTENING_DB;
  const [totals, stopped] = await db.batch([
    db.prepare(
      `SELECT episode_id, access, COUNT(DISTINCT user_id) AS listeners, COUNT(*) AS plays,
         SUM(${FAIR_SECONDS}) AS seconds, SUM(is_replay) AS replays, SUM(repeats) AS repeats
       FROM play_events WHERE started_at >= ? AND started_at < ? GROUP BY episode_id, access`,
    ).bind(from, from + DAY_MS),
    db.prepare(
      `SELECT episode_id, access, MIN(9, end_ms * 10 / duration_ms) AS tenth, COUNT(*) AS stops
       FROM play_events WHERE started_at >= ? AND started_at < ? AND reached_end = 0 GROUP BY episode_id, access, tenth`,
    ).bind(from, from + DAY_MS),
  ]);

  const inserts = (totals!.results as DailyRow[]).map((row) => {
    const stops = new Array<number>(10).fill(0);
    for (const stop of stopped!.results as StopRow[]) {
      if (stop.episode_id === row.episode_id && stop.access === row.access) stops[stop.tenth] = stop.stops;
    }
    return db.prepare("INSERT INTO episode_daily_stats (episode_id, day, access, listeners, plays, seconds, replays, repeats, stops) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(row.episode_id, day, row.access, row.listeners, row.plays, row.seconds, row.replays, row.repeats, JSON.stringify(stops));
  });
  await db.batch([db.prepare("DELETE FROM episode_daily_stats WHERE day = ?").bind(day), ...inserts]);
}

async function summariseTotals(env: Bindings): Promise<void> {
  const db = env.LISTENING_DB;
  const perListener = `SELECT user_id, episode_id, MAX(reached_end) AS reached_end, SUM(seconds_listened) AS seconds,
      MAX(duration_ms) AS duration_ms, MAX(updated_at) AS updated_at,
      SUM(CASE WHEN access = 'free' THEN seconds_listened ELSE 0 END) AS free_seconds
    FROM play_events GROUP BY user_id, episode_id`;
  const finished = `(reached_end = 1 AND seconds * 1000 >= duration_ms * ${HEARD_FRACTION})`;
  await db.batch([
    db.prepare("DELETE FROM episode_totals"),
    db.prepare(`INSERT INTO episode_totals (episode_id, listeners, finishers) SELECT episode_id, COUNT(*), SUM${finished} FROM (${perListener}) GROUP BY episode_id`),
    db.prepare("DELETE FROM listener_stats"),
    db.prepare(
      `INSERT INTO listener_stats (user_id, last_active_at, episodes_finished, free_seconds, paid_seconds)
       SELECT user_id, MAX(updated_at), SUM${finished}, SUM(free_seconds), SUM(seconds - free_seconds) FROM (${perListener}) GROUP BY user_id`,
    ),
  ]);
}

async function clearLeftovers(env: Bindings, now: number): Promise<void> {
  const yesterday = now - DAY_MS;
  const { results } = await env.MAIN_DB.prepare("SELECT id, storage_key, upload_id FROM audio_files WHERE status = 'uploading' AND created_at < ?")
    .bind(yesterday).all<{ id: string; storage_key: string; upload_id: string }>();
  for (const upload of results) {
    // R2 may already have dropped an abandoned upload, which is the result we want.
    await env.MEDIA.resumeMultipartUpload(upload.storage_key, upload.upload_id).abort().catch((error) => console.warn("Abandoned upload:", error));
    await env.MAIN_DB.prepare("DELETE FROM audio_files WHERE id = ?").bind(upload.id).run();
  }
  const isoNow = new Date(now).toISOString();
  await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("DELETE FROM code_requests WHERE created_at < ?").bind(yesterday),
    env.MAIN_DB.prepare('DELETE FROM "verification" WHERE "expiresAt" < ?').bind(isoNow),
    env.MAIN_DB.prepare('DELETE FROM "session" WHERE "expiresAt" < ?').bind(isoNow),
    env.MAIN_DB.prepare('DELETE FROM "rateLimit" WHERE "lastRequest" < ?').bind(yesterday),
    env.MAIN_DB.prepare("DELETE FROM trivia_games WHERE COALESCE(ends_at, created_at) < ?").bind(now - KEEP_TRIVIA_MS),
    env.MAIN_DB.prepare("DELETE FROM live_groups WHERE class_id IN (SELECT id FROM live_classes WHERE ended_at < ?)").bind(now - KEEP_LIVE_MS),
    env.MAIN_DB.prepare("DELETE FROM live_messages WHERE class_id IN (SELECT id FROM live_classes WHERE ended_at < ?)").bind(now - KEEP_LIVE_MS),
  ]);
}

export async function nightly(env: Bindings, now: number): Promise<void> {
  for (let back = RECOUNTED_DAYS; back >= 1; back--) await summariseDay(env, utcDay(now - back * DAY_MS));
  await summariseTotals(env);
  await clearLeftovers(env, now);
  await forgetSearches(env, now);
  await pickGoodHours(env, now);
  await clearVoices(env, now);
  await checkMemberships(env, now);
}

export async function readStats(env: Bindings, days: number): Promise<Stats> {
  const now = Date.now();
  const since = utcDay(now - days * DAY_MS);
  const today = Date.parse(`${utcDay(now)}T00:00:00Z`);
  const db = env.LISTENING_DB;
  const [perDay, live, active, totals] = await db.batch([
    db.prepare("SELECT episode_id, day, plays, seconds, replays, repeats, stops FROM episode_daily_stats WHERE day >= ? ORDER BY day").bind(since),
    db.prepare("SELECT COUNT(*) AS plays FROM play_events WHERE started_at >= ?").bind(today),
    db.prepare("SELECT COUNT(*) AS listeners FROM listener_stats WHERE last_active_at >= ?").bind(now - days * DAY_MS),
    db.prepare("SELECT episode_id, listeners, finishers FROM episode_totals"),
  ]);
  const [episodes, accounts, contacts, favourites, moments, invites] = await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("SELECT e.id, e.title, s.title AS show_title FROM episodes e JOIN shows s ON s.id = e.show_id"),
    env.MAIN_DB.prepare("SELECT COUNT(*) AS total FROM profiles"),
    env.MAIN_DB.prepare(
      `SELECT COUNT(*) AS total FROM marketing_consents
       WHERE given = 1 AND id IN (SELECT MAX(id) FROM marketing_consents WHERE purpose = 'email' GROUP BY user_id)`,
    ),
    env.MAIN_DB.prepare("SELECT episode_id, COUNT(*) AS total FROM favourite_episodes GROUP BY episode_id"),
    // Counts only, and only once enough people agree that nobody could be singled out.
    env.MAIN_DB.prepare(
      `SELECT episode_id, position_ms / 60000 AS minute, COUNT(DISTINCT user_id) AS listeners FROM reflections
       GROUP BY episode_id, minute HAVING listeners >= ${MIN_BOOKMARKERS} ORDER BY listeners, minute DESC`,
    ),
    env.MAIN_DB.prepare(
      `SELECT kind, COUNT(*) AS shown, COUNT(CASE outcome WHEN 'closed' THEN 1 END) AS closed, COUNT(CASE outcome WHEN 'accepted' THEN 1 END) AS accepted
       FROM upgrade_invites WHERE shown_at >= ? GROUP BY kind ORDER BY accepted DESC`,
    ).bind(now - days * DAY_MS),
  ]);

  const stats = new Map<string, EpisodeStats>();
  for (const row of episodes!.results as { id: string; title: string; show_title: string }[]) {
    stats.set(row.id, {
      episodeId: row.id, title: row.title, showTitle: row.show_title,
      listeners: 0, finishRate: null, plays: 0, minutes: 0, replays: 0, repeats: 0, favourites: 0, topMoment: null, stops: new Array<number>(10).fill(0),
    });
  }
  for (const row of totals!.results as { episode_id: string; listeners: number; finishers: number }[]) {
    const episode = stats.get(row.episode_id);
    if (episode) Object.assign(episode, { listeners: row.listeners, finishRate: row.finishers / row.listeners });
  }
  for (const row of favourites!.results as { episode_id: string; total: number }[]) {
    const episode = stats.get(row.episode_id);
    if (episode) episode.favourites = row.total;
  }
  for (const { episode_id, minute, listeners } of moments!.results as { episode_id: string; minute: number; listeners: number }[]) {
    const episode = stats.get(episode_id);
    if (episode) episode.topMoment = { minute, listeners }; // The last one is the largest.
  }
  const daily = new Map<string, { plays: number; seconds: number }>();
  let seconds = 0;
  for (const row of perDay!.results as { episode_id: string; day: string; plays: number; seconds: number; replays: number; repeats: number; stops: string }[]) {
    const day = daily.get(row.day) ?? { plays: 0, seconds: 0 };
    daily.set(row.day, { plays: day.plays + row.plays, seconds: day.seconds + row.seconds });
    seconds += row.seconds;
    const episode = stats.get(row.episode_id);
    if (!episode) continue;
    episode.plays += row.plays;
    episode.minutes += row.seconds / 60;
    episode.replays += row.replays;
    episode.repeats += row.repeats;
    (JSON.parse(row.stops) as number[]).forEach((count, tenth) => { episode.stops[tenth]! += count; });
  }

  const count = (result: D1Result | undefined, key: string) => (result!.results[0] as Record<string, number>)[key] ?? 0;
  return {
    days,
    playsToday: count(live, "plays"),
    activeListeners: count(active, "listeners"),
    minutes: Math.round(seconds / 60),
    accounts: count(accounts, "total"),
    emailContacts: count(contacts, "total"),
    invites: invites!.results as Stats["invites"],
    daily: Array.from({ length: days }, (_, i) => {
      const day = utcDay(now - (days - i) * DAY_MS);
      const row = daily.get(day);
      return { day, plays: row?.plays ?? 0, minutes: Math.round((row?.seconds ?? 0) / 60) };
    }),
    episodes: [...stats.values()].filter((e) => e.listeners > 0 || e.plays > 0 || e.favourites > 0)
      .map((e) => ({ ...e, minutes: Math.round(e.minutes) }))
      .sort((a, b) => (b.finishRate ?? 0) - (a.finishRate ?? 0) || b.minutes - a.minutes),
  };
}
