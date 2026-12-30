import { Hono } from "hono";
import type { Chapter, ChaptersState } from "../../shared/types";
import { mustBeOpen } from "../access";
import { adminOnly, readyListener } from "../auth";
import { LONGEST_NAME, MOST_CHAPTERS, queueChapters, type SaidLine } from "../chapters";
import { isFreeNow } from "../episodes";
import type { AppContext, AppEnv } from "../env";
import { fail, readJson, text, whole } from "../util";
import { logged } from "./admin";

/** About five hours of speech. */
const MAX_LETTERS = 600_000;
const MAX_LINES = 20_000;

interface Row { audio_file_id: string; duration_ms: number; has_words: number; status: string | null; problem: string | null; draft: string | null; live: string | null; updated_at: number | null }

async function find(c: AppContext): Promise<Row> {
  const row = await c.env.MAIN_DB.prepare(
    `SELECT e.audio_file_id, a.duration_ms, EXISTS (SELECT 1 FROM transcripts t WHERE t.audio_file_id = e.audio_file_id AND t.draft_key IS NOT NULL) AS has_words,
       h.status, h.problem, h.draft, h.live, h.updated_at
     FROM episodes e JOIN audio_files a ON a.id = e.audio_file_id LEFT JOIN chapters h ON h.audio_file_id = e.audio_file_id WHERE e.id = ?`,
  ).bind(c.req.param("id")).first<Row>();
  return row ?? fail(404, "That episode has no audio yet.");
}

const toState = (row: Row): ChaptersState => ({
  hasWords: row.has_words === 1,
  durationMs: row.duration_ms,
  status: row.status === null ? "none" : row.status === "done" || row.status === "failed" ? row.status : "working",
  problem: row.problem,
  chapters: row.draft === null ? null : JSON.parse(row.draft) as Chapter[],
  version: row.updated_at ?? 0,
  isLive: row.live !== null,
  hasChanges: row.draft !== null && row.draft !== row.live,
});

function linesOf(value: unknown): SaidLine[] {
  const fits = (one: unknown) => Array.isArray(one) && one.length === 2 && Number.isInteger(one[0]) && one[0] >= 0 && typeof one[1] === "string";
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LINES || !value.every(fits)) fail(400, "The transcript was not understood.");
  const lines = value as SaidLine[];
  if (lines.reduce((sum, [, words]) => sum + words.length, 0) > MAX_LETTERS) fail(400, "This transcript is too long to divide into chapters.");
  return lines;
}

function chaptersOf(value: unknown, durationMs: number): Chapter[] {
  if (!Array.isArray(value) || value.length > MOST_CHAPTERS) fail(400, `An episode can have at most ${MOST_CHAPTERS} chapters.`);
  const chapters = value.map((one): Chapter => ({ start: whole(one?.start, "A chapter's time", 0, durationMs - 1), title: text(one?.title, "A chapter's name", LONGEST_NAME) }));
  chapters.sort((a, b) => a.start - b.start);
  if (chapters.some(({ start }, i) => i > 0 && start === chapters[i - 1]!.start)) fail(400, "Two chapters start at the same time.");
  return chapters;
}

export const chapters = new Hono<AppEnv>()
  /** The approved chapters. They come from the words, so they are as protected as the words. */
  .get("/episodes/:id/chapters", async (c) => {
    const listener = readyListener(c);
    const id = c.req.param("id");
    const row = await c.env.MAIN_DB.prepare(
      `SELECT h.live, e.is_free, e.paid_from, s.published = 1 AND e.status = 'published' AND e.publish_at <= ? AND e.child_ages IS NULL AS open
       FROM episodes e JOIN shows s ON s.id = e.show_id JOIN chapters h ON h.audio_file_id = e.audio_file_id WHERE e.id = ?`,
    ).bind(Date.now(), id).first<{ live: string | null; is_free: number; paid_from: number | null; open: number | null }>();
    if (!row || row.live === null || (row.open !== 1 && !listener.isAdmin)) fail(404, "This episode has no chapters.");
    await mustBeOpen(c.env, listener, { id, isFree: isFreeNow(row) });
    return c.json(JSON.parse(row.live) as Chapter[]);
  })

  .use("/admin/episodes/:id/chapters", adminOnly)
  .get("/admin/episodes/:id/chapters", async (c) => c.json(toState(await find(c))))
  .post("/admin/episodes/:id/chapters", async (c) => {
    const { audio_file_id } = await find(c);
    const lines = linesOf((await readJson(c)).lines);
    await c.env.MAIN_DB.batch([queueChapters(c.env, audio_file_id, lines), logged(c, "Asked for chapters", c.req.param("id"))]);
    return c.json(toState(await find(c)));
  })
  /** Saves the owner's copy, and shows it to listeners when asked to. */
  .put("/admin/episodes/:id/chapters", async (c) => {
    const row = await find(c);
    const body = await readJson(c);
    if (typeof body.publish !== "boolean") fail(400, "That request was not understood.");
    const listed = chaptersOf(body.chapters, row.duration_ms);
    if (body.publish && listed.length === 0) fail(400, "There are no chapters to show.");
    const draft = JSON.stringify(listed);
    const changed = "These chapters changed somewhere else. Reload the page to see the newest ones.";
    if (body.version !== (row.updated_at ?? 0)) fail(409, changed);
    // The version always moves on, even for two saves within the same instant.
    const { meta } = await c.env.MAIN_DB.prepare(
      `INSERT INTO chapters (audio_file_id, status, draft, live, created_at, updated_at) VALUES (?1, 'done', ?2, ?3, ?4, ?4)
       ON CONFLICT (audio_file_id) DO UPDATE SET status = 'done', problem = NULL, draft = ?2, live = ?3, updated_at = ?4 WHERE updated_at = ?5 AND status IN ('done', 'failed')`,
    ).bind(row.audio_file_id, draft, body.publish ? draft : row.live, Math.max(Date.now(), (row.updated_at ?? 0) + 1), row.updated_at ?? 0).run();
    if (meta.changes === 0) fail(409, changed);
    if (body.publish) await logged(c, "Showed the chapters to listeners", c.req.param("id")).run();
    return c.json(toState(await find(c)));
  })
  /** Hides them from listeners. The owner's copy stays. */
  .delete("/admin/episodes/:id/chapters", async (c) => {
    const row = await find(c);
    if (row.live !== null) {
      await c.env.MAIN_DB.batch([
        c.env.MAIN_DB.prepare("UPDATE chapters SET live = NULL, updated_at = MAX(?, updated_at + 1) WHERE audio_file_id = ?").bind(Date.now(), row.audio_file_id),
        logged(c, "Hid the chapters from listeners", c.req.param("id")),
      ]);
    }
    return c.json(toState(await find(c)));
  });
