import { Hono } from "hono";
import type { Topic } from "../../shared/types";
import { adminOnly, signedIn } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { fail, readJson, text, uuid } from "../util";

const MAX_TOPICS = 60;

export function topicIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_TOPICS) fail(400, "Those topics were not understood.");
  return [...new Set(value.map((id) => uuid(id, "Topic")))];
}

/** Replaces the topics on an episode, or the ones a listener follows. Topics that no longer exist are skipped. */
export function setTopics(c: AppContext, owner: "episode" | "user", id: string, topics: string[]) {
  const table = owner === "episode" ? "episode_topics" : "listener_topics";
  return [
    c.env.MAIN_DB.prepare(`DELETE FROM ${table} WHERE ${owner}_id = ?`).bind(id),
    c.env.MAIN_DB.prepare(`INSERT INTO ${table} (${owner}_id, topic_id) SELECT ?, id FROM topics WHERE id IN (SELECT value FROM json_each(?))`).bind(id, JSON.stringify(topics)),
  ];
}

export const topics = new Hono<AppEnv>()
  /** Every topic, and whether the person asking follows it. */
  .get("/topics", async (c) => {
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT t.id, t.name, EXISTS (SELECT 1 FROM listener_topics l WHERE l.topic_id = t.id AND l.user_id = ?) AS chosen FROM topics t ORDER BY t.name`,
    ).bind(c.get("listener")?.id ?? "").all<{ id: string; name: string; chosen: number }>();
    return c.json(results.map((row): Topic => ({ id: row.id, name: row.name, chosen: row.chosen === 1 })));
  })
  .put("/me/topics", async (c) => {
    const listener = signedIn(c);
    await c.env.MAIN_DB.batch(setTopics(c, "user", listener.id, topicIds((await readJson(c)).topicIds)));
    return c.json({ ok: true });
  })
  .post("/admin/topics", adminOnly, async (c) => {
    const name = text((await readJson(c)).name, "Topic", 40);
    const total = await c.env.MAIN_DB.prepare("SELECT COUNT(*) AS n, SUM(name = ? COLLATE NOCASE) AS same FROM topics").bind(name).first<{ n: number; same: number | null }>();
    if (total!.same) fail(409, "You already have that topic.");
    if (total!.n >= MAX_TOPICS) fail(409, `You can have up to ${MAX_TOPICS} topics.`);
    await c.env.MAIN_DB.prepare("INSERT INTO topics (id, name, created_at) VALUES (?, ?, ?)").bind(crypto.randomUUID(), name, Date.now()).run();
    return c.json({ ok: true }, 201);
  })
  .delete("/admin/topics/:id", adminOnly, async (c) => {
    await c.env.MAIN_DB.prepare("DELETE FROM topics WHERE id = ?").bind(c.req.param("id")).run();
    return c.json({ ok: true });
  });
