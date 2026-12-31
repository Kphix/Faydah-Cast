import type { Voice } from "../shared/types";
import type { Bindings } from "./env";
import { DAY_MS, fail, uuid } from "./util";

/** Matches the recorder in web/src/admin/recorder.tsx: five minutes at 64 kbit/s is 2.4 MB. */
export const LONGEST_MS = 5 * 60_000 + 2_000;
export const MOST_BYTES = 3_000_000;
export const voiceKey = (id: string) => `voice/${id}.mp3`;

/** An MP3 begins with a tag or with the first bits of a frame. */
export const isMp3 = (start: Uint8Array) => (start[0] === 0xff && (start[1]! & 0xe0) === 0xe0) || (start[0] === 0x49 && start[1] === 0x44 && start[2] === 0x33);

export async function readyVoice(env: Bindings, value: unknown): Promise<string> {
  const id = uuid(value, "Recording");
  return (await env.MAIN_DB.prepare("SELECT 1 FROM voice_notes WHERE id = ?").bind(id).first()) ? id : fail(404, "That recording isn't here any more. Record it again.");
}

export const toVoice = (id: string | null, durationMs: number | null): Voice | null => (id === null ? null : { id, durationMs: durationMs! });

/** For a new listener, if a welcome is recorded and switched on. */
export const welcomeThem = (db: D1Database, userId: string, now: number) =>
  db.prepare("INSERT OR IGNORE INTO voice_people (voice_id, user_id, sent_at) SELECT voice_id, ?, ? FROM welcome WHERE is_on = 1").bind(userId, now);

/** Recordings only this person has, which go when their account does. */
export async function voicesOf(env: Bindings, userId: string): Promise<string[]> {
  const { results } = await env.MAIN_DB.prepare("SELECT voice_id AS id FROM messages WHERE user_id = ?1 AND voice_id IS NOT NULL UNION SELECT voice_id FROM voice_people WHERE user_id = ?1").bind(userId).all<{ id: string }>();
  return results.map(({ id }) => id);
}

/** Deletes recordings that nothing uses. Without a list, it takes any more than a day old, so one just recorded is safe. */
export async function clearVoices(env: Bindings, now: number, ids?: string[]): Promise<void> {
  const { results } = await env.MAIN_DB.prepare(
    `SELECT id FROM voice_notes v WHERE ${ids ? "id IN (SELECT value FROM json_each(?))" : "created_at < ?"}
       AND NOT EXISTS (SELECT 1 FROM messages WHERE voice_id = v.id) AND NOT EXISTS (SELECT 1 FROM voice_people WHERE voice_id = v.id) AND NOT EXISTS (SELECT 1 FROM welcome WHERE voice_id = v.id)
       AND NOT EXISTS (SELECT 1 FROM weekly_settings WHERE voice_id = v.id) LIMIT 500`,
  ).bind(ids ? JSON.stringify(ids) : now - DAY_MS).all<{ id: string }>();
  if (results.length === 0) return;
  // The files go first. If that fails, the rows are still here to try again from.
  await env.MEDIA.delete(results.map(({ id }) => voiceKey(id)));
  await env.MAIN_DB.prepare("DELETE FROM voice_notes WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(results.map(({ id }) => id))).run();
}
