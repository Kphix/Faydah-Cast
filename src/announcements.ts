import { brand } from "../brand/brand";
import type { Announcement, AnnouncementDraft, Reach } from "../shared/types";
import type { Bindings } from "./env";
import { IS_LIVE } from "./episodes";
import { HAS_ACCESS, tiersFrom } from "./access";
import { HOUR_FOR } from "./goodTime";
import { nextReminder } from "../shared/deeds";
import { matching } from "./people";
import { type Notice, type Phone, push } from "./push";
import { localMinutes } from "./util";

/** Cloudflare lets six outside calls run side by side. */
const AT_ONCE = 6;
const TRIES = 3;
const TRY_AGAIN_MS = 5 * 60_000;
/** Something still not sent this long after it was due is dropped, because it is no longer news. */
const TOO_LATE_MS = 12 * 3_600_000;
const KEEP_TRYING_SECONDS = 12 * 3600;
/** A class that has started is only worth hearing about for a little while. */
const LIVE_KEEP_TRYING_SECONDS = 20 * 60;

/** "voice" is for the people a voice message was sent to. The app adds those itself. */
type Who = Pick<AnnouncementDraft, "kind" | "targetId"> & { audience: AnnouncementDraft["audience"] | "voice" };
interface Row { id: string; kind: Who["kind"]; audience: Who["audience"]; target_id: string | null; target: string | null; episode_id: string | null; title: string; message: string; send_at: number; status: Announcement["status"]; people: number; opened: number; waiting: number }

/** The next moment a phone in this time zone may be disturbed. */
export function wakingTime(now: number, timeZone: string): number {
  const { from, until } = brand.quietHours;
  const minutes = localMinutes(now, timeZone);
  const [start, end] = [from * 60, until * 60];
  const quiet = start > end ? minutes >= start || minutes < end : minutes >= start && minutes < end;
  return quiet ? now + ((end - minutes + 1440) % 1440) * 60_000 : now;
}

/** Whether the person p agreed to a purpose. Everyone's newest answer counts, so changing their mind works straight away. */
export const AGREED = `EXISTS (SELECT 1 FROM marketing_consents m WHERE m.user_id = p.user_id AND m.purpose = ? AND m.given = 1
  AND NOT EXISTS (SELECT 1 FROM marketing_consents later WHERE later.user_id = m.user_id AND later.purpose = m.purpose AND later.id > m.id))`;

/** The phones of everyone who can join a live class and agreed to hear from us. */
function phonesForLive(now: number): { from: string; values: (string | number)[] } {
  const tiers = tiersFrom(brand.live.tier);
  return { from: `FROM ringing_phones p JOIN "user" u ON u."id" = p.user_id WHERE ${AGREED} AND ${HAS_ACCESS}`, values: ["news", now, tiers, tiers] };
}

/** The phones a notification may go to. Nobody is ever included who hasn't agreed to this kind. */
async function phonesFor(env: Bindings, { kind, audience, targetId }: Who, now: number): Promise<{ from: string; values: (string | number)[] }> {
  const target = targetId ?? "";
  if (audience === "voice") return { from: `FROM ringing_phones p JOIN voice_people v ON v.user_id = p.user_id WHERE ${AGREED} AND v.voice_id = ? AND v.seen_at IS NULL`, values: [kind, target] };
  const { where, values } = await matching(env, {
    find: "", activity: "", paying: "", level: audience === "members" || audience === "free" ? audience : "",
    topicId: audience === "topic" ? target : "", tagId: audience === "tag" ? target : "", segmentId: audience === "segment" ? target : "",
  }, now);
  // Choosing offers by what someone likes or does is targeting, which they agree to separately.
  const targeted = kind === "offers" && ["topic", "tag", "segment"].includes(audience);
  return {
    from: `FROM ringing_phones p JOIN "user" u ON u."id" = p.user_id WHERE ${AGREED} AND ${where}${targeted ? ` AND ${AGREED}` : ""}`,
    values: [kind, ...values, ...(targeted ? ["targeting"] : [])],
  };
}

export async function reach(env: Bindings, who: Who): Promise<Reach> {
  const { from, values } = await phonesFor(env, who, Date.now());
  const row = await env.MAIN_DB.prepare(`SELECT COUNT(DISTINCT p.user_id) AS people ${from}`).bind(...values).first<Reach>();
  return { people: row!.people };
}

/** How many people would hear that a class has started. */
export async function reachLive(env: Bindings, now: number): Promise<number> {
  const { from, values } = phonesForLive(now);
  return (await env.MAIN_DB.prepare(`SELECT COUNT(DISTINCT p.user_id) AS people ${from}`).bind(...values).first<Reach>())!.people;
}

export async function listAnnouncements(env: Bindings): Promise<Announcement[]> {
  const { results } = await env.MAIN_DB.prepare(
    `SELECT a.*, COALESCE((SELECT name FROM topics WHERE id = target_id), (SELECT name FROM tags WHERE id = target_id), (SELECT name FROM segments WHERE id = target_id)) AS target,
       COUNT(DISTINCT CASE WHEN d.sent_at IS NOT NULL THEN d.user_id END) AS people,
       COUNT(DISTINCT CASE WHEN d.opened_at IS NOT NULL THEN d.user_id END) AS opened,
       COUNT(DISTINCT CASE WHEN d.claimed_at IS NULL AND d.due_at > ? THEN d.user_id END) AS waiting
     FROM announcements a LEFT JOIN announcement_deliveries d ON d.announcement_id = a.id
     WHERE a.audience <> 'voice' GROUP BY a.id ORDER BY a.send_at DESC LIMIT 100`,
  ).bind(Date.now() - TOO_LATE_MS).all<Row>();
  return results.map((row) => ({
    id: row.id, kind: row.kind, audience: row.audience as AnnouncementDraft["audience"], targetId: row.target_id, target: row.target, episodeId: row.episode_id,
    title: row.title, message: row.message, sendAt: row.send_at, status: row.status, people: row.people, opened: row.opened, waiting: row.waiting,
  }));
}

/** Works out who gets each notification that has come due, and when, letting people sleep. */
async function start(env: Bindings, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare("SELECT id, kind, audience, target_id, at_good_time, live_id FROM announcements WHERE status = 'scheduled' AND send_at <= ?")
    .bind(now).all<Pick<Row, "id" | "kind" | "audience" | "target_id"> & { at_good_time: number; live_id: string | null }>();
  for (const { id, kind, audience, target_id, at_good_time, live_id } of results) {
    const { from, values } = live_id ? phonesForLive(now) : await phonesFor(env, { kind, audience, targetId: target_id }, now);
    // Phones that hear at the same moment share a key: their time zone and, when it waits for a good time, the hour.
    const key = at_good_time ? `(p.time_zone || ' ' || (SELECT ${HOUR_FOR} FROM profiles f WHERE f.user_id = p.user_id))` : "p.time_zone";
    const { results: keys } = await env.MAIN_DB.prepare(`SELECT DISTINCT ${key} AS key ${from}`).bind(...values).all<{ key: string }>();
    // A class can't wait for the morning, so anyone asleep isn't told about it at all.
    const awake = live_id ? keys.filter(({ key }) => wakingTime(now, key) === now) : keys;
    const due = Object.fromEntries(awake.map(({ key }) => {
      const [zone, hour] = key.split(" ") as [string, string | undefined];
      return [key, hour === undefined ? wakingTime(now, zone) : nextReminder(now, { every: "week", days: [0, 1, 2, 3, 4, 5, 6] }, Number(hour) * 60, zone)!];
    }));
    await env.MAIN_DB.batch([
      env.MAIN_DB.prepare(
        `INSERT OR IGNORE INTO announcement_deliveries (id, announcement_id, user_id, endpoint, due_at)
         SELECT lower(hex(randomblob(16))), ?, p.user_id, p.endpoint, (SELECT value FROM json_each(?) WHERE key = ${key})
         ${from} AND EXISTS (SELECT 1 FROM json_each(?) WHERE key = ${key}) AND EXISTS (SELECT 1 FROM announcements WHERE id = ? AND status = 'scheduled')`,
      ).bind(id, JSON.stringify(due), ...values, JSON.stringify(due), id),
      env.MAIN_DB.prepare("UPDATE announcements SET status = 'sending' WHERE id = ? AND status = 'scheduled'").bind(id),
    ]);
  }
}

interface Delivery extends Phone { id: string; attempts: number; title: string; message: string; audience: Who["audience"]; episode_id: string | null; post_id: string | null; live_id: string | null }

async function deliverDue(env: Bindings, now: number, most: number): Promise<void> {
  const db = env.MAIN_DB;
  const { results: claimed } = await db.prepare(
    `UPDATE announcement_deliveries SET claimed_at = ?1, attempts = attempts + 1 WHERE id IN (
       SELECT id FROM announcement_deliveries WHERE claimed_at IS NULL AND due_at <= ?1 AND due_at > ?2 ORDER BY due_at LIMIT ?3) RETURNING id`,
  ).bind(now, now - TOO_LATE_MS, most).all<{ id: string }>();
  if (claimed.length === 0) return;
  // A phone that has since signed out, or been passed to someone else, is left out here.
  const { results: waiting } = await db.prepare(
    `SELECT d.id, d.attempts, p.endpoint, p.p256dh, p.auth, a.title, a.message, a.audience, a.live_id,
       (SELECT e.id FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = a.episode_id AND ${IS_LIVE}) AS episode_id,
       (SELECT id FROM posts WHERE id = a.post_id AND published_at IS NOT NULL) AS post_id
     FROM announcement_deliveries d JOIN announcements a ON a.id = d.announcement_id
     JOIN ringing_phones p ON p.endpoint = d.endpoint AND p.user_id = d.user_id
     WHERE a.status = 'sending' AND d.id IN (SELECT value FROM json_each(?))`,
  ).bind(now, JSON.stringify(claimed.map(({ id }) => id))).all<Delivery>();

  const outcomes: Record<"sent" | "gone" | "failed", Delivery[]> = { sent: [], gone: [], failed: [] };
  const passes = new Map<string, Promise<string>>();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const outcome = await push(env, next, toNotice(next.title, next.message, pathOf(next), next.id), now, next.live_id ? LIVE_KEEP_TRYING_SECONDS : KEEP_TRYING_SECONDS, passes).catch((error) => {
        console.error("Notification failed:", error);
        return "failed" as const;
      });
      outcomes[outcome].push(next);
    }
  }));
  const ids = (list: Delivery[]) => JSON.stringify(list.map(({ id }) => id));
  await db.batch([
    db.prepare("UPDATE announcement_deliveries SET sent_at = ? WHERE id IN (SELECT value FROM json_each(?))").bind(now, ids(outcomes.sent)),
    db.prepare("UPDATE announcement_deliveries SET claimed_at = NULL, due_at = ? WHERE id IN (SELECT value FROM json_each(?))")
      .bind(now + TRY_AGAIN_MS, ids(outcomes.failed.filter(({ attempts }) => attempts < TRIES))),
    db.prepare("DELETE FROM push_subscriptions WHERE endpoint IN (SELECT value FROM json_each(?))").bind(JSON.stringify(outcomes.gone.map(({ endpoint }) => endpoint))),
  ]);
}

function pathOf({ audience, episode_id, post_id, live_id }: Delivery): string | null {
  if (live_id) return "/live";
  if (audience === "voice") return "/messages";
  return episode_id ? `/episode/${episode_id}` : post_id && `/post/${post_id}`;
}

/** Runs every minute, and as soon as the owner taps Send. */
export async function sendAnnouncements(env: Bindings, now: number, most = Number(env.NOTIFICATIONS_PER_RUN)): Promise<void> {
  await start(env, now);
  if (most > 0) await deliverDue(env, now, most);
}

export function toNotice(title: string, body: string, path: string | null, deliveryId?: string): Notice {
  return { title, body, path: `${path ?? "/"}${deliveryId ? `?n=${deliveryId}` : ""}` };
}

/** Tells everyone who can join that a class has started. */
export const announceLive = (db: D1Database, classId: string, title: string, now: number) =>
  db.prepare("INSERT INTO announcements (id, kind, audience, title, message, send_at, created_at, live_id) VALUES (?, 'news', 'members', 'Live now', ?, ?, ?, ?)").bind(crypto.randomUUID(), `${title}. Tap to listen.`, now, now, classId);

/** Once a class is over, nobody else is told about it. */
export const stopAnnouncingLive = (db: D1Database, classId: string) => [
  db.prepare("UPDATE announcements SET status = 'cancelled' WHERE live_id = ? AND status = 'scheduled'").bind(classId),
  db.prepare("DELETE FROM announcement_deliveries WHERE claimed_at IS NULL AND announcement_id IN (SELECT id FROM announcements WHERE live_id = ?)").bind(classId),
];

/** Turning a kind off also stops anything of that kind already on its way to them. */
export const stopWaiting = (db: D1Database, userId: string, kind: string) =>
  db.prepare("DELETE FROM announcement_deliveries WHERE user_id = ? AND claimed_at IS NULL AND announcement_id IN (SELECT id FROM announcements WHERE kind = ?)").bind(userId, kind);
