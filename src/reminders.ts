import type { Reminder } from "../shared/types";
import { sendReminder } from "./email";
import type { Bindings } from "./env";
import { EPISODE_COLUMNS, EPISODE_TABLES, type EpisodeRow, IS_LIVE, toEpisode } from "./episodes";
import { wake } from "./push";

/** Kept small because each run may only make a limited number of outside calls. */
const PER_RUN = 15;
const PHONES_PER_LISTENER = 2;
/** A reminder that still can't be sent this long after its time is dropped. It stays visible in the app. */
const GIVE_UP_AFTER_MS = 2 * 3_600_000;

type ReminderRow = EpisodeRow & { remind_at: number };
const toReminder = (row: ReminderRow): Reminder => ({ ...toEpisode(row), remindAt: row.remind_at });
const REMINDERS = `SELECT ${EPISODE_COLUMNS}, r.remind_at FROM ${EPISODE_TABLES} JOIN reminders r ON r.episode_id = e.id WHERE ${IS_LIVE} AND r.user_id = ?`;

/** Every reminder a listener has not yet acted on, soonest first. */
export async function listReminders(env: Bindings, userId: string): Promise<Reminder[]> {
  const { results } = await env.MAIN_DB.prepare(`${REMINDERS} ORDER BY r.remind_at`).bind(Date.now(), userId).all<ReminderRow>();
  return results.map(toReminder);
}

/** The reminders a phone may just have been woken for. */
export async function justSent(env: Bindings, userId: string): Promise<Reminder[]> {
  const now = Date.now();
  const { results } = await env.MAIN_DB.prepare(`${REMINDERS} AND r.sent_at > ? ORDER BY r.sent_at DESC LIMIT 5`).bind(now, userId, now - 3_600_000).all<ReminderRow>();
  return results.map(toReminder);
}

async function deliver(env: Bindings, userId: string, email: string, episode: EpisodeRow, now: number): Promise<boolean> {
  const { results: phones } = await env.MAIN_DB.prepare("SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?")
    .bind(userId, PHONES_PER_LISTENER).all<{ endpoint: string }>();
  let reached = false;
  for (const { endpoint } of phones) {
    const outcome = await wake(env, endpoint, now);
    if (outcome === "sent") reached = true;
    if (outcome === "gone") await env.MAIN_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(endpoint).run();
  }
  return reached || sendReminder(env, email, episode.title, `${env.BASE_URL}/episode/${episode.id}`);
}

/** Sends every reminder that has come due, to the listener's phone if it agreed to notifications and by email if not. */
export async function sendDueReminders(env: Bindings, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare(
    `SELECT ${EPISODE_COLUMNS}, r.user_id, r.remind_at, u."email" AS email
     FROM ${EPISODE_TABLES} JOIN reminders r ON r.episode_id = e.id JOIN "user" u ON u."id" = r.user_id
     WHERE ${IS_LIVE} AND r.sent_at IS NULL AND r.remind_at <= ? AND r.remind_at > ? ORDER BY r.remind_at LIMIT ${PER_RUN}`,
  ).bind(now, now, now - GIVE_UP_AFTER_MS).all<EpisodeRow & { user_id: string; remind_at: number; email: string }>();

  for (const row of results) {
    const mark = (from: string, to: number | null) => env.MAIN_DB.prepare(`UPDATE reminders SET sent_at = ? WHERE user_id = ? AND episode_id = ? AND remind_at = ? AND ${from}`)
      .bind(to, row.user_id, row.id, row.remind_at).run();
    const claimed = await mark("sent_at IS NULL", now);
    if (claimed.meta.changes === 0) continue;
    const sent = await deliver(env, row.user_id, row.email, row, now).catch((error) => {
      console.error("Reminder failed:", error);
      return false;
    });
    if (!sent) await mark("sent_at IS NOT NULL", null);
  }
}
