import { Hono } from "hono";
import type { EpisodeChoice, EpisodeGroup, Segment, Tag } from "../../shared/types";
import { idList, lastDay, readOpens, setOpens } from "../access";
import { adminOnly } from "../auth";
import { isFreeNow } from "../episodes";
import type { AppContext, AppEnv } from "../env";
import { accountIds, matching, readFilter } from "../people";
import { fail, readJson, text, uuid } from "../util";
import { logged } from "./admin";

const MAX_EACH = 200;
type Table = "tags" | "segments" | "episode_groups";

/** The id in the address, new or not, once its name is known to be free. */
async function named(c: AppContext, table: Table, body: Record<string, unknown>): Promise<{ id: string; name: string }> {
  const id = uuid(c.req.param("id"), "Id");
  const name = text(body.name, "Name", 40);
  const row = await c.env.MAIN_DB.prepare(`SELECT COUNT(CASE WHEN name = ?1 COLLATE NOCASE THEN 1 END) AS same, COUNT(*) AS n FROM ${table} WHERE id <> ?2`).bind(name, id).first<{ same: number; n: number }>();
  if (row!.same > 0) fail(409, "You already have one with that name.");
  if (row!.n >= MAX_EACH) fail(409, `You can have up to ${MAX_EACH}.`);
  return { id, name };
}

const remove = (table: Table, what: string) => async (c: AppContext) => {
  const id = uuid(c.req.param("id"), "Id");
  await c.env.MAIN_DB.batch([c.env.MAIN_DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id), logged(c, `Deleted ${what}`, id)]);
  return c.json({ ok: true });
};

/** Tags, segments and episode groups. All of it is only for the owner. */
export const groups = new Hono<AppEnv>()
  .get("/admin/episode-choices", adminOnly, async (c) => {
    const { results } = await c.env.MAIN_DB.prepare("SELECT e.id, e.title AS name, s.title AS showTitle, e.is_free, e.paid_from FROM episodes e JOIN shows s ON s.id = e.show_id ORDER BY s.title, e.created_at DESC")
      .all<{ id: string; name: string; showTitle: string; is_free: number; paid_from: number | null }>();
    return c.json(results.map(({ is_free, paid_from, ...row }): EpisodeChoice => ({ ...row, isFree: isFreeNow({ is_free, paid_from }) })));
  })
  .get("/admin/episode-groups", adminOnly, async (c) => {
    const { results } = await c.env.MAIN_DB.prepare("SELECT id, name, (SELECT json_group_array(episode_id) FROM group_episodes WHERE group_id = g.id) AS episodes FROM episode_groups g ORDER BY name").all<{ id: string; name: string; episodes: string }>();
    return c.json(results.map((row): EpisodeGroup => ({ id: row.id, name: row.name, episodeIds: JSON.parse(row.episodes) as string[] })));
  })
  .put("/admin/episode-groups/:id", adminOnly, async (c) => {
    const body = await readJson(c);
    const { id, name } = await named(c, "episode_groups", body);
    const db = c.env.MAIN_DB;
    await db.batch([
      db.prepare("INSERT INTO episode_groups (id, name, created_at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name").bind(id, name, Date.now()),
      db.prepare("DELETE FROM group_episodes WHERE group_id = ?").bind(id),
      db.prepare("INSERT INTO group_episodes (group_id, episode_id) SELECT ?, id FROM episodes WHERE id IN (SELECT value FROM json_each(?))").bind(id, JSON.stringify(idList(body.episodeIds, "Episodes"))),
      logged(c, "Saved episode group", id),
    ]);
    return c.json({ ok: true });
  })
  .delete("/admin/episode-groups/:id", adminOnly, remove("episode_groups", "episode group"))

  .get("/admin/tags", adminOnly, async (c) => {
    const [{ results }, opens] = await Promise.all([
      c.env.MAIN_DB.prepare("SELECT id, name, expires_at, (SELECT COUNT(*) FROM user_tags WHERE tag_id = t.id) AS people FROM tags t ORDER BY name").all<{ id: string; name: string; expires_at: number | null; people: number }>(),
      readOpens(c.env.MAIN_DB, "tag"),
    ]);
    return c.json(results.map((row): Tag => ({ id: row.id, name: row.name, people: row.people, expiresAt: row.expires_at, ...(opens.get(row.id) ?? { groups: [], episodes: [] }) })));
  })
  .put("/admin/tags/:id", adminOnly, async (c) => {
    const body = await readJson(c);
    const { id, name } = await named(c, "tags", body);
    const db = c.env.MAIN_DB;
    const old = await db.prepare("SELECT expires_at FROM tags WHERE id = ?").bind(id).first<{ expires_at: number | null }>();
    // A tag that has already ended can still be renamed.
    const expiresAt = old && old.expires_at === body.expiresAt ? old.expires_at : lastDay(body.expiresAt);
    await db.batch([
      db.prepare("INSERT INTO tags (id, name, expires_at, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, expires_at = excluded.expires_at").bind(id, name, expiresAt, Date.now()),
      ...setOpens(db, "tag", id, body),
      logged(c, "Saved tag", id),
    ]);
    return c.json({ ok: true });
  })
  /** Puts a tag on people, or takes it off. Those without an account are skipped. */
  .post("/admin/tags/:id/people", adminOnly, async (c) => {
    const id = uuid(c.req.param("id"), "Tag");
    const { userIds: chosen, on } = await readJson(c);
    const userIds = accountIds(chosen);
    if (typeof on !== "boolean") fail(400, "That request was not understood.");
    const db = c.env.MAIN_DB;
    if (!(await db.prepare("SELECT 1 FROM tags WHERE id = ?").bind(id).first())) fail(404, "That tag isn't here any more.");
    const people = JSON.stringify(userIds);
    await db.batch([
      on ? db.prepare("INSERT OR IGNORE INTO user_tags (user_id, tag_id) SELECT user_id, ? FROM profiles WHERE user_id IN (SELECT value FROM json_each(?))").bind(id, people)
        : db.prepare("DELETE FROM user_tags WHERE tag_id = ? AND user_id IN (SELECT value FROM json_each(?))").bind(id, people),
      logged(c, `${on ? "Tagged" : "Untagged"} ${userIds.length} people`, id),
    ]);
    return c.json({ ok: true });
  })
  .delete("/admin/tags/:id", adminOnly, remove("tags", "tag"))

  .get("/admin/segments", adminOnly, async (c) => {
    const { results } = await c.env.MAIN_DB.prepare("SELECT id, name, filter FROM segments ORDER BY name").all<{ id: string; name: string; filter: string }>();
    const now = Date.now();
    return c.json(await Promise.all(results.map(async (row): Promise<Segment> => {
      const { where, values } = await matching(c.env, { ...readFilter({}), segmentId: row.id }, now);
      const count = await c.env.MAIN_DB.prepare(`SELECT COUNT(*) AS n FROM profiles p JOIN "user" u ON u."id" = p.user_id WHERE ${where}`).bind(...values).first<{ n: number }>();
      return { id: row.id, name: row.name, filter: JSON.parse(row.filter) as Segment["filter"], people: count!.n };
    })));
  })
  .put("/admin/segments/:id", adminOnly, async (c) => {
    const body = await readJson(c);
    const { id, name } = await named(c, "segments", body);
    const filter = { ...readFilter((body.filter ?? {}) as Record<string, unknown>), find: "", segmentId: "" };
    if (!Object.values(filter).some(Boolean)) fail(400, "Choose at least one rule.");
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO segments (id, name, filter, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, filter = excluded.filter").bind(id, name, JSON.stringify(filter), Date.now()),
      logged(c, "Saved segment", id),
    ]);
    return c.json({ ok: true });
  })
  .delete("/admin/segments/:id", adminOnly, remove("segments", "segment"));
