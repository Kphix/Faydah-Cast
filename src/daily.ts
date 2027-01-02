import { daily } from "../brand/daily";
import type { DailyReminder } from "../shared/types";
import type { Bindings } from "./env";
import { type Phone, sendTo } from "./push";
import { DAY_MS, localMinutes } from "./util";

const PHONES = 2;
const KEEP_TRYING_SECONDS = 2 * 3600;
/** Later than this and it is no longer the time they asked for, so that day is skipped. */
const TOO_LATE_MS = 2 * 3_600_000;

/** The next time a clock in this time zone shows this many minutes after midnight. */
export function nextAt(now: number, minute: number, timeZone: string): number {
  const start = Math.floor(now / 60_000) * 60_000;
  const next = start + ((minute - localMinutes(start, timeZone) + 1440) % 1440 || 1440) * 60_000;
  // When the clocks change in between, that lands an hour out.
  const out = ((minute - localMinutes(next, timeZone) + 720 + 1440) % 1440) - 720;
  return next + out * 60_000;
}

export async function listDaily(env: Bindings, userId: string): Promise<DailyReminder[]> {
  const { results } = await env.MAIN_DB.prepare("SELECT kind, minute FROM daily_reminders WHERE user_id = ?").bind(userId).all<DailyReminder>();
  return results;
}

/** People travel. Their reminders keep the same time on the clock wherever they open the app. */
export async function moveDaily(env: Bindings, userId: string, timeZone: string, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare("SELECT kind, minute FROM daily_reminders WHERE user_id = ? AND time_zone <> ?").bind(userId, timeZone).all<DailyReminder>();
  if (results.length === 0) return;
  await env.MAIN_DB.batch(results.map(({ kind, minute }) =>
    env.MAIN_DB.prepare("UPDATE daily_reminders SET time_zone = ?, next_at = ? WHERE user_id = ? AND kind = ?").bind(timeZone, nextAt(now, minute, timeZone), userId, kind)));
}

/** Sends the daily reminders that have come due. Returns how many phones it used of the number it may. */
export async function sendDaily(env: Bindings, now: number, most: number): Promise<number> {
  const db = env.MAIN_DB;
  const { results: due } = await db.prepare(
    `SELECT r.* FROM daily_reminders r WHERE r.next_at <= ? AND EXISTS (SELECT 1 FROM ringing_phones p WHERE p.user_id = r.user_id) ORDER BY r.next_at LIMIT ?`,
  ).bind(now, Math.floor(most / PHONES)).all<{ user_id: string; kind: string; minute: number; time_zone: string; next_at: number }>();
  let used = 0;
  for (const { user_id, kind, minute, time_zone, next_at } of due) {
    // Moved on first, so two runs can't both send it.
    const { meta } = await db.prepare("UPDATE daily_reminders SET next_at = ? WHERE user_id = ? AND kind = ? AND next_at = ?").bind(nextAt(now, minute, time_zone), user_id, kind, next_at).run();
    const about = daily.reminders.find(({ id }) => id === kind);
    if (meta.changes === 0 || !about || now - next_at > TOO_LATE_MS) continue;
    const { results: phones } = await db.prepare("SELECT endpoint, p256dh, auth, language FROM ringing_phones WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(user_id, PHONES).all<Phone & { language: string }>();
    await Promise.all(phones.map((phone) => {
      const lines = (phone.language === "ar" && about.arabic) || about.lines;
      const [title, body] = lines[Math.floor(next_at / DAY_MS) % lines.length]!;
      return sendTo(env, phone, { title, body, path: about.opens }, now, KEEP_TRYING_SECONDS);
    }));
    used += phones.length;
  }
  return used;
}
