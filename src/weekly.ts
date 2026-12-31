import { weekly, type WeeklyKind } from "../brand/weekly";
import { brand } from "../brand/brand";
import type { PollChoice, WeeklyCard, WeeklySettings } from "../shared/types";
import { AGREED, wakingTime } from "./announcements";
import type { Bindings } from "./env";
import { HOUR_FOR } from "./goodTime";
import { matching } from "./people";
import { type Phone, sendTo } from "./push";
import { DAY_MS, localMinutes } from "./util";
import { toVoice } from "./voice";

/** A check-in or a thank you comes round once in a four-week turn, even when the other weeks have nothing to say. */
const OWN_REST_MS = 21 * DAY_MS;
const NEWS_LASTS_MS = 28 * DAY_MS;
const KEEP_TRYING_SECONDS = 6 * 3600;
/** Results of fewer answers could point to someone, so nobody sees them. */
export const ENOUGH_ANSWERS = 3;

interface SettingsRow { is_on: number; turn: string; rating: string; thanks_title: string; thanks_body: string; voice_id: string | null; duration_ms: number | null }
export async function weeklySettings(env: Bindings): Promise<WeeklySettings> {
  const row = await env.MAIN_DB.prepare("SELECT s.*, v.duration_ms FROM weekly_settings s LEFT JOIN voice_notes v ON v.id = s.voice_id").first<SettingsRow>();
  if (!row) return { on: true, turn: weekly.turn, rating: "", thanksTitle: "", thanksBody: "", voice: null };
  return { on: row.is_on === 1, turn: JSON.parse(row.turn) as WeeklyKind[], rating: row.rating, thanksTitle: row.thanks_title, thanksBody: row.thanks_body, voice: toVoice(row.voice_id, row.duration_ms) };
}

export interface PollRow { id: string; question: string; choices: string; votes: string; audience: "everyone" | "members" | "tag" | "segment"; target_id: string | null; ends_at: number; created_at: number }
export const answersOf = ({ votes }: Pick<PollRow, "votes">) => (JSON.parse(votes) as number[]).reduce((sum, one) => sum + one, 0);
/** What people chose, or null while there are too few answers to share. */
export function resultsOf(poll: Pick<PollRow, "choices" | "votes">): PollChoice[] | null {
  if (answersOf(poll) < ENOUGH_ANSWERS) return null;
  const votes = JSON.parse(poll.votes) as number[];
  return (JSON.parse(poll.choices) as string[]).map((name, i) => ({ name, votes: votes[i]! }));
}

/** An open question meant for this person that they haven't answered or closed. The one ending first comes first. */
async function questionFor(env: Bindings, userId: string, now: number): Promise<string | null> {
  const { results } = await env.MAIN_DB.prepare(
    "SELECT id, audience, target_id FROM polls WHERE ends_at > ?1 AND NOT EXISTS (SELECT 1 FROM weekly_messages WHERE user_id = ?2 AND about_id = polls.id AND outcome IS NOT NULL) ORDER BY ends_at LIMIT 10",
  ).bind(now, userId).all<Pick<PollRow, "id" | "audience" | "target_id">>();
  for (const { id, audience, target_id } of results) {
    const { where, values } = await matching(env, {
      find: "", activity: "", paying: "", topicId: "", level: audience === "members" ? "members" : "", tagId: audience === "tag" ? target_id! : "", segmentId: audience === "segment" ? target_id! : "",
    }, now);
    if (await env.MAIN_DB.prepare(`SELECT 1 FROM "user" u WHERE ${where} AND u."id" = ?`).bind(...values, userId).first()) return id;
  }
  return null;
}

/** The newest "You said, we did" they haven't been shown here. */
const newsFor = async (env: Bindings, userId: string, now: number) =>
  (await env.MAIN_DB.prepare(
    `SELECT id FROM posts WHERE (poll_id IS NOT NULL OR opens <> '') AND is_free = 1 AND published_at <= ?1 AND published_at > ?2
       AND NOT EXISTS (SELECT 1 FROM weekly_messages WHERE user_id = ?3 AND about_id = posts.id) ORDER BY published_at DESC LIMIT 1`,
  ).bind(now, now - NEWS_LASTS_MS, userId).first<{ id: string }>())?.id ?? null;

/** What is next in line for someone. A question comes first, because it closes. */
async function choose(env: Bindings, userId: string, turn: WeeklyKind[], now: number): Promise<{ kind: WeeklyKind; aboutId: string | null } | null> {
  const question = await questionFor(env, userId, now);
  if (question) return { kind: "question", aboutId: question };
  const { results: before } = await env.MAIN_DB.prepare("SELECT kind, MAX(sent_at) AS at, MAX(id) AS id FROM weekly_messages WHERE user_id = ? GROUP BY kind ORDER BY id DESC").bind(userId).all<{ kind: WeeklyKind; at: number }>();
  const after = before[0] ? turn.indexOf(before[0].kind) + 1 : 0;
  for (const kind of [...turn.slice(after), ...turn.slice(0, after)]) {
    if (kind === "news") {
      const aboutId = await newsFor(env, userId, now);
      if (aboutId) return { kind, aboutId };
    } else if (kind !== "question" && !before.some((one) => one.kind === kind && one.at > now - OWN_REST_MS)) return { kind, aboutId: null };
  }
  return null;
}

/** Who may have a new one now, as SQL on a profile called f. Takes the current time three times. */
const MAY_HAVE_ONE = `f.check_ins = 1 AND f.created_at <= ? - ${weekly.settleInDays * DAY_MS}
  AND NOT EXISTS (SELECT 1 FROM upgrade_invites i WHERE i.user_id = f.user_id AND i.shown_at > ? - ${DAY_MS})
  AND NOT EXISTS (SELECT 1 FROM weekly_messages w WHERE w.user_id = f.user_id AND w.sent_at > ? - CASE WHEN
    (SELECT COUNT(*) FROM (SELECT outcome FROM weekly_messages l WHERE l.user_id = f.user_id ORDER BY l.id DESC LIMIT 2) WHERE outcome = 'closed') = 2 THEN ${weekly.calmDays * DAY_MS} ELSE ${weekly.everyDays * DAY_MS} END)`;

/** Gives someone their next message, if it is time for one. The rules are checked as it is saved, so two devices can't both start one. */
async function start(env: Bindings, userId: string, now: number, seen: boolean): Promise<{ id: number; kind: WeeklyKind } | null> {
  const { on, turn } = await weeklySettings(env);
  if (!on || !(await env.MAIN_DB.prepare(`SELECT 1 FROM profiles f WHERE f.user_id = ? AND ${MAY_HAVE_ONE}`).bind(userId, now, now, now).first())) return null;
  const next = await choose(env, userId, turn, now);
  if (!next) return null;
  const row = await env.MAIN_DB.prepare(`INSERT INTO weekly_messages (user_id, kind, about_id, sent_at, seen_at) SELECT f.user_id, ?, ?, ?, ? FROM profiles f WHERE f.user_id = ? AND ${MAY_HAVE_ONE} RETURNING id`)
    .bind(next.kind, next.aboutId, now, seen ? now : null, userId, now, now, now).first<{ id: number }>();
  return row && { id: row.id, kind: next.kind };
}

interface Waiting { id: number; kind: WeeklyKind; about_id: string | null }
/** The one still on their home page. It steps aside for a day after an invitation to upgrade. */
const waitingFor = (env: Bindings, userId: string, now: number) =>
  env.MAIN_DB.prepare(
    `SELECT id, kind, about_id FROM weekly_messages w WHERE user_id = ?1 AND outcome IS NULL AND sent_at > ?2 AND id = (SELECT MAX(id) FROM weekly_messages WHERE user_id = ?1)
       AND NOT EXISTS (SELECT 1 FROM upgrade_invites i WHERE i.user_id = ?1 AND i.shown_at > ?3) AND EXISTS (SELECT 1 FROM profiles WHERE user_id = ?1 AND check_ins = 1)`,
  ).bind(userId, now - weekly.staysDays * DAY_MS, now - DAY_MS).first<Waiting>();

export async function weeklyFor(env: Bindings, userId: string, now: number): Promise<WeeklyCard | null> {
  const settings = await weeklySettings(env);
  if (!settings.on) return null;
  if (!(await waitingFor(env, userId, now))) await start(env, userId, now, true);
  const card = await waitingFor(env, userId, now);
  if (!card) return null;
  await env.MAIN_DB.prepare("UPDATE weekly_messages SET seen_at = ? WHERE id = ?").bind(now, card.id).run();
  const { id, kind, about_id } = card;
  if (kind === "rating") return { id, kind, question: settings.rating };
  if (kind === "thanks") return { id, kind, title: settings.thanksTitle, body: settings.thanksBody, voice: settings.voice };
  if (kind === "question") {
    const poll = await env.MAIN_DB.prepare("SELECT question, choices FROM polls WHERE id = ? AND ends_at > ?").bind(about_id, now).first<{ question: string; choices: string }>();
    return poll && { id, kind, question: poll.question, choices: JSON.parse(poll.choices) as string[] };
  }
  const post = await env.MAIN_DB.prepare("SELECT id, title, body FROM posts WHERE id = ? AND published_at IS NOT NULL").bind(about_id).first<{ id: string; title: string; body: string }>();
  return post && { id, kind, postId: post.id, title: post.title, body: post.body };
}

/** Tells phones about the weekly message, once a week, at each person's hour. Only for those who agreed to news. Returns how many phones it used of the number it may. */
export async function sendWeekly(env: Bindings, now: number, most: number): Promise<number> {
  if (!brand.features.weekly || most < 1 || !(await weeklySettings(env)).on) return 0;
  const db = env.MAIN_DB;
  const { results: zones } = await db.prepare("SELECT DISTINCT time_zone FROM push_subscriptions").all<{ time_zone: string }>();
  const hours = Object.fromEntries(zones.filter(({ time_zone }) => wakingTime(now, time_zone) === now).map(({ time_zone }) => [time_zone, Math.floor(localMinutes(now, time_zone) / 60)]));
  // The newest phone of each person, because this is one message and not one for every device.
  const { results: people } = await db.prepare(
    `SELECT p.user_id, p.endpoint, p.p256dh, p.auth, MAX(p.created_at) FROM ringing_phones p JOIN profiles f ON f.user_id = p.user_id JOIN json_each(?) z ON z.key = p.time_zone AND z.value = ${HOUR_FOR}
     WHERE ${AGREED} AND (f.weekly_checked_at IS NULL OR f.weekly_checked_at < ?) AND (f.away_told_at IS NULL OR f.away_told_at < ?) AND ${MAY_HAVE_ONE} GROUP BY p.user_id LIMIT ?`,
  ).bind(JSON.stringify(hours), "news", now - 20 * 3_600_000, now - DAY_MS, now, now, now, most).all<Phone & { user_id: string }>();
  let used = 0;
  for (const person of people) {
    // Marked first, so someone with nothing waiting isn't looked at again every minute, and two runs can't both tell them.
    const { meta } = await db.prepare("UPDATE profiles SET weekly_checked_at = ?1 WHERE user_id = ?2 AND (weekly_checked_at IS NULL OR weekly_checked_at < ?3)").bind(now, person.user_id, now - 20 * 3_600_000).run();
    const next = meta.changes === 0 ? null : await start(env, person.user_id, now, false);
    if (!next) continue;
    await sendTo(env, person, { ...weekly.notices[next.kind], path: "/" }, now, KEEP_TRYING_SECONDS);
    used++;
  }
  return used;
}
