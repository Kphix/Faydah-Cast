import { Hono } from "hono";
import { brand } from "../../brand/brand";
import type { Reflection, Reflections } from "../../shared/types";
import { isPaying, mustBeOpen } from "../access";
import { readyListener } from "../auth";
import type { AppContext, AppEnv, Listener } from "../env";
import { coverUrl, liveEpisode, pictureUrl } from "../episodes";
import { fail, readJson, text, whole } from "../util";

/** Far more than anyone should need. It only stops the database being filled on purpose. */
const MAX_WRITTEN = 20_000;
const MAX_LENGTH = 5000;

/** What a listener who does not pay may write. Until they can pay for more, reflections stay closed rather than lead nowhere. */
export const freeLimit = (listener: Listener) => (brand.features.freeReflections && listener.canBuy ? brand.freeReflections : 0);

interface ReflectionRow { id: string; episode_id: string; title: string; show_id: string; show_title: string; cover_key: string | null; picture_key: string | null; position_ms: number; message: string; created_at: number }

export const reflections = new Hono<AppEnv>()
  /** Reading, changing and deleting stay open to someone who has stopped paying. Only adding is limited. */
  .get("/reflections", async (c) => {
    const listener = readyListener(c);
    const written = await c.env.MAIN_DB.prepare("SELECT reflections_written AS n FROM profiles WHERE user_id = ?").bind(listener.id).first<{ n: number }>();
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT r.id, r.episode_id, e.title, s.id AS show_id, s.title AS show_title, s.cover_key, e.picture_key, r.position_ms, r.message, r.created_at
       FROM reflections r JOIN episodes e ON e.id = r.episode_id JOIN shows s ON s.id = e.show_id
       WHERE r.user_id = ? ORDER BY r.created_at DESC`,
    ).bind(listener.id).all<ReflectionRow>();
    const reply: Reflections = {
      limit: isPaying(listener) ? null : freeLimit(listener),
      written: written!.n,
      items: results.map((row): Reflection => ({
        id: row.id, episodeId: row.episode_id, episodeTitle: row.title, showTitle: row.show_title, coverUrl: pictureUrl(row.episode_id, row.picture_key) ?? coverUrl(row.show_id, row.cover_key),
        positionMs: row.position_ms, message: row.message, createdAt: row.created_at,
      })),
    };
    return c.json(reply);
  })
  .post("/episodes/:id/reflections", async (c) => {
    const listener = readyListener(c);
    const episode = await liveEpisode(c.env, c.req.param("id"));
    if (!episode) fail(404, "That episode isn't here.");
    const body = await readJson(c);
    const positionMs = whole(body.positionMs, "Position", 0, episode.durationMs + 1000);
    const message = text(body.message, "Your reflection", MAX_LENGTH, false);
    const paying = isPaying(listener);
    await mustBeOpen(c.env, listener, episode);
    const limit = paying ? MAX_WRITTEN : freeLimit(listener);
    const id = crypto.randomUUID();
    // Checked, added and counted together, so tapping twice can't slip past the limit.
    const [added] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(
        `INSERT INTO reflections (id, user_id, episode_id, position_ms, message, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?6 WHERE (SELECT reflections_written FROM profiles WHERE user_id = ?2) < ?7`,
      ).bind(id, listener.id, episode.id, positionMs, message, Date.now(), limit),
      c.env.MAIN_DB.prepare("UPDATE profiles SET reflections_written = reflections_written + 1 WHERE user_id = ? AND EXISTS (SELECT 1 FROM reflections WHERE id = ?)").bind(listener.id, id),
    ]);
    if (added!.meta.changes === 0) fail(402, limit === 0 ? "Reflections are for paying listeners." : `You’ve used your ${limit} reflections.`);
    return c.json({ id }, 201);
  })
  .put("/reflections/:id", async (c) => {
    const message = text((await readJson(c)).message, "Your reflection", MAX_LENGTH, false);
    return changed(c, "UPDATE reflections SET message = ?, updated_at = ? WHERE id = ? AND user_id = ?", message, Date.now());
  })
  .delete("/reflections/:id", (c) => changed(c, "DELETE FROM reflections WHERE id = ? AND user_id = ?"));

async function changed(c: AppContext, sql: string, ...values: (string | number)[]) {
  const listener = readyListener(c);
  const { meta } = await c.env.MAIN_DB.prepare(sql).bind(...values, c.req.param("id")!, listener.id).run();
  if (meta.changes === 0) fail(404, "That reflection isn't here.");
  return c.json({ ok: true });
}
