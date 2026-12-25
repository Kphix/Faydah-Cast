import { Hono } from "hono";
import { fold } from "../../shared/fold";
import type { DraftHashtag, DraftState } from "../../shared/types";
import { adminOnly } from "../auth";
import { LONGEST, queueDraft } from "../drafts";
import type { AppContext, AppEnv } from "../env";
import { cleanTag } from "../hashtags";
import { fail, readJson, text } from "../util";
import { logged } from "./admin";

/** About five hours of speech. */
const MAX_WORDS = 600_000;

interface Row { has_words: number; is_free: number; now_title: string; status: string | null; problem: string | null; title: string; summary: string; description: string; hashtags: string }

async function find(c: AppContext): Promise<Row> {
  const row = await c.env.MAIN_DB.prepare(
    `SELECT EXISTS (SELECT 1 FROM transcripts t WHERE t.audio_file_id = e.audio_file_id AND t.draft_key IS NOT NULL) AS has_words, e.is_free, e.title AS now_title,
       d.status, d.problem, d.title, d.summary, d.description, d.hashtags
     FROM episodes e LEFT JOIN drafts d ON d.episode_id = e.id WHERE e.id = ?`,
  ).bind(c.req.param("id")).first<Row>();
  return row ?? fail(404, "That episode isn't here.");
}

const toState = (c: AppContext, row: Row): DraftState => ({
  canStart: Boolean(c.env.ANTHROPIC_API_KEY),
  hasWords: row.has_words === 1,
  isFree: row.is_free === 1,
  titleNow: row.now_title,
  status: row.status === null ? "none" : row.status === "done" || row.status === "failed" ? row.status : "working",
  problem: row.problem,
  draft: row.status === "done" ? { title: row.title, summary: row.summary, description: row.description, hashtags: JSON.parse(row.hashtags) as DraftHashtag[] } : null,
});

function hashtagsOf(value: unknown): DraftHashtag[] {
  const fits = (one: any) => typeof one?.tag === "string" && one.tag !== "" && cleanTag(one.tag) === one.tag && (one.views === null || (Number.isInteger(one.views) && one.views >= 0)) && typeof one.chosen === "boolean";
  if (!Array.isArray(value) || value.length > 30 || !value.every(fits)) fail(400, "Those hashtags were not understood.");
  return value.map(({ tag, views, chosen }) => ({ tag, views, chosen }));
}

export const postDrafts = new Hono<AppEnv>()
  .use("/admin/episodes/:id/draft", adminOnly)
  .get("/admin/episodes/:id/draft", async (c) => c.json(toState(c, await find(c))))
  .post("/admin/episodes/:id/draft", async (c) => {
    await find(c);
    if (!c.env.ANTHROPIC_API_KEY) fail(400, "Save your Claude key in Cloudflare first, as ANTHROPIC_API_KEY.");
    const words = text((await readJson(c)).words, "The transcript", MAX_WORDS);
    await c.env.MAIN_DB.batch([queueDraft(c.env, c.req.param("id"), words), logged(c, "Asked for a title and summary", c.req.param("id"))]);
    return c.json(toState(c, await find(c)));
  })
  /** The owner's approval: puts the words on the episode, and keeps the post to copy again later. */
  .put("/admin/episodes/:id/draft", async (c) => {
    const id = c.req.param("id");
    if ((await find(c)).status !== "done") fail(409, "This draft changed somewhere else. Reload the page to see the newest one.");
    const body = await readJson(c);
    const title = text(body.title, "Title", LONGEST.title);
    const summary = text(body.summary, "Short summary", LONGEST.summary, false);
    const description = text(body.description, "Description", LONGEST.description, false);
    const hashtags = JSON.stringify(hashtagsOf(body.hashtags));
    const now = Date.now();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE episodes SET title = ?, summary = ?, description = ?, search_text = ?, updated_at = ? WHERE id = ?").bind(title, summary, description, fold(`${title} ${summary} ${description}`), now, id),
      c.env.MAIN_DB.prepare("UPDATE drafts SET title = ?, summary = ?, description = ?, hashtags = ?, updated_at = ? WHERE episode_id = ? AND status = 'done'").bind(title, summary, description, hashtags, now, id),
      logged(c, "Used a drafted title and summary", id),
    ]);
    return c.json(toState(c, await find(c)));
  });
