import { brand } from "../brand/brand";
import { nextReminder, type Schedule } from "../shared/deeds";
import { dayOf } from "../shared/prayer";
import type { Deed } from "../shared/types";
import { HAS_ACCESS, ownerEmails, tiersFrom } from "./access";
import type { Bindings } from "./env";
import { type Phone, sendTo } from "./push";

const PHONES = 2;
const KEEP_TRYING_SECONDS = 2 * 3600;
/** Later than this and it is no longer the time they asked for, so that one is skipped. */
const TOO_LATE_MS = 2 * 3_600_000;

type DeedRow = Omit<Deed, "schedule" | "done"> & { schedule: string; done: string };

/** Everything they planned, newest first, with the days each was done. */
export async function listDeeds(env: Bindings, userId: string): Promise<Deed[]> {
  const { results } = await env.MAIN_DB.prepare(
    `SELECT id, message, note, schedule, minute, (SELECT json_group_array(day) FROM deeds_done WHERE deed_id = deeds.id) AS done
     FROM deeds WHERE user_id = ? ORDER BY created_at DESC`,
  ).bind(userId).all<DeedRow>();
  return results.map((row) => ({ ...row, schedule: JSON.parse(row.schedule) as Schedule, done: (JSON.parse(row.done) as string[]).sort() }));
}

/** People travel. Their reminders keep the same time on the clock wherever they open the app. */
export async function moveDeeds(env: Bindings, userId: string, timeZone: string, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare("SELECT id, schedule, minute FROM deeds WHERE user_id = ? AND time_zone <> ? AND next_at IS NOT NULL")
    .bind(userId, timeZone).all<{ id: string; schedule: string; minute: number }>();
  if (results.length === 0) return;
  await env.MAIN_DB.batch(results.map(({ id, schedule, minute }) =>
    env.MAIN_DB.prepare("UPDATE deeds SET time_zone = ?, next_at = ? WHERE id = ?").bind(timeZone, nextReminder(now, JSON.parse(schedule) as Schedule, minute, timeZone), id)));
}

/** Sends the reminders that have come due, to members only. Returns how many phones it used of the number it may. */
export async function sendDeeds(env: Bindings, now: number, most: number): Promise<number> {
  if (!brand.features.deeds) return 0;
  const db = env.MAIN_DB;
  const tiers = tiersFrom(brand.deeds.tier);
  const { results: due } = await db.prepare(
    `SELECT d.id, d.user_id, d.message, d.schedule, d.minute, d.time_zone, d.next_at, (SELECT MAX(day) FROM deeds_done WHERE deed_id = d.id) AS last_done
     FROM deeds d JOIN "user" u ON u."id" = d.user_id
     WHERE d.next_at <= ? AND EXISTS (SELECT 1 FROM ringing_phones p WHERE p.user_id = d.user_id) AND (${HAS_ACCESS} OR lower(u."email") IN (SELECT value FROM json_each(?)))
     ORDER BY d.next_at LIMIT ?`,
  ).bind(now, now, tiers, tiers, JSON.stringify(ownerEmails(env)), Math.max(0, Math.floor(most / PHONES)))
    .all<{ id: string; user_id: string; message: string; schedule: string; minute: number; time_zone: string; next_at: number; last_done: string | null }>();
  let used = 0;
  for (const deed of due) {
    const schedule = JSON.parse(deed.schedule) as Schedule;
    // Moved on first, so two runs can't both send it.
    const { meta } = await db.prepare("UPDATE deeds SET next_at = ? WHERE id = ? AND next_at = ?").bind(nextReminder(now, schedule, deed.minute, deed.time_zone), deed.id, deed.next_at).run();
    const isDone = deed.last_done !== null && (schedule.every === "once" || deed.last_done >= dayOf(deed.next_at, deed.time_zone));
    if (meta.changes === 0 || isDone || now - deed.next_at > TOO_LATE_MS) continue;
    const { results: phones } = await db.prepare("SELECT endpoint, p256dh, auth FROM ringing_phones WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(deed.user_id, PHONES).all<Phone>();
    // Their note stays in the app, because a lock screen can be read by anyone nearby.
    await Promise.all(phones.map((phone) => sendTo(env, phone, { title: deed.message, body: "You asked to be reminded.", path: "/daily/deeds" }, now, KEEP_TRYING_SECONDS)));
    used += phones.length;
  }
  return used;
}
