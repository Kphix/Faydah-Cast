import { Hono } from "hono";
import type { Conversation, ConversationSummary, Message, MyMessages } from "../../shared/types";
import { ownerNews, startAlerts } from "../alerts";
import { adminOnly, readyListener, signedIn } from "../auth";
import { sendReplyNotice } from "../email";
import type { AppContext, AppEnv, Bindings } from "../env";
import { type Phone, push } from "../push";
import { DAY_MS, fail, readJson, text } from "../util";
import { readyVoice, toVoice } from "../voice";
import { logged } from "./admin";

const PER_DAY = 10;
const LONGEST = 1000;
const PHONES = 2;
const KEEP_TRYING_SECONDS = 24 * 3600;

async function readMessages(db: D1Database, userId: string): Promise<Message[]> {
  const { results } = await db.prepare("SELECT m.id, from_owner, may_share, message, voice_id, duration_ms, m.created_at FROM messages m LEFT JOIN voice_notes v ON v.id = m.voice_id WHERE user_id = ? ORDER BY m.id DESC LIMIT 200").bind(userId)
    .all<{ id: number; from_owner: number; may_share: number; message: string; voice_id: string | null; duration_ms: number | null; created_at: number }>();
  return results.reverse().map((row) => ({ id: row.id, fromOwner: row.from_owner === 1, mayShare: row.may_share === 1, message: row.message, voice: toVoice(row.voice_id, row.duration_ms), createdAt: row.created_at }));
}

interface Row { user_id: string; email: string; name: string | null; waiting_since: number | null; blocked_at: number | null; updated_at: number | null }
const PEOPLE = `SELECT u."id" AS user_id, c.waiting_since, c.blocked_at, c.updated_at, u."email" AS email, p.display_name AS name FROM "user" u JOIN profiles p ON p.user_id = u."id" LEFT JOIN conversations c ON c.user_id = u."id"`;
const toSummary = (row: Row) => ({ userId: row.user_id, email: row.email, name: row.name, waiting: row.waiting_since !== null, blocked: row.blocked_at !== null, updatedAt: row.updated_at ?? 0 });

/** The person, whether or not they have written yet, so the owner can write first. */
async function conversation(c: AppContext): Promise<Row> {
  return (await c.env.MAIN_DB.prepare(`${PEOPLE} WHERE u."id" = ?`).bind(c.req.param("userId")).first<Row>()) ?? fail(404, "That person isn't here any more.");
}

/** To their phone if it takes notifications, and by email if not. The reply itself stays in the app. */
async function tellListener(env: Bindings, { user_id, email }: Row, isVoice: boolean): Promise<void> {
  const { results: phones } = await env.MAIN_DB.prepare("SELECT endpoint, p256dh, auth FROM ringing_phones WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(user_id, PHONES).all<Phone>();
  const outcomes = await Promise.all(phones.map((phone) => push(env, phone, { title: isVoice ? "You have a voice message" : "You have a reply", body: isVoice ? "Tap to listen." : "Tap to read it.", path: "/messages" }, Date.now(), KEEP_TRYING_SECONDS).catch(() => "failed" as const)));
  if (!outcomes.includes("sent")) await sendReplyNotice(env, email, `${env.BASE_URL}/messages`);
}

export const messages = new Hono<AppEnv>()
  .get("/messages", async (c) => {
    const { id } = readyListener(c);
    const row = await c.env.MAIN_DB.prepare("SELECT blocked_at FROM conversations WHERE user_id = ?").bind(id).first<{ blocked_at: number | null }>();
    const { results: voices } = await c.env.MAIN_DB.prepare("SELECT v.id, v.duration_ms AS durationMs, p.sent_at AS sentAt FROM voice_people p JOIN voice_notes v ON v.id = p.voice_id WHERE p.user_id = ? ORDER BY p.sent_at DESC LIMIT 100").bind(id).all<MyMessages["voices"][number]>();
    return c.json<MyMessages>({ messages: await readMessages(c.env.MAIN_DB, id), voices, blocked: (row?.blocked_at ?? null) !== null });
  })
  .post("/messages", async (c) => {
    const { id } = readyListener(c);
    const body = await readJson(c);
    const message = text(body.message, "Your message", LONGEST);
    const now = Date.now();
    const row = await c.env.MAIN_DB.prepare(
      "SELECT (SELECT blocked_at FROM conversations WHERE user_id = ?1) AS blocked_at, (SELECT COUNT(*) FROM messages WHERE user_id = ?1 AND from_owner = 0 AND created_at > ?2) AS today",
    ).bind(id, now - DAY_MS).first<{ blocked_at: number | null; today: number }>();
    if (row!.blocked_at !== null) fail(403, "You can't send messages here any more.");
    if (row!.today >= PER_DAY) fail(429, "You've sent a lot of messages today. Please write again tomorrow.");
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(
        `INSERT INTO conversations (user_id, waiting_since, updated_at) VALUES (?1, ?2, ?2)
         ON CONFLICT (user_id) DO UPDATE SET waiting_since = COALESCE(waiting_since, ?2), updated_at = ?2`,
      ).bind(id, now),
      c.env.MAIN_DB.prepare("INSERT INTO messages (user_id, from_owner, message, may_share, created_at) VALUES (?, 0, ?, ?, ?)").bind(id, message, body.mayShare === true ? 1 : 0, now),
    ]);
    return c.json({ ok: true }, 201);
  })
  .post("/messages/read", async (c) => {
    const { id } = readyListener(c);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE conversations SET unread = 0 WHERE user_id = ?").bind(id),
      c.env.MAIN_DB.prepare("UPDATE voice_people SET seen_at = ? WHERE user_id = ? AND seen_at IS NULL").bind(Date.now(), id),
    ]);
    return c.json({ ok: true });
  })
  .get("/admin/news", adminOnly, async (c) => c.json(await ownerNews(c.env, signedIn(c).id)))
  .post("/admin/news/seen", adminOnly, async (c) => {
    await c.env.MAIN_DB.prepare("UPDATE owner_alerts SET signups_seen_at = ? WHERE user_id = ?").bind(Date.now(), signedIn(c).id).run();
    return c.json({ ok: true });
  })
  .put("/admin/alerts", adminOnly, async (c) => {
    const { signups, questions, sales } = await readJson(c);
    if (typeof signups !== "boolean" || typeof questions !== "boolean" || typeof sales !== "boolean") fail(400, "That request was not understood.");
    const now = Date.now();
    await startAlerts(c.env, signedIn(c).id, now);
    // Switching one on starts from now, without a burst about what came before.
    await c.env.MAIN_DB.prepare(
      `UPDATE owner_alerts SET signups_told_at = CASE WHEN signups = 0 THEN ?1 ELSE signups_told_at END, questions_told_at = CASE WHEN questions = 0 THEN ?1 ELSE questions_told_at END,
         sales_told_at = CASE WHEN sales = 0 THEN ?1 ELSE sales_told_at END, signups = ?2, questions = ?3, sales = ?5 WHERE user_id = ?4`,
    ).bind(now, signups ? 1 : 0, questions ? 1 : 0, signedIn(c).id, sales ? 1 : 0).run();
    return c.json({ ok: true });
  })
  .get("/admin/messages", adminOnly, async (c) => {
    const { results } = await c.env.MAIN_DB.prepare(
      `SELECT list.*, (SELECT message FROM messages WHERE user_id = list.user_id ORDER BY id DESC LIMIT 1) AS latest
       FROM (${PEOPLE} WHERE c.user_id IS NOT NULL) list ORDER BY (waiting_since IS NULL OR blocked_at IS NOT NULL), updated_at DESC LIMIT 200`,
    ).all<Row & { latest: string }>();
    return c.json(results.map((row): ConversationSummary => ({ ...toSummary(row), latest: row.latest })));
  })
  .get("/admin/messages/:userId", adminOnly, async (c) => {
    const row = await conversation(c);
    return c.json<Conversation>({ ...toSummary(row), messages: await readMessages(c.env.MAIN_DB, row.user_id) });
  })
  .post("/admin/messages/:userId", adminOnly, async (c) => {
    const body = await readJson(c);
    const voiceId = body.voiceId ? await readyVoice(c.env, body.voiceId) : null;
    const message = text(body.message, "Your reply", LONGEST, voiceId === null);
    const row = await conversation(c);
    const now = Date.now();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO conversations (user_id, unread, updated_at) VALUES (?1, 1, ?2) ON CONFLICT (user_id) DO UPDATE SET waiting_since = NULL, unread = 1, updated_at = ?2").bind(row.user_id, now),
      c.env.MAIN_DB.prepare("INSERT INTO messages (user_id, from_owner, message, voice_id, created_at) VALUES (?, 1, ?, ?, ?)").bind(row.user_id, message, voiceId, now),
    ]);
    c.executionCtx.waitUntil(tellListener(c.env, row, voiceId !== null));
    return c.json({ ok: true }, 201);
  })
  .post("/admin/messages/:userId/done", adminOnly, async (c) => {
    const { user_id } = await conversation(c);
    await c.env.MAIN_DB.prepare("UPDATE conversations SET waiting_since = NULL WHERE user_id = ?").bind(user_id).run();
    return c.json({ ok: true });
  })
  .put("/admin/messages/:userId/block", adminOnly, async (c) => {
    const { blocked } = await readJson(c);
    if (typeof blocked !== "boolean") fail(400, "That request was not understood.");
    const { user_id } = await conversation(c);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE conversations SET blocked_at = ? WHERE user_id = ?").bind(blocked ? Date.now() : null, user_id),
      logged(c, blocked ? "Blocked messages from" : "Allowed messages from", user_id),
    ]);
    return c.json({ ok: true });
  });
