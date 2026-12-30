import { Hono } from "hono";
import { brand } from "../../brand/brand";
import type { Home, Show } from "../../shared/types";
import type { AppContext, AppEnv } from "../env";
import { coverUrl, EPISODE_COLUMNS, EPISODE_TABLES, type EpisodeRow, IS_LIVE, IS_LIVE_OR_STORY, liveEpisode, SHOW_IS_OPEN, toEpisode } from "../episodes";
import { trending } from "../suggest";
import { fail } from "../util";

export interface ShowRow { id: string; title: string; description: string; cover_key: string | null; is_audiobook: number }
export const SHOW_COLUMNS = "id, title, description, cover_key, is_audiobook";

export const toShow = (row: ShowRow): Show => ({
  id: row.id, title: row.title, description: row.description, coverUrl: coverUrl(row.id, row.cover_key), isAudiobook: row.is_audiobook === 1,
});

/** A picture anyone may see can be kept by phones for good, because its address changes when it does. */
export async function sendPicture(c: AppContext, key: string | null | undefined, isPublic: boolean): Promise<Response> {
  if (!key || (!isPublic && !c.get("listener")?.isAdmin)) fail(404, "That image isn't here.");
  const image = await c.env.MEDIA.get(key);
  if (!image) fail(404, "That image isn't here.");
  return new Response(image.body, {
    headers: {
      "content-type": image.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": isPublic ? "public, max-age=31536000, immutable" : "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

/** Open to everyone: titles and descriptions, never audio. */
export const catalogue = new Hono<AppEnv>()
  .get("/home", async (c) => {
    const [[shows, latest], popular] = await Promise.all([c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(`SELECT ${SHOW_COLUMNS} FROM shows WHERE ${SHOW_IS_OPEN} ORDER BY created_at DESC LIMIT 100`),
      c.env.MAIN_DB.prepare(`SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND s.is_invocations = 0 ORDER BY e.publish_at DESC LIMIT 20`).bind(Date.now()),
    ]), brand.features.trending ? trending(c.env) : []]);
    const home: Home = {
      shows: (shows!.results as ShowRow[]).map(toShow),
      latest: (latest!.results as EpisodeRow[]).map(toEpisode),
      trending: popular,
    };
    return c.json(home);
  })
  .get("/invocations", async (c) => {
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND s.is_invocations = 1 ORDER BY s.title, e.number, e.publish_at LIMIT 1000`,
    ).bind(Date.now()).all<EpisodeRow>();
    return c.json(results.map(toEpisode));
  })
  .get("/shows/:id", async (c) => {
    const id = c.req.param("id");
    const show = await c.env.MAIN_DB.prepare(`SELECT ${SHOW_COLUMNS} FROM shows WHERE ${SHOW_IS_OPEN} AND id = ?`)
      .bind(id).first<ShowRow>();
    if (!show) fail(404, "That show isn't here.");
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.show_id = ? ORDER BY ${show.is_audiobook ? "e.number IS NULL, e.number, e.publish_at" : "e.publish_at DESC"} LIMIT 1000`,
    ).bind(Date.now(), id).all<EpisodeRow>();
    return c.json({ show: toShow(show), episodes: results.map(toEpisode) });
  })
  .get("/episodes/:id", async (c) => {
    const episode = await liveEpisode(c.env, c.req.param("id"));
    if (!episode) fail(404, "That episode isn't here.");
    return c.json(episode);
  })
  .get("/covers/:showId", async (c) => {
    const show = await c.env.MAIN_DB.prepare("SELECT cover_key, published FROM shows WHERE id = ?")
      .bind(c.req.param("showId")).first<{ cover_key: string | null; published: number }>();
    return sendPicture(c, show?.cover_key, show?.published === 1);
  })
  .get("/pictures/:episodeId", async (c) => {
    const episode = await c.env.MAIN_DB.prepare(`SELECT e.picture_key, (${IS_LIVE_OR_STORY}) AS live FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ?`)
      .bind(Date.now(), c.req.param("episodeId")).first<{ picture_key: string | null; live: number | null }>();
    return sendPicture(c, episode?.picture_key, episode?.live === 1);
  });
