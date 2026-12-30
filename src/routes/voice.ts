import { Hono } from "hono";
import type { VoicePage } from "../../shared/types";
import { sendAnnouncements } from "../announcements";
import { adminOnly, readyListener } from "../auth";
import type { AppEnv } from "../env";
import { accountIds } from "../people";
import { publicKey } from "../push";
import { fail, readJson, uuid, whole } from "../util";
import { clearVoices, isMp3, LONGEST_MS, MOST_BYTES, readyVoice, toVoice, voiceKey } from "../voice";
import { logged } from "./admin";
import { sendFile } from "./audio";

export const voice = new Hono<AppEnv>()
  /** Only the people it was sent to can play it, and the owner. */
  .get("/voice/:id", async (c) => {
    const listener = readyListener(c);
    const id = c.req.param("id");
    const row = await c.env.MAIN_DB.prepare(
      `SELECT bytes, EXISTS (SELECT 1 FROM messages WHERE voice_id = v.id AND user_id = ?2) OR EXISTS (SELECT 1 FROM voice_people WHERE voice_id = v.id AND user_id = ?2) OR EXISTS (SELECT 1 FROM weekly_settings WHERE voice_id = v.id) AS theirs
       FROM voice_notes v WHERE id = ?1`,
    ).bind(id, listener.id).first<{ bytes: number; theirs: number }>();
    if (!row || (row.theirs !== 1 && !listener.isAdmin)) fail(404, "That message isn't here.");
    return sendFile(c, voiceKey(id), "audio/mpeg", row.bytes);
  })
  .post("/voice/:id/heard", async (c) => {
    await c.env.MAIN_DB.prepare("UPDATE voice_people SET heard_at = ? WHERE voice_id = ? AND user_id = ? AND heard_at IS NULL").bind(Date.now(), c.req.param("id"), readyListener(c).id).run();
    return c.json({ ok: true });
  })
  .get("/admin/voice", adminOnly, async (c) => {
    const [welcome, { results: sent }] = await Promise.all([
      c.env.MAIN_DB.prepare("SELECT v.id, v.duration_ms, w.is_on FROM welcome w JOIN voice_notes v ON v.id = w.voice_id").first<{ id: string; duration_ms: number; is_on: number }>(),
      c.env.MAIN_DB.prepare(
        `SELECT v.id, v.duration_ms AS durationMs, v.sent_at AS sentAt, COUNT(p.user_id) AS people, COUNT(p.heard_at) AS heard
         FROM voice_notes v JOIN voice_people p ON p.voice_id = v.id WHERE v.sent_at IS NOT NULL GROUP BY v.id ORDER BY v.sent_at DESC LIMIT 100`,
      ).all<VoicePage["sent"][number]>(),
    ]);
    return c.json<VoicePage>({ welcome: welcome && { voice: toVoice(welcome.id, welcome.duration_ms)!, on: welcome.is_on === 1 }, sent });
  })
  /** The recording arrives first, and then a second request says who it is for. */
  .post("/admin/voice", adminOnly, async (c) => {
    const durationMs = whole(Number(c.req.query("ms")), "Length", 1_000, LONGEST_MS);
    if (Number(c.req.header("content-length") ?? 0) > MOST_BYTES) fail(413, "That recording is too long.");
    const file = await c.req.arrayBuffer();
    if (file.byteLength > MOST_BYTES) fail(413, "That recording is too long.");
    if (!isMp3(new Uint8Array(file, 0, Math.min(3, file.byteLength)))) fail(400, "That recording couldn't be read. Record it again.");
    const id = crypto.randomUUID();
    // The row first, so a file is never left behind with nothing pointing to it.
    await c.env.MAIN_DB.prepare("INSERT INTO voice_notes (id, bytes, duration_ms, created_at) VALUES (?, ?, ?, ?)").bind(id, file.byteLength, durationMs, Date.now()).run();
    await c.env.MEDIA.put(voiceKey(id), file, { httpMetadata: { contentType: "audio/mpeg" } });
    return c.json({ id }, 201);
  })
  .put("/admin/voice/welcome", adminOnly, async (c) => {
    const body = await readJson(c);
    if (typeof body.on !== "boolean") fail(400, "That request was not understood.");
    const id = await readyVoice(c.env, body.voiceId);
    const old = await c.env.MAIN_DB.prepare("SELECT voice_id FROM welcome").first<{ voice_id: string }>();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO welcome (id, voice_id, is_on) VALUES (1, ?1, ?2) ON CONFLICT (id) DO UPDATE SET voice_id = ?1, is_on = ?2").bind(id, body.on ? 1 : 0),
      logged(c, body.on ? "Set welcome message" : "Switched off welcome message", id),
    ]);
    // People who already have the old one keep it.
    if (old && old.voice_id !== id) await clearVoices(c.env, Date.now(), [old.voice_id]);
    return c.json({ ok: true });
  })
  .post("/admin/voice/:id/send", adminOnly, async (c) => {
    const id = await readyVoice(c.env, c.req.param("id"));
    const people = accountIds((await readJson(c)).userIds);
    if (people.length === 0) fail(400, "Choose at least one person.");
    const now = Date.now();
    const announcement = crypto.randomUUID();
    const [sent] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT OR IGNORE INTO voice_people (voice_id, user_id, sent_at) SELECT ?, user_id, ? FROM profiles WHERE user_id IN (SELECT value FROM json_each(?))").bind(id, now, JSON.stringify(people)),
      c.env.MAIN_DB.prepare("UPDATE voice_notes SET sent_at = ? WHERE id = ?").bind(now, id),
      ...(publicKey(c.env) ? [c.env.MAIN_DB.prepare("INSERT INTO announcements (id, kind, audience, target_id, title, message, send_at, created_at) VALUES (?1, 'news', 'voice', ?2, 'You have a voice message', 'Tap to listen.', ?3, ?3)").bind(announcement, id, now)] : []),
      logged(c, "Sent voice message", id),
    ]);
    c.executionCtx.waitUntil(sendAnnouncements(c.env, now));
    return c.json({ people: sent!.meta.changes });
  })
  /** Takes it back from everyone it was sent to, including those who haven't listened. */
  .delete("/admin/voice/:id", adminOnly, async (c) => {
    const id = uuid(c.req.param("id"), "Recording");
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("DELETE FROM announcements WHERE audience = 'voice' AND target_id = ?").bind(id),
      c.env.MAIN_DB.prepare("DELETE FROM voice_people WHERE voice_id = ? AND EXISTS (SELECT 1 FROM voice_notes WHERE id = voice_id AND sent_at IS NOT NULL)").bind(id),
      logged(c, "Deleted voice message", id),
    ]);
    await clearVoices(c.env, Date.now(), [id]);
    return c.json({ ok: true });
  });
