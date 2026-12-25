import type { Episode } from "../shared/types";
import type { Bindings } from "./env";
import { EPISODE_COLUMNS, EPISODE_TABLES, type EpisodeRow, IS_LIVE, toEpisode } from "./episodes";
import { DAY_MS, utcDay } from "./util";

const SHOWN = 6;
const TRENDING_DAYS = 7;
/** Below these, "trending" would really be one or two people, so nothing is shown. */
const MIN_LISTENERS = 5;
const MIN_EPISODES = 3;
/** Adding a favourite says more than pressing play. */
const FAVOURITE_WEIGHT = 3;
/** A chosen topic counts from the first visit, before there is any listening to go on. */
const TOPIC_WEIGHT = 5;

/** The past week's most played episodes, from the nightly totals. It says nothing about any one listener. */
export async function trending(env: Bindings): Promise<Episode[]> {
  const { results } = await env.LISTENING_DB.prepare(
    `SELECT episode_id, SUM(listeners) AS listeners FROM episode_daily_stats WHERE day >= ?
     GROUP BY episode_id HAVING SUM(listeners) >= ${MIN_LISTENERS} ORDER BY listeners DESC LIMIT 20`,
  ).bind(utcDay(Date.now() - TRENDING_DAYS * DAY_MS)).all<{ episode_id: string }>();
  if (results.length < MIN_EPISODES) return [];
  const ids = results.map((row) => row.episode_id);
  const live = await env.MAIN_DB.prepare(`SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.id IN (SELECT value FROM json_each(?))`)
    .bind(Date.now(), JSON.stringify(ids)).all<EpisodeRow>();
  const episodes = ids.flatMap((id) => live.results.filter((row) => row.id === id)).map(toEpisode);
  return episodes.length < MIN_EPISODES ? [] : episodes.slice(0, SHOWN);
}

/** Unheard episodes on the topics this listener chose, and from the shows they play and favourite most. */
export async function recommended(env: Bindings, userId: string, played: string[], favourites: string[]): Promise<Episode[]> {
  const { results } = await env.MAIN_DB.prepare(
    `WITH liked AS (
       SELECT show_id, SUM(weight) AS weight FROM (
         SELECT show_id, 1 AS weight FROM episodes WHERE id IN (SELECT value FROM json_each(?2))
         UNION ALL SELECT show_id, ${FAVOURITE_WEIGHT} FROM episodes WHERE id IN (SELECT value FROM json_each(?3))
       ) GROUP BY show_id
     ), scored AS (
       SELECT e.id,
         (SELECT COUNT(*) FROM episode_topics t JOIN listener_topics l ON l.topic_id = t.topic_id AND l.user_id = ?4 WHERE t.episode_id = e.id) * ${TOPIC_WEIGHT}
           + COALESCE((SELECT weight FROM liked WHERE liked.show_id = e.show_id), 0) AS score
       FROM episodes e
     )
     SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} JOIN scored ON scored.id = e.id
     WHERE scored.score > 0 AND ${IS_LIVE.replace("?", "?1")} AND e.id NOT IN (SELECT value FROM json_each(?2))
     ORDER BY scored.score DESC, e.publish_at DESC LIMIT ${SHOWN}`,
  ).bind(Date.now(), JSON.stringify(played), JSON.stringify(favourites), userId).all<EpisodeRow>();
  return results.map(toEpisode);
}
