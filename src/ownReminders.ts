import { brand } from "../brand/brand";
import { dayOf } from "../shared/prayer";
import type { OwnReminder } from "../shared/types";
import { HAS_ACCESS, ownerEmails, reaches, tiersFrom } from "./access";
import { nextAt } from "./daily";
import type { Bindings, Listener } from "./env";
import { type Phone, sendTo } from "./push";

const PHONES = 2;
const KEEP_TRYING_SECONDS = 2 * 3600;
/** Later than this and it is no longer the time they asked for, so that one is skipped. */
const TOO_LATE_MS = 2 * 3_600_000;

type Kind = OwnReminder["kind"];
const tierFor = (kind: Kind) => (kind === "dhikr" ? brand.adhkar.tier : brand.prayerPoints.tier);
const isOn = (kind: Kind) => (kind === "dhikr" ? brand.features.adhkar : brand.features.prayerPoints);

/** Whether someone may add these. A level of null opens them to everyone who has signed in. */
export function isOpenTo(listener: Listener, kind: Kind): boolean {
  const tier = tierFor(kind);
  return tier === null || reaches(listener, tier);
}

/** The next time a clock in this time zone shows this many minutes after midnight, on one of these days of the week. */
export function nextOn(now: number, minute: number, days: number[], timeZone: string): number {
  let at = nextAt(now, minute, timeZone);
  for (let tries = 0; tries < 7 && !days.includes(new Date(dayOf(at, timeZone)).getUTCDay()); tries++) at = nextAt(at, minute, timeZone);
  return at;
}

export async function listOwnReminders(env: Bindings, userId: string): Promise<OwnReminder[]> {
  const { results } = await env.MAIN_DB.prepare("SELECT kind, item_id AS itemId, name, minute, days FROM own_reminders WHERE user_id = ? ORDER BY minute")
    .bind(userId).all<Omit<OwnReminder, "days"> & { days: string }>();
  return results.map((row) => ({ ...row, days: JSON.parse(row.days) as number[] }));
}

/** People travel. Their reminders keep the same time on the clock wherever they open the app. */
export async function moveOwnReminders(env: Bindings, userId: string, timeZone: string, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare("SELECT kind, item_id, minute, days FROM own_reminders WHERE user_id = ? AND time_zone <> ?")
    .bind(userId, timeZone).all<{ kind: Kind; item_id: string; minute: number; days: string }>();
  if (results.length === 0) return;
  await env.MAIN_DB.batch(results.map(({ kind, item_id, minute, days }) =>
    env.MAIN_DB.prepare("UPDATE own_reminders SET time_zone = ?, next_at = ? WHERE user_id = ? AND kind = ? AND item_id = ?")
      .bind(timeZone, nextOn(now, minute, JSON.parse(days) as number[], timeZone), userId, kind, item_id)));
}

/** Sends the reminders that have come due, to people it is still open to. Returns how many phones it used of the number it may. */
export async function sendOwnReminders(env: Bindings, now: number, most: number): Promise<number> {
  const db = env.MAIN_DB;
  let used = 0;
  for (const kind of ["dhikr", "point"] as const) {
    const room = Math.floor((most - used) / PHONES);
    if (!isOn(kind) || room <= 0) continue;
    const tier = tierFor(kind);
    const tiers = tiersFrom(tier ?? brand.tiers[0]!.id);
    const { results: due } = await db.prepare(
      `SELECT r.* FROM own_reminders r JOIN "user" u ON u."id" = r.user_id
       WHERE r.kind = ? AND r.next_at <= ? AND EXISTS (SELECT 1 FROM ringing_phones p WHERE p.user_id = r.user_id)
         AND (? OR ${HAS_ACCESS} OR lower(u."email") IN (SELECT value FROM json_each(?)))
       ORDER BY r.next_at LIMIT ?`,
    ).bind(kind, now, tier === null ? 1 : 0, now, tiers, tiers, JSON.stringify(ownerEmails(env)), room)
      .all<{ user_id: string; item_id: string; name: string; minute: number; days: string; time_zone: string; next_at: number }>();
    for (const one of due) {
      // Moved on first, so two runs can't both send it.
      const { meta } = await db.prepare("UPDATE own_reminders SET next_at = ? WHERE user_id = ? AND kind = ? AND item_id = ? AND next_at = ?")
        .bind(nextOn(now, one.minute, JSON.parse(one.days) as number[], one.time_zone), one.user_id, kind, one.item_id, one.next_at).run();
      if (meta.changes === 0 || now - one.next_at > TOO_LATE_MS) continue;
      // A prayer point is between them and Allah, and a lock screen can be read by anyone nearby, so its words stay in the app.
      const notice = kind === "dhikr"
        ? { title: one.name, body: "You asked to be reminded.", path: `/daily/adhkar?at=${one.item_id}` }
        : { title: "Time for one of your prayer points", body: "Tap to see it.", path: `/daily/prayer-points?at=${one.item_id}` };
      const { results: phones } = await db.prepare("SELECT endpoint, p256dh, auth FROM ringing_phones WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(one.user_id, PHONES).all<Phone>();
      await Promise.all(phones.map((phone) => sendTo(env, phone, notice, now, KEEP_TRYING_SECONDS)));
      used += phones.length;
    }
  }
  return used;
}
