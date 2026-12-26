import { Hono } from "hono";
import type { Dashboard, Member, MemberDetail, MemberPage, Person } from "../../shared/types";
import { accessValues, currentTiers, HAS_ACCESS, listGiven } from "../access";
import { adminOnly } from "../auth";
import { CHAPTERS_WAIT } from "../chapters";
import { DRAFT_USED } from "../drafts";
import type { AppEnv, Bindings } from "../env";
import { type Condition, matching, PAYING, readFilter } from "../people";
import { DAY_MS, fail } from "../util";

const PER_PAGE = 50;
const HAS_PHONE = "EXISTS (SELECT 1 FROM ringing_phones WHERE user_id = p.user_id)";

interface Row { id: string; email: string; display_name: string | null; created_at: number; tier: string | null; expires_at: number | null; subscription: string | null; bought: string; email_consent: number | null; phone: number; tags: string }
interface Heard { user_id: string; last_active_at: number; episodes_finished: number; seconds: number }

/** The people using the app, for the owner. Reflections are left out on purpose: listeners were told they are private. */
export const members = new Hono<AppEnv>()
  .get("/admin/dashboard", adminOnly, async (c) => {
    const now = Date.now();
    const { results: drafts } = await c.env.MAIN_DB.prepare(
      `SELECT e.id, e.title FROM drafts d JOIN episodes e ON e.id = d.episode_id WHERE d.status = 'done' AND NOT ${DRAFT_USED} ORDER BY d.updated_at DESC LIMIT 20`,
    ).all<Dashboard["drafts"][number]>();
    const { results: chapters } = await c.env.MAIN_DB.prepare(
      `SELECT e.id, e.title FROM chapters h JOIN episodes e ON e.audio_file_id = h.audio_file_id WHERE ${CHAPTERS_WAIT} ORDER BY h.updated_at DESC LIMIT 20`,
    ).all<Dashboard["chapters"][number]>();
    const row = await c.env.MAIN_DB.prepare(
      `SELECT COUNT(*) AS accounts, COUNT(CASE WHEN p.created_at > ? THEN 1 END) AS newThisWeek,
         COUNT(CASE WHEN ${HAS_ACCESS} THEN 1 END) AS withAccess, COUNT(CASE WHEN ${HAS_PHONE} THEN 1 END) AS reachable,
         (SELECT COUNT(*) FROM feedback WHERE created_at > ?) AS feedbackThisWeek
       FROM profiles p JOIN "user" u ON u."id" = p.user_id`,
    ).bind(now - 7 * DAY_MS, ...accessValues(now), now - 7 * DAY_MS).first<Omit<Dashboard, "drafts" | "chapters">>();
    return c.json<Dashboard>({ ...row!, drafts, chapters });
  })
  .get("/admin/members", adminOnly, async (c) => {
    const page = Math.max(0, Math.floor(Number(c.req.query("page")) || 0));
    const match = await matching(c.env, readFilter(c.req.query()), Date.now());
    const [total, paying, found] = await Promise.all([
      c.env.MAIN_DB.prepare(`SELECT COUNT(*) AS n ${FROM} WHERE ${match.where}`).bind(...match.values).first<{ n: number }>(),
      c.env.MAIN_DB.prepare(`SELECT COUNT(*) AS "all", ${Object.entries(PAYING).map(([way, rule]) => `COUNT(CASE WHEN ${rule} THEN 1 END) AS "${way}"`).join(", ")} ${FROM}`).first<MemberPage["paying"]>(),
      readMembers(c.env, match, page),
    ]);
    return c.json<MemberPage>({ total: total!.n, members: found, paying: paying! });
  })
  /** Everyone who matches, for ticking them all at once. */
  .get("/admin/people", adminOnly, async (c) => {
    const { where, values } = await matching(c.env, readFilter(c.req.query()), Date.now());
    const { results } = await c.env.MAIN_DB.prepare(`SELECT p.user_id AS id, u."email" AS email, p.display_name AS name ${FROM} WHERE ${where} ORDER BY p.created_at DESC LIMIT 5000`).bind(...values).all<Person>();
    return c.json(results);
  })
  .get("/admin/members/:id", adminOnly, async (c) => {
    const id = c.req.param("id");
    const [member] = await readMembers(c.env, { where: 'u."id" = ?', values: [id] }, 0);
    if (!member) fail(404, "That person isn't here any more.");
    const [{ results: topics }, given] = await Promise.all([
      c.env.MAIN_DB.prepare("SELECT t.name FROM listener_topics l JOIN topics t ON t.id = l.topic_id WHERE l.user_id = ? ORDER BY t.name").bind(id).all<{ name: string }>(),
      listGiven(c),
    ]);
    return c.json<MemberDetail>({ ...member, topics: topics.map(({ name }) => name), given: given.filter(({ people }) => people.some(({ email }) => email === member.email.toLowerCase())) });
  });

const FROM = 'FROM profiles p JOIN "user" u ON u."id" = p.user_id';

async function readMembers(env: Bindings, { where, values }: Condition, page: number): Promise<Member[]> {
  const now = Date.now();
  // Someone can hold several grants. The longest of the highest level is the one that counts.
  const best = (column: string) => `(SELECT ${column} FROM given_access g JOIN json_each(?) level ON level.value = g.tier WHERE g.email = lower(u."email") AND (g.expires_at IS NULL OR g.expires_at > ?)
    ORDER BY level.key DESC, g.expires_at IS NOT NULL, g.expires_at DESC LIMIT 1)`;
  const { results: rows } = await env.MAIN_DB.prepare(
    `SELECT p.user_id AS id, u."email" AS email, p.display_name, p.created_at, ${best("g.tier")} AS tier, ${best("g.expires_at")} AS expires_at,
       
       (SELECT json_object('tier', t.tier, 'isTrial', json(iif(t.trial, 'true', 'false')), 'period', b.period) FROM paid_tiers t JOIN subscriptions s ON s.id = t.subscription_id JOIN prices b ON b.id = s.price_id
         WHERE t.user_id = p.user_id LIMIT 1) AS subscription,
       (SELECT json_group_array(s.title) FROM sales s JOIN prices b ON b.id = s.price_id WHERE s.user_id = p.user_id AND b.period = 'once' AND s.status = 'paid') AS bought,
       ${HAS_PHONE} AS phone,
       (SELECT m.given FROM marketing_consents m WHERE m.user_id = p.user_id AND m.purpose = 'email' ORDER BY m.id DESC LIMIT 1) AS email_consent,
       (SELECT json_group_array(json_object('id', t.id, 'name', t.name)) FROM user_tags ut JOIN tags t ON t.id = ut.tag_id WHERE ut.user_id = p.user_id) AS tags
     ${FROM} WHERE ${where} ORDER BY p.created_at DESC, p.user_id LIMIT ${PER_PAGE} OFFSET ?`,
  ).bind(currentTiers(), now, currentTiers(), now, ...values, page * PER_PAGE).all<Row>();
  const { results: heard } = await env.LISTENING_DB.prepare(
    "SELECT user_id, last_active_at, episodes_finished, free_seconds + paid_seconds AS seconds FROM listener_stats WHERE user_id IN (SELECT value FROM json_each(?))",
  ).bind(JSON.stringify(rows.map(({ id }) => id))).all<Heard>();
  const byId = new Map(heard.map((one) => [one.user_id, one]));
  return rows.map((row): Member => {
    const stats = byId.get(row.id);
    return {
      id: row.id, email: row.email, name: row.display_name, joinedAt: row.created_at, tags: JSON.parse(row.tags) as Member["tags"],
      access: row.tier === null ? null : { tier: row.tier, expiresAt: row.expires_at },
      paid: row.subscription === null ? null : JSON.parse(row.subscription) as Member["paid"], bought: JSON.parse(row.bought) as string[],
      lastActiveAt: stats?.last_active_at ?? null, minutes: Math.round((stats?.seconds ?? 0) / 60), finished: stats?.episodes_finished ?? 0,
      emailConsent: row.email_consent === 1, notifications: row.phone === 1,
    };
  });
}
