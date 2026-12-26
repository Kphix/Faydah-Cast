import { leaving } from "../brand/leaving";
import type { ComeBack, Leaving } from "../shared/types";
import { AGREED, wakingTime } from "./announcements";
import type { Bindings, Listener } from "./env";
import { EPISODE_TABLES, FOR_MEMBERS, IS_LIVE } from "./episodes";
import { RUNNING, syncSubscription } from "./payments";
import { type Phone, sendTo } from "./push";
import { stripe } from "./stripe";
import { DAY_MS, fail } from "./util";

const PER_DAY = 10;
const SHOWN = 50;
/** An invitation nobody saw by then is too old to show. */
const STALE_MS = 30 * DAY_MS;
const KEEP_TRYING_SECONDS = 12 * 3600;

const running = (env: Bindings, userId: string) =>
  env.MAIN_DB.prepare("SELECT id, ends_at FROM subscriptions WHERE user_id = ? AND status IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC LIMIT 1")
    .bind(userId, JSON.stringify(RUNNING)).first<{ id: string; ends_at: number | null }>();

/** Keeps what someone said. Returns without saving when they said nothing and stayed. */
export async function saveReason(env: Bindings, listener: Listener, { reason, note, cancelled }: { reason: string; note: string; cancelled: boolean }): Promise<void> {
  if (!cancelled && !reason && !note) return;
  const now = Date.now();
  // Cancelling is never refused for saying too much. The words just aren't kept.
  await env.MAIN_DB.prepare(
    `INSERT INTO leaving_reasons (user_id, subscription_id, reason, note, cancelled, created_at)
     SELECT ?1, id, ?2, ?3, ?4, ?5 FROM subscriptions WHERE user_id = ?1 AND (SELECT COUNT(*) FROM leaving_reasons WHERE user_id = ?1 AND created_at > ?6) < ${PER_DAY}
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(listener.id, reason, note, cancelled ? 1 : 0, now, now - DAY_MS).run();
}

/** Stops the next payment. What they paid for stays open to its end. False when it was already cancelled. */
export async function leave(env: Bindings, listener: Listener): Promise<boolean> {
  const mine = (await running(env, listener.id)) ?? fail(404, "You don't have a membership to change.");
  if (mine.ends_at !== null) return false;
  await stripe(env, "POST", `subscriptions/${mine.id}`, { cancel_at_period_end: true });
  await syncSubscription(env, mine.id);
  return true;
}

/** Takes a cancellation back while the membership is still open. */
export async function stay(env: Bindings, listener: Listener): Promise<void> {
  const mine = (await running(env, listener.id)) ?? fail(404, "You don't have a membership to change.");
  const now = await stripe<{ cancel_at: number | null; cancel_at_period_end: boolean }>(env, "GET", `subscriptions/${mine.id}`);
  // Stripe can hold it either way, and takes only one of the two in a request.
  if (now.cancel_at_period_end) await stripe(env, "POST", `subscriptions/${mine.id}`, { cancel_at_period_end: false });
  else if (now.cancel_at) await stripe(env, "POST", `subscriptions/${mine.id}`, { cancel_at: "" });
  await syncSubscription(env, mine.id);
}

/**
 * Memberships whose owner cancelled a few days ago and hasn't answered the invitation. Leaves out anyone who has since come back,
 * got their money back, or was given access. Takes subscriptions as s, "user" as u, and dueValues().
 */
const DUE = `s.cancelled_at <= ? AND s.cancelled_at > ? AND s.come_back_answered_at IS NULL AND (s.ends_at IS NOT NULL OR s.status = 'canceled')
  AND NOT EXISTS (SELECT 1 FROM subscriptions n WHERE n.user_id = s.user_id AND n.created_at > s.created_at AND n.status NOT IN ('incomplete', 'incomplete_expired'))
  AND NOT EXISTS (SELECT 1 FROM sales x WHERE x.id = s.latest_invoice AND x.status <> 'paid')
  AND NOT EXISTS (SELECT 1 FROM given_access g WHERE g.email = lower(u."email") AND (g.expires_at IS NULL OR g.expires_at > ?))`;
const dueValues = (now: number) => [now - leaving.comeBackAfterDays * DAY_MS, now - STALE_MS, now] as const;

/** The invitation for this listener's home page, or null. */
export async function comeBackFor(env: Bindings, listener: Listener): Promise<ComeBack | null> {
  if (leaving.comeBackAfterDays === 0 || listener.isAdmin || !listener.canBuy) return null;
  const now = Date.now();
  const due = await env.MAIN_DB.prepare(
    `SELECT s.ends_at, s.cancelled_at, s.status IN (SELECT value FROM json_each(?)) AS open FROM subscriptions s JOIN "user" u ON u."id" = s.user_id WHERE s.user_id = ? AND ${DUE} LIMIT 1`,
  ).bind(JSON.stringify(RUNNING), listener.id, ...dueValues(now)).first<{ ends_at: number | null; cancelled_at: number; open: number }>();
  if (!due) return null;
  if (due.open) return { endsAt: due.ends_at, titles: [] };
  const { results } = await env.MAIN_DB.prepare(`SELECT e.title FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND ${FOR_MEMBERS} AND e.publish_at > ? ORDER BY e.publish_at DESC LIMIT 2`)
    .bind(now, now, due.cancelled_at).all<{ title: string }>();
  return { endsAt: null, titles: results.map(({ title }) => title) };
}

export const answerComeBack = (env: Bindings, userId: string) =>
  env.MAIN_DB.prepare("UPDATE subscriptions SET come_back_answered_at = ? WHERE user_id = ? AND cancelled_at IS NOT NULL AND come_back_answered_at IS NULL").bind(Date.now(), userId).run();

/** Sends the invitation once to people who agreed to offers. Returns how many phones it used of the number it may. */
export async function inviteBack(env: Bindings, now: number, most: number): Promise<number> {
  if (leaving.comeBackAfterDays === 0 || most < 1) return 0;
  const db = env.MAIN_DB;
  const { results: zones } = await db.prepare("SELECT DISTINCT time_zone FROM push_subscriptions").all<{ time_zone: string }>();
  const awake = zones.map(({ time_zone }) => time_zone).filter((zone) => wakingTime(now, zone) === now);
  // The newest phone of each person, because this is one message and not one for every device.
  const { results: people } = await db.prepare(
    `SELECT s.id, s.ends_at, s.status IN (SELECT value FROM json_each(?)) AS open, p.endpoint, p.p256dh, p.auth, p.time_zone, MAX(p.created_at)
     FROM subscriptions s JOIN "user" u ON u."id" = s.user_id JOIN ringing_phones p ON p.user_id = s.user_id
     WHERE s.come_back_told_at IS NULL AND ${DUE} AND ${AGREED} AND p.time_zone IN (SELECT value FROM json_each(?)) GROUP BY s.id LIMIT ?`,
  ).bind(JSON.stringify(RUNNING), ...dueValues(now), "offers", JSON.stringify(awake), most).all<Phone & { id: string; ends_at: number | null; open: number; time_zone: string }>();
  for (const person of people) {
    // Marked first, so two runs can't both tell them.
    const { meta } = await db.prepare("UPDATE subscriptions SET come_back_told_at = ? WHERE id = ? AND come_back_told_at IS NULL").bind(now, person.id).run();
    if (meta.changes === 0) continue;
    const words = person.open && person.ends_at !== null
      ? leaving.notification.open(new Date(person.ends_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: person.time_zone }))
      : leaving.notification.ended;
    await sendTo(env, person, { ...words, path: "/" }, now, KEEP_TRYING_SECONDS);
  }
  return people.length;
}

/** Why people leave, for the owner. */
export async function readLeaving(db: D1Database): Promise<Leaving> {
  const [reasons, answers, back] = await db.batch([
    db.prepare("SELECT reason, SUM(cancelled) AS cancelled, SUM(1 - cancelled) AS stayed FROM leaving_reasons GROUP BY reason ORDER BY COUNT(*) DESC"),
    db.prepare(
      `SELECT l.id, l.reason, l.note, l.cancelled = 1 AS cancelled, l.created_at AS at, l.user_id AS userId, coalesce(f.display_name, u."email") AS who
       FROM leaving_reasons l LEFT JOIN "user" u ON u."id" = l.user_id LEFT JOIN profiles f ON f.user_id = l.user_id ORDER BY l.id DESC LIMIT ${SHOWN}`,
    ),
    db.prepare(
      `SELECT COUNT(DISTINCT l.user_id) AS n FROM leaving_reasons l JOIN subscriptions s ON s.user_id = l.user_id
       WHERE l.cancelled = 1 AND s.ends_at IS NULL AND s.status IN (SELECT value FROM json_each(?))`,
    ).bind(JSON.stringify(RUNNING)),
  ]);
  return {
    reasons: reasons!.results as Leaving["reasons"],
    answers: (answers!.results as (Omit<Leaving["answers"][number], "cancelled"> & { cancelled: number })[]).map((one) => ({ ...one, cancelled: one.cancelled === 1 })),
    cameBack: (back!.results[0] as { n: number }).n,
  };
}
