import { Hono } from "hono";
import { SHOW_IS_OPEN } from "../episodes";
import type { AdminPost, PostPage, Shelves } from "../../shared/types";
import { isPaying } from "../access";
import { sendAnnouncements } from "../announcements";
import { adminOnly, readyListener } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { publicKey } from "../push";
import { listUpdates, type PostRow, toPost } from "../updates";
import { fail, readJson, text } from "../util";
import { resultsOf } from "../weekly";
import { logged, savePicture } from "./admin";
import { sendFile } from "./audio";
import { sendPicture, SHOW_COLUMNS, type ShowRow, toShow } from "./catalogue";

const MAX_PDF_BYTES = 50 * 1024 * 1024;
const LONGEST = 20_000;
/** Longer than these and phones cut a notification off. */
const [NOTICE_TITLE, NOTICE_MESSAGE] = [45, 140];
const KINDS = ["news", "note", "answer", "pdf"] as const;

async function findPost(c: AppContext): Promise<PostRow> {
  const row = await c.env.MAIN_DB.prepare("SELECT * FROM posts WHERE id = ?").bind(c.req.param("id")).first<PostRow>();
  // To everyone else, a draft doesn't exist yet.
  if (!row || (row.published_at === null && !c.get("listener")?.isAdmin)) fail(404, "That isn't here.");
  return row;
}

const toAdmin = (row: PostRow): AdminPost => ({ ...toPost(row), body: row.body, bytes: row.file_bytes, opens: row.opens, fromPoll: row.poll_id !== null });
const saved = async (c: AppContext) => c.json(toAdmin(await findPost(c)));
const cut = (words: string, most: number) => (words.length > most ? `${words.slice(0, most - 1).trimEnd()}…` : words);

export const posts = new Hono<AppEnv>()
  .get("/updates", async (c) => c.json(await listUpdates(c.env, readyListener(c))))
  .put("/me/updates-seen", async (c) => {
    await c.env.MAIN_DB.prepare("UPDATE profiles SET updates_seen_at = ? WHERE user_id = ?").bind(Date.now(), readyListener(c).id).run();
    return c.json({ ok: true });
  })
  /** What there is to browse. Like the home page, it names things and never holds the audio or files. */
  .get("/browse", async (c) => {
    const [shows, shared] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(`SELECT ${SHOW_COLUMNS} FROM shows WHERE ${SHOW_IS_OPEN} AND is_invocations = 0 ORDER BY title LIMIT 500`),
      c.env.MAIN_DB.prepare("SELECT * FROM posts WHERE published_at IS NOT NULL AND kind <> 'news' ORDER BY published_at DESC LIMIT 500"),
    ]);
    return c.json<Shelves>({ shows: (shows!.results as ShowRow[]).map(toShow), posts: (shared!.results as PostRow[]).map(toPost) });
  })
  .get("/posts/:id", async (c) => {
    const row = await findPost(c);
    const listener = c.get("listener");
    const locked = !listener?.ready ? "signIn" : row.is_free === 1 || isPaying(listener) ? null : "members";
    const poll = row.poll_id && !locked ? await c.env.MAIN_DB.prepare("SELECT choices, votes FROM polls WHERE id = ?").bind(row.poll_id).first<{ choices: string; votes: string }>() : null;
    return c.json<PostPage>({ ...toPost(row), body: locked && row.kind !== "pdf" ? null : row.body, locked, opens: row.opens, results: poll && resultsOf(poll) });
  })
  .get("/posts/:id/cover", async (c) => {
    const row = await findPost(c);
    return sendPicture(c, row.cover_key, row.published_at !== null);
  })
  /** The listener is checked every time, the same as for audio, so there is no link that works for anyone else. */
  .get("/posts/:id/file", async (c) => {
    const listener = readyListener(c);
    const row = await findPost(c);
    if (!row.file_key) fail(404, "That file isn't here.");
    if (row.is_free !== 1 && !isPaying(listener)) fail(402, "This is for members.");
    const response = await sendFile(c, row.file_key, "application/pdf", row.file_bytes!);
    response.headers.set("content-disposition", `${c.req.query("download") === undefined ? "inline" : "attachment"}; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(row.title).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}.pdf`);
    return response;
  })

  .get("/admin/posts", adminOnly, async (c) => {
    const { results } = await c.env.MAIN_DB.prepare("SELECT * FROM posts ORDER BY COALESCE(published_at, created_at) DESC LIMIT 500").all<PostRow>();
    return c.json(results.map(toAdmin));
  })
  .post("/admin/posts", adminOnly, async (c) => {
    const body = await readJson(c);
    const kind = KINDS.find((one) => one === body.kind) ?? fail(400, "Choose what to share.");
    const id = crypto.randomUUID();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO posts (id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, kind, text(body.title, "Title", 200), text(body.body, "Message", LONGEST, false), Date.now()),
      logged(c, `Created ${kind}`, id),
    ]);
    return c.json({ id }, 201);
  })
  .get("/admin/posts/:id", adminOnly, (c) => saved(c))
  .put("/admin/posts/:id", adminOnly, async (c) => {
    const row = await findPost(c);
    const body = await readJson(c);
    if (typeof body.isFree !== "boolean" || typeof body.published !== "boolean" || typeof body.notify !== "boolean") fail(400, "That request was not understood.");
    const [title, words] = [text(body.title, "Title", 200), text(body.body, "Message", LONGEST, body.published && row.kind !== "pdf")];
    if (body.published && row.kind === "pdf" && !row.file_key) fail(409, "Upload the PDF before publishing.");
    // Where "Take me there" goes. Only ever a page inside this app.
    const opens = body.opens === undefined ? row.opens : typeof body.opens === "string" && /^(\/[\w-]+)*$/.test(body.opens) ? body.opens : fail(400, "Choose a page of the app.");
    const now = Date.now();
    const isNew = body.published && row.published_at === null;
    const notify = isNew && body.notify;
    if (notify && !publicKey(c.env)) fail(409, "Notifications aren't set up yet. Untick the notification to publish without one.");
    const message = row.kind === "pdf" ? "A new PDF to read or download." : cut(words.replace(/\s+/g, " "), NOTICE_MESSAGE);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE posts SET title = ?, body = ?, is_free = ?, published_at = ?, opens = ? WHERE id = ?").bind(title, words, body.isFree ? 1 : 0, body.published ? row.published_at ?? now : null, opens, row.id),
      ...(notify ? [c.env.MAIN_DB.prepare("INSERT INTO announcements (id, kind, audience, post_id, title, message, send_at, created_at) VALUES (?, 'news', ?, ?, ?, ?, ?, ?)")
        // Members' words must not reach a free listener's lock screen.
        .bind(crypto.randomUUID(), body.isFree ? "everyone" : "members", row.id, cut(title, NOTICE_TITLE), message, now, now)] : []),
      logged(c, body.published ? (isNew ? "Published" : "Saved") : "Saved as a draft", row.id),
    ]);
    if (notify) c.executionCtx.waitUntil(sendAnnouncements(c.env, now));
    return saved(c);
  })
  .put("/admin/posts/:id/file", adminOnly, async (c) => {
    const row = await findPost(c);
    if (row.kind !== "pdf") fail(400, "Only a PDF has a file.");
    const bytes = Number(c.req.header("content-length") ?? 0);
    if (bytes > MAX_PDF_BYTES) fail(413, "Use a PDF smaller than 50 MB.");
    if (!bytes || !c.req.raw.body) fail(400, "Choose a PDF.");
    const key = `documents/${row.id}/${crypto.randomUUID()}`;
    // Passed straight through to storage, because a whole file might not fit in memory.
    const { readable, writable } = new FixedLengthStream(bytes);
    await Promise.all([c.req.raw.body.pipeTo(writable), c.env.MEDIA.put(key, readable, { httpMetadata: { contentType: "application/pdf" } })]);
    const head = await (await c.env.MEDIA.get(key, { range: { offset: 0, length: 5 } }))!.text();
    if (head !== "%PDF-") {
      await c.env.MEDIA.delete(key);
      fail(415, "That isn't a PDF.");
    }
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE posts SET file_key = ?, file_bytes = ? WHERE id = ?").bind(key, bytes, row.id),
      logged(c, row.file_key ? "Replaced PDF" : "Added PDF", row.id),
    ]);
    if (row.file_key) await c.env.MEDIA.delete(row.file_key);
    return saved(c);
  })
  .put("/admin/posts/:id/cover", adminOnly, async (c) => {
    const row = await findPost(c);
    const key = await savePicture(c, `documents/${row.id}/covers`);
    await c.env.MAIN_DB.prepare("UPDATE posts SET cover_key = ? WHERE id = ?").bind(key, row.id).run();
    if (row.cover_key) await c.env.MEDIA.delete(row.cover_key);
    return saved(c);
  })
  .delete("/admin/posts/:id", adminOnly, async (c) => {
    const row = await findPost(c);
    await c.env.MAIN_DB.batch([c.env.MAIN_DB.prepare("DELETE FROM posts WHERE id = ?").bind(row.id), logged(c, `Deleted ${row.kind}`, row.id)]);
    const keys = [row.file_key, row.cover_key].filter((key) => key !== null);
    if (keys.length) await c.env.MEDIA.delete(keys);
    return c.json({ ok: true });
  });
