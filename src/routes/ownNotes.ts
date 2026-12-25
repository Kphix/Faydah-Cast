import { Hono } from "hono";
import type { OwnComment, OwnNote } from "../../shared/types";
import { readyListener } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { fail, readJson, text } from "../util";

/** Far more than anyone should need. They only stop the database being filled on purpose. */
const [MAX_NOTES, MAX_COMMENTS] = [2000, 5000];
const LONGEST = 10_000;

const words = async (c: AppContext, what: string) => text((await readJson(c)).message, what, LONGEST);

/** Runs a change that only ever touches what the listener wrote. */
async function changed(c: AppContext, sql: string, ...values: (string | number)[]) {
  const { meta } = await c.env.MAIN_DB.prepare(sql).bind(...values).run();
  if (meta.changes === 0) fail(404, "That isn't here.");
  return c.json({ ok: true });
}

async function comment(c: AppContext, column: "note_id" | "post_id", findIt: string) {
  const listener = readyListener(c);
  const message = await words(c, "Your comment");
  const about = await c.env.MAIN_DB.prepare(findIt).bind(c.req.param("id"), listener.id).first<{ id: string }>();
  if (!about) fail(404, "That isn't here.");
  const id = crypto.randomUUID();
  const { meta } = await c.env.MAIN_DB.prepare(`INSERT INTO own_comments (id, user_id, ${column}, message, created_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM own_comments WHERE user_id = ?2) < ?6`)
    .bind(id, listener.id, about.id, message, Date.now(), MAX_COMMENTS).run();
  if (meta.changes === 0) fail(409, `You have ${MAX_COMMENTS.toLocaleString("en")} comments. Delete some to add more.`);
  return c.json({ id }, 201);
}

export const ownNotes = new Hono<AppEnv>()
  .get("/own-notes", async (c) => {
    const { id } = readyListener(c);
    const [notes, comments] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("SELECT id, message, created_at AS createdAt FROM own_notes WHERE user_id = ? ORDER BY created_at DESC").bind(id),
      c.env.MAIN_DB.prepare("SELECT id, note_id AS noteId, message, created_at AS createdAt FROM own_comments WHERE user_id = ? AND note_id IS NOT NULL ORDER BY created_at").bind(id),
    ]);
    const byNote = new Map<string, OwnComment[]>();
    for (const { noteId, ...one } of comments!.results as (OwnComment & { noteId: string })[]) byNote.set(noteId, [...(byNote.get(noteId) ?? []), one]);
    return c.json((notes!.results as Omit<OwnNote, "comments">[]).map((note): OwnNote => ({ ...note, comments: byNote.get(note.id) ?? [] })));
  })
  .post("/own-notes", async (c) => {
    const listener = readyListener(c);
    const message = await words(c, "Your note");
    const id = crypto.randomUUID();
    const { meta } = await c.env.MAIN_DB.prepare("INSERT INTO own_notes (id, user_id, message, created_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM own_notes WHERE user_id = ?2) < ?5")
      .bind(id, listener.id, message, Date.now(), MAX_NOTES).run();
    if (meta.changes === 0) fail(409, `You have ${MAX_NOTES.toLocaleString("en")} notes. Delete some to add more.`);
    return c.json({ id }, 201);
  })
  .put("/own-notes/:id", async (c) => changed(c, "UPDATE own_notes SET message = ? WHERE id = ? AND user_id = ?", await words(c, "Your note"), c.req.param("id"), readyListener(c).id))
  .delete("/own-notes/:id", (c) => changed(c, "DELETE FROM own_notes WHERE id = ? AND user_id = ?", c.req.param("id"), readyListener(c).id))
  .post("/own-notes/:id/comments", (c) => comment(c, "note_id", "SELECT id FROM own_notes WHERE id = ? AND user_id = ?"))
  /** Their own comments under something the owner shared. */
  .get("/posts/:id/comments", async (c) => {
    const { results } = await c.env.MAIN_DB.prepare("SELECT id, message, created_at AS createdAt FROM own_comments WHERE post_id = ? AND user_id = ? ORDER BY created_at").bind(c.req.param("id"), readyListener(c).id).all<OwnComment>();
    return c.json(results);
  })
  .post("/posts/:id/comments", (c) => comment(c, "post_id", "SELECT id FROM posts WHERE id = ?1 AND published_at IS NOT NULL AND ?2 <> ''"))
  .delete("/own-comments/:id", (c) => changed(c, "DELETE FROM own_comments WHERE id = ? AND user_id = ?", c.req.param("id"), readyListener(c).id));
