import { Hono } from "hono";
import type { TranscriptState } from "../../shared/types";
import type { Line } from "../../shared/words";
import { mustBeOpen } from "../access";
import { adminOnly, readyListener } from "../auth";
import { isFreeNow, seesStories } from "../episodes";
import type { AppContext, AppEnv } from "../env";
import { queueTranscript } from "../transcripts";
import { fail, readJson } from "../util";
import { logged } from "./admin";
import { sendFile } from "./audio";

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_LINES = 20_000;

interface Row { audio_file_id: string | null; status: string | null; problem: string | null; draft_key: string | null; live_key: string | null }

async function find(c: AppContext): Promise<Row> {
  const row = await c.env.MAIN_DB.prepare(
    "SELECT e.audio_file_id, t.status, t.problem, t.draft_key, t.live_key FROM episodes e LEFT JOIN transcripts t ON t.audio_file_id = e.audio_file_id WHERE e.id = ?",
  ).bind(c.req.param("id")).first<Row>();
  return row ?? fail(404, "That episode isn't here.");
}

const versionOf = (key: string | null) => key && key.slice(-36);

const toState = (c: AppContext, row: Row): TranscriptState => ({
  canStart: Boolean(c.env.SONIOX_API_KEY),
  status: row.status === null ? "none" : row.status === "done" || row.status === "failed" ? row.status : "working",
  problem: row.problem,
  version: versionOf(row.draft_key),
  isLive: row.live_key !== null,
  hasChanges: row.draft_key !== null && row.draft_key !== row.live_key,
});

/** Checked word by word, because this is what every listener's player reads. */
function linesOf(value: unknown): Line[] {
  const time = (at: unknown) => typeof at === "number" && Number.isInteger(at) && at >= 0;
  const isWord = (word: unknown) => Array.isArray(word) && word.length === 3 && typeof word[0] === "string" && word[0].length > 0 && word[0].length <= 500 && time(word[1]) && time(word[2]);
  if (!Array.isArray(value) || value.length > MAX_LINES || !value.every((line) => Array.isArray(line) && line.length > 0 && line.every(isWord))) fail(400, "The transcript was not understood.");
  return value as Line[];
}

async function stored(c: AppContext, key: string): Promise<Response> {
  const object = await c.env.MEDIA.get(key);
  if (!object) {
    console.error(`A transcript is missing from storage: ${key}`);
    fail(404, "This transcript is missing.");
  }
  return new Response(object.body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" } });
}

export const transcripts = new Hono<AppEnv>()
  /** Lets Soniox fetch one recording. The address is long, random, and stops working once the words are back. */
  .get("/transcribing/:key", async (c) => {
    const row = await c.env.MAIN_DB.prepare(
      "SELECT a.storage_key, a.content_type, a.bytes FROM transcripts t JOIN audio_files a ON a.id = t.audio_file_id WHERE t.fetch_key = ? AND t.status IN ('sending', 'working')",
    ).bind(c.req.param("key")).first<{ storage_key: string; content_type: string; bytes: number }>();
    if (!row) fail(404, "That page isn't here.");
    return sendFile(c, row.storage_key, row.content_type, row.bytes);
  })

  /** The approved words. They are as protected as the audio itself. */
  .get("/episodes/:id/words", async (c) => {
    const listener = readyListener(c);
    const row = await c.env.MAIN_DB.prepare(
      `SELECT t.live_key, e.child_ages, e.is_free, e.paid_from, s.published = 1 AND e.status = 'published' AND e.publish_at <= ? AS live
       FROM episodes e JOIN shows s ON s.id = e.show_id JOIN transcripts t ON t.audio_file_id = e.audio_file_id WHERE e.id = ?`,
    ).bind(Date.now(), c.req.param("id")).first<{ live_key: string | null; child_ages: string | null; is_free: number; paid_from: number | null; live: number | null }>();
    if (!row || row.live_key === null || ((row.live !== 1 || (row.child_ages !== null && !seesStories(listener))) && !listener.isAdmin)) fail(404, "This episode has no transcript.");
    await mustBeOpen(c.env, listener, { id: c.req.param("id"), isFree: isFreeNow(row) });
    return stored(c, row.live_key);
  })

  .use("/admin/episodes/:id/transcript/*", adminOnly)
  .use("/admin/episodes/:id/transcript", adminOnly)
  .get("/admin/episodes/:id/transcript", async (c) => c.json(toState(c, await find(c))))
  .get("/admin/episodes/:id/transcript/draft", async (c) => {
    const { draft_key } = await find(c);
    return draft_key ? stored(c, draft_key) : fail(404, "There are no words yet.");
  })
  .post("/admin/episodes/:id/transcript", async (c) => {
    const { audio_file_id } = await find(c);
    if (!audio_file_id) fail(400, "Upload the audio first.");
    if (!c.env.SONIOX_API_KEY) fail(400, "Save your Soniox key in Cloudflare first, as SONIOX_API_KEY.");
    await c.env.MAIN_DB.batch([...queueTranscript(c.env, audio_file_id), logged(c, "Asked for a transcript", c.req.param("id"))]);
    return c.json(toState(c, await find(c)));
  })
  .put("/admin/episodes/:id/transcript", async (c) => {
    if (Number(c.req.header("content-length") ?? 0) > MAX_BYTES) fail(413, "This transcript is too long to save.");
    const row = await find(c);
    const body = await readJson(c);
    if (typeof body.publish !== "boolean") fail(400, "That request was not understood.");
    const lines = linesOf(body.lines);
    if (body.publish && lines.length === 0) fail(400, "There are no words to show.");
    const changed = "This transcript changed somewhere else. Reload the page to see the newest one.";
    if (row.status !== "done" || !row.draft_key || versionOf(row.draft_key) !== body.version) fail(409, changed);

    const key = `transcripts/${row.audio_file_id}/${crypto.randomUUID()}`;
    await c.env.MEDIA.put(key, JSON.stringify({ lines }));
    // Only if nothing else saved in the meantime.
    const { meta } = await c.env.MAIN_DB.prepare(
      "UPDATE transcripts SET draft_key = ?1, live_key = CASE WHEN ?2 = 1 THEN ?1 ELSE live_key END, updated_at = ?3 WHERE audio_file_id = ?4 AND draft_key = ?5 AND status = 'done'",
    ).bind(key, body.publish ? 1 : 0, Date.now(), row.audio_file_id, row.draft_key).run();
    if (meta.changes === 0) {
      await c.env.MEDIA.delete(key);
      fail(409, changed);
    }
    if (body.publish) await logged(c, "Showed the transcript to listeners", c.req.param("id")).run();
    const unused = [row.draft_key, row.live_key].filter((old) => old !== null && (body.publish || old !== row.live_key)) as string[];
    if (unused.length) await c.env.MEDIA.delete([...new Set(unused)]);
    return c.json(toState(c, await find(c)));
  })
  /** Hides it from listeners. The owner's copy stays. */
  .delete("/admin/episodes/:id/transcript/live", async (c) => {
    const row = await find(c);
    if (row.live_key) {
      await c.env.MAIN_DB.batch([
        c.env.MAIN_DB.prepare("UPDATE transcripts SET live_key = NULL, updated_at = ? WHERE audio_file_id = ?").bind(Date.now(), row.audio_file_id),
        logged(c, "Hid the transcript from listeners", c.req.param("id")),
      ]);
      if (row.live_key !== row.draft_key) await c.env.MEDIA.delete(row.live_key);
    }
    return c.json(toState(c, await find(c)));
  });
