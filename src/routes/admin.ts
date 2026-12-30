import { Hono } from "hono";
import { brand } from "../../brand/brand";
import { moods } from "../../brand/moods";
import { fold } from "../../shared/fold";
import type { AdminEpisode, AdminShow, AdminShowWithEpisodes, Feedback } from "../../shared/types";
import { give, listGiven, takeBack } from "../access";
import { adminOnly, signedIn } from "../auth";
import { CHAPTERS_WAIT } from "../chapters";
import { DRAFT_USED } from "../drafts";
import type { AppContext, AppEnv } from "../env";
import { coverUrl, pictureUrl } from "../episodes";
import { readStats } from "../stats";
import { queueTranscript, wordFiles } from "../transcripts";
import { fail, readJson, text, whole } from "../util";
import { setTopics, topicIds } from "./topics";

/** Every part except the last must be this size. Small enough for any connection to retry quickly. */
export const PART_BYTES = 10 * 1024 * 1024;
const MAX_AUDIO_BYTES = 2 * 1024 * 1024 * 1024;
/** Questions to talk about after a child's story. */
const MAX_QUESTIONS = 2;
const MAX_COVER_BYTES = 5 * 1024 * 1024;

interface ShowRow { id: string; title: string; description: string; cover_key: string | null; published: number; is_invocations: number; is_audiobook: number }
interface EpisodeRow {
  id: string; show_id: string; title: string; number: number | null; description: string; summary: string;
  status: "draft" | "published"; publish_at: number | null;
  topic_ids: string; moods: string; picture_key: string | null; is_free: number; paid_from: number | null; usual_times: number | null; child_ages: string | null; child_questions: string;
  bytes: number | null; duration_ms: number | null; content_type: string | null; audio_file_id: string | null; words_ready: number; chapters_ready: number; post: AdminEpisode["post"];
}

const toShow = (row: ShowRow): AdminShow => ({
  id: row.id, title: row.title, description: row.description, published: row.published === 1, isInvocations: row.is_invocations === 1, isAudiobook: row.is_audiobook === 1, coverUrl: coverUrl(row.id, row.cover_key),
});

const toEpisode = (row: EpisodeRow): AdminEpisode => ({
  id: row.id, showId: row.show_id, pictureUrl: pictureUrl(row.id, row.picture_key), title: row.title, number: row.number, description: row.description, summary: row.summary,
  status: row.status, publishAt: row.publish_at, topicIds: JSON.parse(row.topic_ids) as string[], moods: JSON.parse(row.moods) as string[], isFree: row.is_free === 1, paidFrom: row.paid_from, usualTimes: row.usual_times, childAges: row.child_ages, childQuestions: JSON.parse(row.child_questions) as string[],
  audio: row.bytes === null ? null : { bytes: row.bytes, durationMs: row.duration_ms!, contentType: row.content_type!, version: row.audio_file_id!.slice(-8) },
  wordsReady: row.words_ready === 1, post: row.post, chaptersReady: row.chapters_ready === 1,
});

const EPISODES = `SELECT e.id, e.show_id, e.title, e.number, e.description, e.summary, e.status, e.publish_at, e.picture_key, e.is_free, e.paid_from, e.usual_times, e.child_ages, e.child_questions,
  (SELECT json_group_array(topic_id) FROM episode_topics WHERE episode_id = e.id) AS topic_ids,
  (SELECT json_group_array(mood) FROM episode_moods WHERE episode_id = e.id) AS moods, a.bytes, a.duration_ms, a.content_type, e.audio_file_id,
  EXISTS (SELECT 1 FROM transcripts t WHERE t.audio_file_id = e.audio_file_id AND t.status = 'done' AND t.live_key IS NULL) AS words_ready,
  EXISTS (SELECT 1 FROM chapters h WHERE h.audio_file_id = e.audio_file_id AND ${CHAPTERS_WAIT}) AS chapters_ready,
  CASE WHEN d.status IN ('queued', 'writing') THEN 'writing'
    WHEN d.status = 'done' THEN CASE WHEN ${DRAFT_USED} THEN 'used' ELSE 'ready' END
    WHEN EXISTS (SELECT 1 FROM transcripts t WHERE t.audio_file_id = e.audio_file_id AND t.draft_key IS NOT NULL) THEN 'possible' END AS post
  FROM episodes e LEFT JOIN audio_files a ON a.id = e.audio_file_id LEFT JOIN drafts d ON d.episode_id = e.id`;

async function findShow(c: AppContext, id: string): Promise<ShowRow> {
  const row = await c.env.MAIN_DB.prepare("SELECT id, title, description, cover_key, published, is_invocations, is_audiobook FROM shows WHERE id = ?").bind(id).first<ShowRow>();
  return row ?? fail(404, "That show isn't here.");
}

async function findEpisode(c: AppContext, id: string): Promise<EpisodeRow> {
  const row = await c.env.MAIN_DB.prepare(`${EPISODES} WHERE e.id = ?`).bind(id).first<EpisodeRow>();
  return row ?? fail(404, "That episode isn't here.");
}

/** Someone who paid must be able to keep listening, so what they bought can be hidden from new listeners but not deleted. */
async function refuseIfSold(c: AppContext, kind: "episode" | "show", id: string, instead = "it can't be deleted. You can still remove its price, so nobody new buys it"): Promise<void> {
  const sold = await c.env.MAIN_DB.prepare("SELECT 1 FROM sales s JOIN prices p ON p.id = s.price_id WHERE p.kind = ? AND p.target_id = ? AND s.status = 'paid' AND s.user_id IS NOT NULL LIMIT 1").bind(kind, id).first();
  if (sold) fail(409, `People have paid for this ${kind}, so ${instead}.`);
}

export function logged(c: AppContext, action: string, target: string) {
  return c.env.MAIN_DB.prepare("INSERT INTO admin_log (admin_email, action, target, created_at) VALUES (?, ?, ?, ?)")
    .bind(signedIn(c).email, action, target, Date.now());
}

const startsWith = (bytes: Uint8Array, text: string, at = 0) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

/** Names the kind of file from its first bytes, because a file's name and claimed type can be wrong. */
export function audioType(head: Uint8Array): string | null {
  if (startsWith(head, "ID3") || (head[0] === 0xff && [0xfb, 0xf3, 0xf2, 0xfa].includes(head[1] ?? 0))) return "audio/mpeg";
  if (startsWith(head, "ftyp", 4)) return "audio/mp4";
  return null;
}

function imageType(head: Uint8Array): string | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (startsWith(head, "PNG", 1)) return "image/png";
  if (startsWith(head, "RIFF") && startsWith(head, "WEBP", 8)) return "image/webp";
  return null;
}

/** Stores a picture the owner chose and gives back where it is. */
export async function savePicture(c: AppContext, folder: string): Promise<string> {
  if (Number(c.req.header("content-length") ?? 0) > MAX_COVER_BYTES) fail(413, "Use an image smaller than 5 MB.");
  const image = await c.req.arrayBuffer();
  if (image.byteLength > MAX_COVER_BYTES) fail(413, "Use an image smaller than 5 MB.");
  const type = imageType(new Uint8Array(image, 0, Math.min(12, image.byteLength)));
  if (!type) fail(415, "Use a JPG, PNG or WebP image.");
  const key = `${folder}/${crypto.randomUUID()}`;
  await c.env.MEDIA.put(key, image, { httpMetadata: { contentType: type } });
  return key;
}

interface UploadRow { id: string; storage_key: string; upload_id: string; bytes: number }

async function findUpload(c: AppContext): Promise<UploadRow> {
  const row = await c.env.MAIN_DB.prepare("SELECT id, storage_key, upload_id, bytes FROM audio_files WHERE id = ? AND episode_id = ? AND status = 'uploading'")
    .bind(c.req.param("uploadId"), c.req.param("id")).first<UploadRow>();
  return row ?? fail(404, "That upload has ended. Start it again.");
}

export const admin = new Hono<AppEnv>()
  .use(adminOnly)
  .get("/shows", async (c) => {
    const { results } = await c.env.MAIN_DB.prepare("SELECT id, title, description, cover_key, published, is_invocations, is_audiobook FROM shows ORDER BY created_at DESC").all<ShowRow>();
    const { results: episodes } = await c.env.MAIN_DB.prepare(`${EPISODES} ORDER BY e.created_at DESC`).all<EpisodeRow>();
    return c.json<AdminShowWithEpisodes[]>(results.map((show) => ({ ...toShow(show), episodes: episodes.filter((episode) => episode.show_id === show.id).map(toEpisode) })));
  })
  .post("/shows", async (c) => {
    const body = await readJson(c);
    const id = crypto.randomUUID();
    const now = Date.now();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO shows (id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
        .bind(id, text(body.title, "Title", 200), text(body.description, "Description", 5000, false), now, now),
      logged(c, "Created show", id),
    ]);
    return c.json(toShow(await findShow(c, id)), 201);
  })
  .get("/shows/:id", async (c) => {
    const show = await findShow(c, c.req.param("id"));
    const { results } = await c.env.MAIN_DB.prepare(`${EPISODES} WHERE e.show_id = ? ORDER BY e.created_at DESC`).bind(show.id).all<EpisodeRow>();
    return c.json({ show: toShow(show), episodes: results.map(toEpisode) });
  })
  .put("/shows/:id", async (c) => {
    const show = await findShow(c, c.req.param("id"));
    const body = await readJson(c);
    if (typeof body.published !== "boolean" || typeof body.isInvocations !== "boolean" || typeof body.isAudiobook !== "boolean") fail(400, "That request was not understood.");
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE shows SET title = ?, description = ?, published = ?, is_invocations = ?, is_audiobook = ?, updated_at = ? WHERE id = ?")
        .bind(text(body.title, "Title", 200), text(body.description, "Description", 5000, false), body.published ? 1 : 0, body.isInvocations ? 1 : 0, body.isAudiobook ? 1 : 0, Date.now(), show.id),
      logged(c, body.published ? "Saved show (visible)" : "Saved show (hidden)", show.id),
    ]);
    return c.json(toShow(await findShow(c, show.id)));
  })
  .delete("/shows/:id", async (c) => {
    const show = await findShow(c, c.req.param("id"));
    // Checked again inside the delete, so an episode added a moment ago is never lost.
    await refuseIfSold(c, "show", show.id);
    const { meta } = await c.env.MAIN_DB.prepare("DELETE FROM shows WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM episodes WHERE show_id = ?1)").bind(show.id).run();
    if (meta.changes === 0) fail(409, "Delete its episodes first.");
    await logged(c, `Deleted show: ${show.title}`, show.id).run();
    if (show.cover_key) await c.env.MEDIA.delete(show.cover_key);
    return c.json({ ok: true });
  })
  .put("/shows/:id/cover", async (c) => {
    const show = await findShow(c, c.req.param("id"));
    const key = await savePicture(c, `covers/${show.id}`);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE shows SET cover_key = ?, updated_at = ? WHERE id = ?").bind(key, Date.now(), show.id),
      logged(c, "Changed cover", show.id),
    ]);
    if (show.cover_key) await c.env.MEDIA.delete(show.cover_key);
    return c.json(toShow(await findShow(c, show.id)));
  })
  /** A new episode in a show of children's stories starts as one, so it can't slip out to everyone by accident. */
  .post("/shows/:id/episodes", async (c) => {
    const show = await findShow(c, c.req.param("id"));
    const body = await readJson(c);
    const id = crypto.randomUUID();
    const now = Date.now();
    const title = text(body.title, "Title", 200);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(`INSERT INTO episodes (id, show_id, title, search_text, created_at, updated_at, child_ages) VALUES (?1, ?2, ?3, ?4, ?5, ?5,
        CASE WHEN EXISTS (SELECT 1 FROM episodes WHERE show_id = ?2 AND child_ages IS NULL) THEN NULL ELSE (SELECT child_ages FROM episodes WHERE show_id = ?2 ORDER BY created_at DESC LIMIT 1) END)`)
        .bind(id, show.id, title, fold(title), now),
      logged(c, "Created episode", id),
    ]);
    return c.json(toEpisode(await findEpisode(c, id)), 201);
  })
  .get("/episodes/:id", async (c) => c.json(toEpisode(await findEpisode(c, c.req.param("id")))))
  .put("/episodes/:id", async (c) => {
    const episode = await findEpisode(c, c.req.param("id"));
    const body = await readJson(c);
    if (body.status !== "draft" && body.status !== "published") fail(400, "That request was not understood.");
    if (body.status === "published" && episode.bytes === null) fail(409, "Upload the audio before publishing.");
    const publishAt = body.publishAt === null || body.publishAt === undefined
      ? body.status === "published" ? episode.publish_at ?? Date.now() : null
      : whole(body.publishAt, "Publish date", 0, 32_503_680_000_000);
    const isFree = body.isFree === undefined ? episode.is_free === 1 : body.isFree === true;
    const paidFrom = !isFree || body.paidFrom === null ? null : body.paidFrom === undefined ? episode.paid_from : whole(body.paidFrom, "Last free day", 0, 32_503_680_000_000);
    // A date that has passed can stay, but not be chosen: listeners must hear about it while the episode is still free.
    if (paidFrom !== null && paidFrom !== episode.paid_from && paidFrom <= Date.now()) fail(400, "Choose a last free day that hasn't passed.");
    if (paidFrom !== null && publishAt !== null && publishAt >= paidFrom) fail(400, "The last free day comes before the episode goes live. Choose a later day.");
    const suits = body.moods === undefined ? null : Array.isArray(body.moods) ? moods.filter(({ id }) => (body.moods as unknown[]).includes(id)).map(({ id }) => id) : fail(400, "Those moods were not understood.");
    const number = body.number === null || body.number === undefined ? null : whole(body.number, "Episode number", 0, 100_000);
    const usualTimes = body.usualTimes === null || body.usualTimes === undefined ? null : whole(body.usualTimes, "Usual count", 1, 9999);
    const childAges = body.childAges === undefined ? episode.child_ages : body.childAges === null ? null : brand.kids.groups.find(({ id }) => id === body.childAges)?.id ?? fail(400, "Choose an age group.");
    // Someone who paid must keep finding it where it was.
    if (childAges !== null && episode.child_ages === null) await refuseIfSold(c, "episode", episode.id, "it can't move to Kids stories");
    const childQuestions = body.childQuestions === undefined ? JSON.parse(episode.child_questions) as string[]
      : Array.isArray(body.childQuestions) && body.childQuestions.length <= MAX_QUESTIONS ? body.childQuestions.map((one) => text(one, "Question", 200, false)).filter(Boolean) : fail(400, "Those questions were not understood.");
    const title = text(body.title, "Title", 200);
    const description = text(body.description, "Description", 20_000, false);
    const summary = body.summary === undefined ? episode.summary : text(body.summary, "Short summary", 200, false);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE episodes SET title = ?, is_free = ?, paid_from = ?, usual_times = ?, number = ?, description = ?, summary = ?, search_text = ?, status = ?, publish_at = ?, child_ages = ?, child_questions = ?, updated_at = ? WHERE id = ?")
        .bind(title, isFree ? 1 : 0, paidFrom, usualTimes, number, description, summary, fold(`${title} ${summary} ${description}`), body.status, publishAt, childAges, JSON.stringify(childQuestions), Date.now(), episode.id),
      ...(body.topicIds === undefined ? [] : setTopics(c, "episode", episode.id, topicIds(body.topicIds))),
      ...(suits === null ? [] : [
        c.env.MAIN_DB.prepare("DELETE FROM episode_moods WHERE episode_id = ?").bind(episode.id),
        c.env.MAIN_DB.prepare("INSERT INTO episode_moods (mood, episode_id) SELECT value, ? FROM json_each(?)").bind(episode.id, JSON.stringify(suits)),
      ]),
      logged(c, `Saved episode (${body.status})`, episode.id),
    ]);
    return c.json(toEpisode(await findEpisode(c, episode.id)));
  })
  .delete("/episodes/:id", async (c) => {
    const episode = await findEpisode(c, c.req.param("id"));
    await refuseIfSold(c, "episode", episode.id);
    const { results: files } = await c.env.MAIN_DB.prepare("SELECT id, storage_key, upload_id FROM audio_files WHERE episode_id = ?")
      .bind(episode.id).all<{ id: string; storage_key: string; upload_id: string | null }>();
    const words = await wordFiles(c, files.map((file) => file.id));
    // Favourites, reminders, reflections and the like go with the episode. Past listening stays in the totals.
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("DELETE FROM audio_files WHERE episode_id = ?").bind(episode.id),
      c.env.MAIN_DB.prepare("DELETE FROM episodes WHERE id = ?").bind(episode.id),
      logged(c, `Deleted episode: ${episode.title}`, episode.id),
    ]);
    await c.env.MEDIA.delete([...files.map((file) => file.storage_key), ...words, ...(episode.picture_key ? [episode.picture_key] : [])]);
    // An upload that never finished holds space until it is ended.
    await Promise.allSettled(files.filter((file) => file.upload_id).map((file) => c.env.MEDIA.resumeMultipartUpload(file.storage_key, file.upload_id!).abort()));
    return c.json({ ok: true });
  })
  .put("/episodes/:id/picture", async (c) => {
    const episode = await findEpisode(c, c.req.param("id"));
    const key = await savePicture(c, `pictures/${episode.id}`);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE episodes SET picture_key = ?, updated_at = ? WHERE id = ?").bind(key, Date.now(), episode.id),
      logged(c, "Changed episode picture", episode.id),
    ]);
    if (episode.picture_key) await c.env.MEDIA.delete(episode.picture_key);
    return c.json(toEpisode(await findEpisode(c, episode.id)));
  })
  .delete("/episodes/:id/picture", async (c) => {
    const episode = await findEpisode(c, c.req.param("id"));
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE episodes SET picture_key = NULL, updated_at = ? WHERE id = ?").bind(Date.now(), episode.id),
      logged(c, "Removed episode picture", episode.id),
    ]);
    if (episode.picture_key) await c.env.MEDIA.delete(episode.picture_key);
    return c.json(toEpisode(await findEpisode(c, episode.id)));
  })

  // Audio arrives in parts, so a long file survives a dropped connection and never has to fit in memory.
  .post("/episodes/:id/uploads", async (c) => {
    const episode = await findEpisode(c, c.req.param("id"));
    const body = await readJson(c);
    const bytes = whole(body.bytes, "File size", 1, MAX_AUDIO_BYTES);
    const durationMs = whole(body.durationMs, "Length", 1000, 24 * 3_600_000);
    const id = crypto.randomUUID();
    const key = `audio/${episode.id}/${id}`;
    const upload = await c.env.MEDIA.createMultipartUpload(key);
    await c.env.MAIN_DB.prepare(
      "INSERT INTO audio_files (id, episode_id, storage_key, upload_id, status, content_type, bytes, duration_ms, created_at) VALUES (?, ?, ?, ?, 'uploading', '', ?, ?, ?)",
    ).bind(id, episode.id, key, upload.uploadId, bytes, durationMs, Date.now()).run();
    return c.json({ uploadId: id, partBytes: PART_BYTES }, 201);
  })
  .put("/episodes/:id/uploads/:uploadId/:part", async (c) => {
    const upload = await findUpload(c);
    const parts = Math.ceil(upload.bytes / PART_BYTES);
    const part = whole(Number(c.req.param("part")), "Part", 1, parts);
    const expected = part < parts ? PART_BYTES : upload.bytes - PART_BYTES * (parts - 1);
    if (Number(c.req.header("content-length")) !== expected) fail(400, "Part of the file is missing. Try again.");
    const data = await c.req.arrayBuffer();
    if (data.byteLength !== expected) fail(400, "Part of the file is missing. Try again.");
    if (part === 1) {
      const type = audioType(new Uint8Array(data, 0, Math.min(12, data.byteLength)));
      if (!type) fail(415, "Use an MP3 or M4A file.");
      await c.env.MAIN_DB.prepare("UPDATE audio_files SET content_type = ? WHERE id = ?").bind(type, upload.id).run();
    }
    const { etag } = await c.env.MEDIA.resumeMultipartUpload(upload.storage_key, upload.upload_id).uploadPart(part, data);
    return c.json({ partNumber: part, etag });
  })
  .post("/episodes/:id/uploads/:uploadId/finish", async (c) => {
    const upload = await findUpload(c);
    const body = await readJson(c);
    const parts = Math.ceil(upload.bytes / PART_BYTES);
    if (!Array.isArray(body.parts) || body.parts.length !== parts) fail(400, "Part of the file is missing. Try again.");
    const uploaded = body.parts.map((part: { partNumber?: unknown; etag?: unknown }) => ({
      partNumber: whole(part?.partNumber, "Part", 1, parts), etag: text(part?.etag, "Part", 200),
    }));
    const object = await c.env.MEDIA.resumeMultipartUpload(upload.storage_key, upload.upload_id).complete(uploaded);
    if (object.size !== upload.bytes) {
      await c.env.MEDIA.delete(upload.storage_key);
      fail(400, "The file did not arrive whole. Upload it again.");
    }

    const episodeId = c.req.param("id");
    const old = await c.env.MAIN_DB.prepare("SELECT id, storage_key FROM audio_files WHERE episode_id = ? AND status = 'ready'")
      .bind(episodeId).all<{ id: string; storage_key: string }>();
    const words = await wordFiles(c, old.results.map((file) => file.id));
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE audio_files SET status = 'ready', upload_id = NULL WHERE id = ?").bind(upload.id),
      c.env.MAIN_DB.prepare("UPDATE episodes SET audio_file_id = ?, updated_at = ? WHERE id = ?").bind(upload.id, Date.now(), episodeId),
      ...old.results.map((file) => c.env.MAIN_DB.prepare("DELETE FROM audio_files WHERE id = ?").bind(file.id)),
      // New audio has new timings, so its words start again too.
      ...queueTranscript(c.env, upload.id),
      logged(c, old.results.length ? "Replaced audio" : "Added audio", episodeId),
    ]);
    if (old.results.length) await c.env.MEDIA.delete([...old.results.map((file) => file.storage_key), ...words]);
    return c.json(toEpisode(await findEpisode(c, episodeId)));
  })
  .get("/access", async (c) => c.json(await listGiven(c)))
  .post("/access", async (c) => {
    await give(c, await readJson(c), (action, target) => logged(c, action, target));
    return c.json({ ok: true });
  })
  .delete("/access/:id", async (c) => {
    await takeBack(c, (action, target) => logged(c, action, target));
    return c.json({ ok: true });
  })
  .get("/feedback", async (c) => {
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT f.id, u."email" AS email, f.message, f.created_at, f.handled_at FROM feedback f JOIN "user" u ON u."id" = f.user_id
       ORDER BY f.handled_at IS NOT NULL, f.created_at DESC LIMIT 200`,
    ).all<{ id: number; email: string; message: string; created_at: number; handled_at: number | null }>();
    return c.json(results.map((row): Feedback => ({ id: row.id, email: row.email, message: row.message, createdAt: row.created_at, handled: row.handled_at !== null })));
  })
  .put("/feedback/:id", async (c) => {
    const { handled } = await readJson(c);
    if (typeof handled !== "boolean") fail(400, "That request was not understood.");
    await c.env.MAIN_DB.prepare("UPDATE feedback SET handled_at = ? WHERE id = ?").bind(handled ? Date.now() : null, whole(Number(c.req.param("id")), "Feedback", 1, Number.MAX_SAFE_INTEGER)).run();
    return c.json({ ok: true });
  })
  .get("/stats", async (c) => {
    const days = whole(Number(c.req.query("days") ?? 30), "Days", 1, 366);
    return c.json(await readStats(c.env, days));
  });
