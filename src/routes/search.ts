import { Hono } from "hono";
import { fold, searchWords } from "../../shared/fold";
import type { OwnTag } from "../../shared/types";
import { readyListener } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { EPISODE_COLUMNS, EPISODE_TABLES, type EpisodeRow, IS_LIVE, liveEpisode, SHOW_IS_OPEN, toEpisode } from "../episodes";
import { fail, readJson, text } from "../util";

const MAX_TAGS_EACH = 10;
const MAX_TAGS_IN_ALL = 2000;

interface TagRow { name: string; episode_id: string | null; reflection_id: string | null }

async function ownTags(c: AppContext, userId: string): Promise<OwnTag[]> {
  const { results } = await c.env.MAIN_DB.prepare("SELECT name, episode_id, reflection_id FROM own_tags WHERE user_id = ? ORDER BY name").bind(userId).all<TagRow>();
  return results.map((row) => ({ name: row.name, episodeId: row.episode_id, reflectionId: row.reflection_id }));
}

/** Two spellings that search treats as the same are one tag. */
function tagNames(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_TAGS_EACH) fail(400, `You can add up to ${MAX_TAGS_EACH} tags.`);
  const names = new Map<string, string>();
  for (const each of value) {
    const name = text(each, "Tag", 30).replace(/\s+/g, " ");
    names.set(fold(name) || name, name);
  }
  return [...names.values()];
}

async function setTags(c: AppContext, column: "episode_id" | "reflection_id", itemId: string) {
  const listener = readyListener(c);
  const names = tagNames((await readJson(c)).names);
  const found = column === "episode_id"
    ? await liveEpisode(c.env, itemId)
    : await c.env.MAIN_DB.prepare("SELECT 1 FROM reflections WHERE id = ? AND user_id = ?").bind(itemId, listener.id).first();
  if (!found) fail(404, "That isn't here any more.");
  const others = await c.env.MAIN_DB.prepare(`SELECT COUNT(*) AS n FROM own_tags WHERE user_id = ? AND ${column} IS NOT ?`).bind(listener.id, itemId).first<{ n: number }>();
  if (others!.n + names.length > MAX_TAGS_IN_ALL) fail(409, "You've reached the most tags we can keep. Remove some first.");
  await c.env.MAIN_DB.batch([
    c.env.MAIN_DB.prepare(`DELETE FROM own_tags WHERE user_id = ? AND ${column} = ?`).bind(listener.id, itemId),
    c.env.MAIN_DB.prepare(`INSERT INTO own_tags (user_id, name, ${column}) SELECT ?, value, ? FROM json_each(?)`).bind(listener.id, itemId, JSON.stringify(names)),
  ]);
  return c.json(await ownTags(c, listener.id));
}

export const search = new Hono<AppEnv>()
  /**
   * Finds episodes by title, description, show, topic or the listener's own tags. Every word has to match
   * somewhere. Sent as a POST so what people look for stays out of web addresses and logs.
   */
  .post("/search", async (c) => {
    const words = searchWords(text((await readJson(c)).query, "Search", 200, false));
    if (words.length === 0) return c.json([]);
    const listener = c.get("listener");
    const [shows, topics, tags] = await Promise.all([
      c.env.MAIN_DB.prepare(`SELECT id, title AS name FROM shows WHERE ${SHOW_IS_OPEN}`).all<{ id: string; name: string }>().then(({ results }) => results),
      c.env.MAIN_DB.prepare("SELECT id, name FROM topics").all<{ id: string; name: string }>().then(({ results }) => results),
      listener ? ownTags(c, listener.id) : [],
    ]);
    const idsNamed = (things: { id: string; name: string }[], word: string) => JSON.stringify(things.filter(({ name }) => fold(name).includes(word)).map(({ id }) => id));
    const tagged = tags.flatMap(({ name, episodeId }) => (episodeId ? [{ id: episodeId, name }] : []));
    const match = `(instr(e.search_text, ?) > 0 OR e.show_id IN (SELECT value FROM json_each(?)) OR e.id IN (SELECT value FROM json_each(?))
      OR EXISTS (SELECT 1 FROM episode_topics t WHERE t.episode_id = e.id AND t.topic_id IN (SELECT value FROM json_each(?))))`;
    // The title comes first in the text, so an early match is usually in the title.
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND ${words.map(() => match).join(" AND ")}
       ORDER BY instr(e.search_text, ?) = 0, instr(e.search_text, ?), e.publish_at DESC LIMIT 50`,
    ).bind(
      Date.now(), ...words.flatMap((word) => [word, idsNamed(shows, word), idsNamed(tagged, word), idsNamed(topics, word)]), words[0]!, words[0]!,
    ).all<EpisodeRow>();
    return c.json(results.map(toEpisode));
  })
  /** Everything this listener put one tag on. Their reflections are already in the app. */
  .post("/search/tag", async (c) => {
    const listener = readyListener(c);
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.id IN (SELECT episode_id FROM own_tags WHERE user_id = ? AND name = ?) ORDER BY e.publish_at DESC LIMIT 200`,
    ).bind(Date.now(), listener.id, text((await readJson(c)).name, "Tag", 30)).all<EpisodeRow>();
    return c.json(results.map(toEpisode));
  })
  .get("/own-tags", async (c) => c.json(await ownTags(c, readyListener(c).id)))
  .put("/own-tags/episodes/:id", (c) => setTags(c, "episode_id", c.req.param("id")))
  .put("/own-tags/reflections/:id", (c) => setTags(c, "reflection_id", c.req.param("id")));
