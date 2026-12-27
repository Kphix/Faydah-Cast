import { listenTimes } from "../brand/listenTimes";
import { addDays, dayOf, momentOf } from "../shared/prayer";
import type { Reminder } from "../shared/types";
import { sendReminder } from "./email";
import type { Bindings } from "./env";
import { EPISODE_COLUMNS, EPISODE_TABLES, type EpisodeRow, IS_LIVE, toEpisode } from "./episodes";
import { type Phone, push, sendTo } from "./push";
import { DAY_MS } from "./util";

/** Kept small because each run may only make a limited number of outside calls. */
const PER_RUN = 10;
const PHONES_PER_LISTENER = 2;
const KEEP_TRYING_SECONDS = 3600;
/** A reminder that still can't be sent this long after its time is dropped. It stays visible in the app. */
const GIVE_UP_AFTER_MS = 2 * 3_600_000;

/** One that comes round again stops asking after this long, so an old one never sits on the home page. */
const DUE_LASTS_MS = DAY_MS;

type ReminderRow = EpisodeRow & { remind_at: number; days: string | null; moment: string | null; due_at: number | null };
const toReminder = (row: ReminderRow, now: number): Reminder => ({
  ...toEpisode(row), remindAt: row.remind_at, days: row.days === null ? null : [...row.days].map(Number), moment: row.moment,
  isDue: row.remind_at <= now || (row.due_at !== null && row.due_at > now - DUE_LASTS_MS),
});
const REMINDERS = `SELECT ${EPISODE_COLUMNS}, r.remind_at, r.days, r.moment, r.due_at FROM ${EPISODE_TABLES} JOIN reminders r ON r.episode_id = e.id WHERE ${IS_LIVE} AND r.user_id = ?`;

/** Every reminder a listener has not yet acted on, soonest first. */
export async function listReminders(env: Bindings, userId: string): Promise<Reminder[]> {
  const now = Date.now();
  const { results } = await env.MAIN_DB.prepare(`${REMINDERS} ORDER BY r.remind_at`).bind(now, userId).all<ReminderRow>();
  return results.map((row) => toReminder(row, now));
}

/** The next time a clock in this time zone shows `minute` on one of these weekdays, written like "12345". */
export function nextOn(now: number, days: string, minute: number, timeZone: string): number {
  const today = dayOf(now, timeZone);
  // A week and a day, in case today is the only weekday and its time has passed.
  for (let i = 0; i <= 7; i++) {
    const day = addDays(today, i);
    const at = momentOf(day, minute, timeZone);
    if (days.includes(String(new Date(day).getUTCDay())) && at > now) return at;
  }
  throw new Error(`No next time on days "${days}"`);
}

/** People travel. A reminder that comes round keeps the same time on the clock wherever they open the app. */
export async function moveReminders(env: Bindings, userId: string, timeZone: string, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare("SELECT episode_id, days, minute FROM reminders WHERE user_id = ? AND days IS NOT NULL AND time_zone <> ?")
    .bind(userId, timeZone).all<{ episode_id: string; days: string; minute: number }>();
  if (results.length === 0) return;
  await env.MAIN_DB.batch(results.map(({ episode_id, days, minute }) =>
    env.MAIN_DB.prepare("UPDATE reminders SET time_zone = ?, remind_at = ? WHERE user_id = ? AND episode_id = ?").bind(timeZone, nextOn(now, days, minute, timeZone), userId, episode_id)));
}

/** Pressing play is what a due reminder was for. One that comes round waits for its next time. */
export async function clearDue(env: Bindings, userId: string, episodeId: string, now: number): Promise<void> {
  await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("DELETE FROM reminders WHERE user_id = ? AND episode_id = ? AND days IS NULL AND remind_at <= ?").bind(userId, episodeId, now),
    env.MAIN_DB.prepare("UPDATE reminders SET due_at = NULL WHERE user_id = ? AND episode_id = ? AND due_at IS NOT NULL").bind(userId, episodeId),
  ]);
}

const phonesOf = async (env: Bindings, userId: string) =>
  (await env.MAIN_DB.prepare("SELECT endpoint, p256dh, auth FROM ringing_phones WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(userId, PHONES_PER_LISTENER).all<Phone>()).results;
const noticeFor = (row: DueRow) => ({
  title: row.title, body: `${listenTimes.moments.find(({ id }) => id === row.moment)?.notice ?? listenTimes.notice} From ${row.show_title}.`, path: `/episode/${row.id}`,
});

type DueRow = EpisodeRow & { user_id: string; remind_at: number; email: string; days: string | null; minute: number; time_zone: string; moment: string | null };

async function deliver(env: Bindings, row: DueRow, now: number): Promise<boolean> {
  let reached = false;
  for (const phone of await phonesOf(env, row.user_id)) {
    const outcome = await push(env, phone, noticeFor(row), now, KEEP_TRYING_SECONDS);
    if (outcome === "sent") reached = true;
    if (outcome === "gone") await env.MAIN_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(phone.endpoint).run();
  }
  return reached || sendReminder(env, row.email, row.title, `${env.BASE_URL}/episode/${row.id}`);
}

/** Moves one that comes round to its next time, then tells their phones. It never goes by email, which would be one every day. */
async function comeRound(env: Bindings, row: DueRow & { days: string }, now: number): Promise<void> {
  const isLate = row.remind_at <= now - GIVE_UP_AFTER_MS;
  // Moved on first, so two runs can't both send it.
  const { meta } = await env.MAIN_DB.prepare("UPDATE reminders SET remind_at = ?, due_at = ? WHERE user_id = ? AND episode_id = ? AND remind_at = ? AND days = ?")
    .bind(nextOn(now, row.days, row.minute, row.time_zone), isLate ? null : row.remind_at, row.user_id, row.id, row.remind_at, row.days).run();
  if (meta.changes === 0 || isLate) return;
  await Promise.all((await phonesOf(env, row.user_id)).map((phone) => sendTo(env, phone, noticeFor(row), now, KEEP_TRYING_SECONDS)));
}

/** Sends every reminder that has come due, to the listener's phone if it agreed to notifications. One that comes once goes by email if not. */
export async function sendDueReminders(env: Bindings, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare(
    `SELECT ${EPISODE_COLUMNS}, r.user_id, r.remind_at, r.days, r.minute, r.time_zone, r.moment, u."email" AS email
     FROM ${EPISODE_TABLES} JOIN reminders r ON r.episode_id = e.id JOIN "user" u ON u."id" = r.user_id
     WHERE ${IS_LIVE} AND r.sent_at IS NULL AND r.remind_at <= ? AND (r.days IS NOT NULL OR r.remind_at > ?) ORDER BY r.remind_at LIMIT ${PER_RUN}`,
  ).bind(now, now, now - GIVE_UP_AFTER_MS).all<DueRow>();

  for (const row of results) {
    if (row.days !== null) {
      await comeRound(env, { ...row, days: row.days }, now).catch((error) => console.error("Reminder failed:", error));
      continue;
    }
    const mark = (from: string, to: number | null) => env.MAIN_DB.prepare(`UPDATE reminders SET sent_at = ? WHERE user_id = ? AND episode_id = ? AND remind_at = ? AND ${from}`)
      .bind(to, row.user_id, row.id, row.remind_at).run();
    const claimed = await mark("sent_at IS NULL", now);
    if (claimed.meta.changes === 0) continue;
    const sent = await deliver(env, row, now).catch((error) => {
      console.error("Reminder failed:", error);
      return false;
    });
    if (!sent) await mark("sent_at IS NOT NULL", null);
  }
}
