import { brand } from "../brand/brand";
import type { Post, Update } from "../shared/types";
import { AGREED, wakingTime } from "./announcements";
import type { Bindings, Listener } from "./env";
import { IS_LIVE, isFreeNow } from "./episodes";
import { type Phone, sendTo } from "./push";
import { DAY_MS } from "./util";

const SHOWN = 50;
const KEEP_TRYING_SECONDS = 12 * 3600;

export interface PostRow {
  id: string; kind: Post["kind"]; title: string; body: string; is_free: number;
  file_key: string | null; file_bytes: number | null; poll_id: string | null; opens: string; cover_key: string | null; published_at: number | null; created_at: number;
}
export const postCover = (id: string, key: string | null) => (key ? `/api/posts/${id}/cover?v=${key.slice(-8)}` : null);
export const toPost = (row: PostRow): Post => ({
  id: row.id, kind: row.kind, title: row.title, isFree: row.is_free === 1, coverUrl: postCover(row.id, row.cover_key), publishedAt: row.published_at,
});

/** Everything new to a listener: live episodes and what the owner has shared. Takes the current time twice. */
const NEWS = `SELECT 'episode' AS kind, e.id, e.title, s.title AS detail, e.is_free, e.paid_from, e.publish_at AS at FROM episodes e JOIN shows s ON s.id = e.show_id WHERE ${IS_LIVE}
  UNION ALL SELECT kind, id, title, CASE WHEN poll_id IS NOT NULL OR opens <> '' THEN 'said' ELSE '' END, is_free, NULL, published_at FROM posts WHERE published_at <= ?`;

export async function listUpdates(env: Bindings, listener: Listener): Promise<Update[]> {
  const now = Date.now();
  const { results } = await env.MAIN_DB.prepare(
    `SELECT n.*, n.at > (SELECT COALESCE(updates_seen_at, created_at) FROM profiles WHERE user_id = ?) AS unread FROM (${NEWS}) n ORDER BY n.at DESC LIMIT ${SHOWN}`,
  ).bind(listener.id, now, now).all<{ kind: Update["kind"]; id: string; title: string; detail: string; is_free: number; paid_from: number | null; at: number; unread: number }>();
  return results.map((row) => ({ kind: row.kind, id: row.id, title: row.title, detail: row.detail, isFree: isFreeNow(row), at: row.at, unread: row.unread === 1 }));
}

/** How many of those they haven't looked at. Someone new starts from none. */
export async function countUnread(env: Bindings, userId: string): Promise<number> {
  const now = Date.now();
  const row = await env.MAIN_DB.prepare(`SELECT COUNT(*) AS n FROM (${NEWS}) WHERE at > (SELECT COALESCE(updates_seen_at, created_at) FROM profiles WHERE user_id = ?)`)
    .bind(now, now, userId).first<{ n: number }>();
  return row!.n;
}

/** Notes that they are here, at most once an hour, so a reminder is only ever sent to someone who has been away. */
export const wasHere = (env: Bindings, userId: string, now: number) =>
  env.MAIN_DB.prepare("UPDATE profiles SET last_seen_at = ?1, away_told_at = NULL WHERE user_id = ?2 AND (last_seen_at IS NULL OR last_seen_at < ?1 - 3600000 OR away_told_at IS NOT NULL)")
    .bind(now, userId).run();

/**
 * Tells people who haven't opened the app for a few days what they've missed. They hear once, not every day after,
 * and only when something really is new. Returns how many phones it used of the number it may.
 */
export async function remindAway(env: Bindings, now: number, most: number): Promise<number> {
  const { days, title, one, more } = brand.away;
  if (days === 0 || most < 1) return 0;
  const db = env.MAIN_DB;
  const newest = await db.prepare(`SELECT MAX(at) AS at FROM (${NEWS})`).bind(now, now).first<{ at: number | null }>();
  if (newest!.at === null) return 0;
  const { results: zones } = await db.prepare("SELECT DISTINCT time_zone FROM push_subscriptions").all<{ time_zone: string }>();
  const awake = zones.map(({ time_zone }) => time_zone).filter((zone) => wakingTime(now, zone) === now);
  // The newest phone of each person, because this is one message and not one for every device.
  const { results: people } = await db.prepare(
    `SELECT p.user_id, p.endpoint, p.p256dh, p.auth, f.last_seen_at, MAX(p.created_at) FROM ringing_phones p JOIN profiles f ON f.user_id = p.user_id
     WHERE f.away_told_at IS NULL AND f.last_seen_at <= ? AND f.last_seen_at < ? AND ${AGREED} AND p.time_zone IN (SELECT value FROM json_each(?))
     GROUP BY p.user_id ORDER BY f.last_seen_at LIMIT ?`,
  ).bind(now - days * DAY_MS, newest!.at, "news", JSON.stringify(awake), most).all<Phone & { user_id: string; last_seen_at: number }>();
  for (const person of people) {
    // Marked first, so two runs can't both tell them.
    const { meta } = await db.prepare("UPDATE profiles SET away_told_at = ? WHERE user_id = ? AND away_told_at IS NULL").bind(now, person.user_id).run();
    if (meta.changes === 0) continue;
    const { results: missed } = await db.prepare(`SELECT title, COUNT(*) OVER () AS n FROM (${NEWS}) WHERE at > ? ORDER BY at DESC LIMIT 1`).bind(now, now, person.last_seen_at).all<{ title: string; n: number }>();
    if (missed[0]) await sendTo(env, person, { title, body: missed[0].n === 1 ? one(missed[0].title) : more(missed[0].title, missed[0].n - 1), path: "/updates" }, now, KEEP_TRYING_SECONDS);
  }
  return people.length;
}
