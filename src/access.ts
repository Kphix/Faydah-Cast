import { brand } from "../brand/brand";
import type { Given, MyAccess, Opens } from "../shared/types";
import type { AppContext, Bindings, Listener } from "./env";
import { emailAddress, fail, uuid, whole } from "./util";

/** How high a tier is, counting from 1. 0 is a free listener, or a tier this copy of the app no longer has. */
export const levelOf = (tier: string) => brand.tiers.findIndex((one) => one.id === tier) + 1;
const MAX_PEOPLE = 5000;

/** Whether member extras and every paid episode are open to someone, because they pay or were given it. The owner has everything. */
export function isPaying(listener: Listener): boolean {
  return listener.isAdmin || levelNow(listener) > 0;
}

/** The highest level open to someone, counting from 1. 0 is a free listener. The owner has the top one. */
export const levelNow = (listener: Pick<Listener, "isAdmin" | "access" | "paid">): number =>
  listener.isAdmin ? brand.tiers.length : Math.max(0, ...[listener.access, listener.paid].map((one) => (one ? levelOf(one.tier) : 0)));

/** Whether someone has this level or a higher one, for extras that aren't open to every member. */
export const reaches = (listener: Pick<Listener, "isAdmin" | "access" | "paid">, tier: string): boolean =>
  listener.isAdmin || levelNow(listener) >= Math.max(1, levelOf(tier));

/** The same rule as isPaying, for choosing many listeners at once. Takes accessValues(), with "user" as u. */
export const HAS_ACCESS = `(EXISTS (SELECT 1 FROM given_access g WHERE g.email = lower(u."email")
  AND (g.expires_at IS NULL OR g.expires_at > ?) AND g.tier IN (SELECT value FROM json_each(?)))
  OR EXISTS (SELECT 1 FROM paid_tiers t WHERE t.user_id = u."id" AND t.tier IN (SELECT value FROM json_each(?))))`;
export const currentTiers = () => JSON.stringify(brand.tiers.map(({ id }) => id));
export const accessValues = (now: number) => [now, currentTiers(), currentTiers()] as const;

/** The ids of this level and every higher one, to use with HAS_ACCESS. */
export const tiersFrom = (tier: string) => JSON.stringify(brand.tiers.slice(Math.max(1, levelOf(tier)) - 1).map(({ id }) => id));

/** The same as reaches, for someone who isn't here to ask. */
export async function reachesNow(env: Bindings, userId: string, tier: string, now: number): Promise<boolean> {
  const tiers = tiersFrom(tier);
  const row = await env.MAIN_DB.prepare(`SELECT lower(u."email") AS email, ${HAS_ACCESS} AS has FROM "user" u WHERE u."id" = ?`).bind(now, tiers, tiers, userId).first<{ email: string; has: number }>();
  return row !== null && (row.has === 1 || ownerEmails(env).includes(row.email));
}

/** The best level the owner gave this address that hasn't ended. */
export async function accessGivenTo(db: D1Database, email: string): Promise<MyAccess | null> {
  const { results } = await db.prepare("SELECT tier, expires_at AS expiresAt FROM given_access WHERE email = ? AND (expires_at IS NULL OR expires_at > ?)")
    .bind(email.toLowerCase(), Date.now()).all<MyAccess>();
  const lasts = ({ expiresAt }: MyAccess) => expiresAt ?? Infinity;
  return results.reduce<MyAccess | null>((best, one) => (!best || levelOf(one.tier) > levelOf(best.tier) || (one.tier === best.tier && lasts(one) > lasts(best)) ? one : best), null);
}

/** Single episodes open to someone: given to their email, opened by a tag, or bought. Takes openedValues(). */
export const OPENED = `SELECT COALESCE(o.episode_id, ge.episode_id) FROM (
    SELECT x.group_id, x.episode_id FROM grant_people gp JOIN grants g ON g.id = gp.grant_id JOIN grant_opens x ON x.grant_id = g.id
      WHERE gp.email = lower(?) AND (g.expires_at IS NULL OR g.expires_at > ?)
    UNION ALL
    SELECT x.group_id, x.episode_id FROM user_tags ut JOIN tags t ON t.id = ut.tag_id JOIN tag_opens x ON x.tag_id = t.id
      WHERE ut.user_id = ? AND (t.expires_at IS NULL OR t.expires_at > ?)
    UNION ALL
    SELECT NULL, episode_id FROM bought_episodes WHERE user_id = ?
  ) o LEFT JOIN group_episodes ge ON ge.group_id = o.group_id`;
export const openedValues = (listener: Listener, now: number) => [listener.email, now, listener.id, now, listener.id] as const;

export async function isOpen(env: Bindings, listener: Listener, episode: { id: string; isFree: boolean }): Promise<boolean> {
  if (episode.isFree || isPaying(listener)) return true;
  return (await env.MAIN_DB.prepare(`SELECT 1 WHERE ? IN (${OPENED})`).bind(episode.id, ...openedValues(listener, Date.now())).first()) !== null;
}

/** Refuses an episode that isn't open to this listener. Every way to one goes through here. */
export async function mustBeOpen(env: Bindings, listener: Listener, episode: { id: string; isFree: boolean }): Promise<void> {
  if (!(await isOpen(env, listener, episode))) fail(402, "This episode is for members.");
}

/** How someone comes to hear an episode, for the owner's stats. Gifts are kept apart, so they don't change what the stats say about buyers. */
export async function heardAs(env: Bindings, listener: Listener, episode: { id: string; isFree: boolean }): Promise<"free" | "trial" | "subscriber" | "purchased" | "gift"> {
  if (episode.isFree) return "free";
  if (listener.paid) return listener.paid.isTrial ? "trial" : "subscriber";
  return (await env.MAIN_DB.prepare("SELECT 1 FROM bought_episodes WHERE user_id = ? AND episode_id = ?").bind(listener.id, episode.id).first()) ? "purchased" : "gift";
}

export function lastDay(value: unknown): number | null {
  if (value === null) return null;
  const at = whole(value, "End date", 0, Number.MAX_SAFE_INTEGER);
  return at > Date.now() ? at : fail(400, "Choose an end date that hasn't passed.");
}

export function idList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length > MAX_PEOPLE) fail(400, `${name} was not understood.`);
  return [...new Set(value.map((id) => uuid(id, name)))];
}

/** Replaces the groups and episodes a grant or a tag opens. Any that no longer exist are skipped. */
export function setOpens(db: D1Database, kind: "grant" | "tag", id: string, body: Record<string, unknown>): D1PreparedStatement[] {
  const table = `${kind}_opens`;
  return [
    db.prepare(`DELETE FROM ${table} WHERE ${kind}_id = ?`).bind(id),
    db.prepare(`INSERT INTO ${table} (${kind}_id, group_id) SELECT ?, id FROM episode_groups WHERE id IN (SELECT value FROM json_each(?))`).bind(id, JSON.stringify(idList(body.groupIds, "Groups"))),
    db.prepare(`INSERT INTO ${table} (${kind}_id, episode_id) SELECT ?, id FROM episodes WHERE id IN (SELECT value FROM json_each(?))`).bind(id, JSON.stringify(idList(body.episodeIds, "Episodes"))),
  ];
}

export async function readOpens(db: D1Database, kind: "grant" | "tag"): Promise<Map<string, Opens>> {
  const { results } = await db.prepare(
    `SELECT o.${kind}_id AS owner, o.group_id, o.episode_id, COALESCE(g.name, e.title) AS name FROM ${kind}_opens o
     LEFT JOIN episode_groups g ON g.id = o.group_id LEFT JOIN episodes e ON e.id = o.episode_id ORDER BY name`,
  ).all<{ owner: string; group_id: string | null; episode_id: string | null; name: string }>();
  const found = new Map<string, Opens>();
  for (const row of results) {
    const opens = found.get(row.owner) ?? { groups: [], episodes: [] };
    if (row.group_id) opens.groups.push({ id: row.group_id, name: row.name });
    else opens.episodes.push({ id: row.episode_id!, name: row.name });
    found.set(row.owner, opens);
  }
  return found;
}

export async function listGiven(c: AppContext): Promise<Given[]> {
  const db = c.env.MAIN_DB;
  const [grants, people] = await db.batch([
    db.prepare("SELECT id, tier, expires_at, created_at FROM grants ORDER BY created_at DESC"),
    db.prepare(
      `SELECT gp.grant_id, gp.email, p.display_name AS name, p.user_id IS NOT NULL AS joined
       FROM grant_people gp LEFT JOIN "user" u ON u."email" = gp.email LEFT JOIN profiles p ON p.user_id = u."id" ORDER BY gp.email`,
    ),
  ]);
  const opens = await readOpens(db, "grant");
  const byGrant = new Map<string, Given["people"]>();
  for (const row of people!.results as { grant_id: string; email: string; name: string | null; joined: number }[]) {
    byGrant.set(row.grant_id, [...(byGrant.get(row.grant_id) ?? []), { email: row.email, name: row.name, joined: row.joined === 1 }]);
  }
  return (grants!.results as { id: string; tier: string | null; expires_at: number | null; created_at: number }[]).map((row) => ({
    id: row.id, tier: row.tier, expiresAt: row.expires_at, createdAt: row.created_at, people: byGrant.get(row.id) ?? [], ...(opens.get(row.id) ?? { groups: [], episodes: [] }),
  }));
}

type Log = (action: string, target: string) => D1PreparedStatement;
const whom = (emails: string[]) => (emails.length === 1 ? emails[0]! : `${emails.length} people`);

/** Gives the people chosen now a level, some episodes, or both. It adds to whatever else they have. */
export async function give(c: AppContext, body: Record<string, unknown>, log: Log): Promise<void> {
  if (!Array.isArray(body.emails) || body.emails.length === 0) fail(400, "Choose at least one person.");
  if (body.emails.length > MAX_PEOPLE) fail(400, `Give access to at most ${MAX_PEOPLE.toLocaleString("en")} people at a time.`);
  const emails = [...new Set((body.emails as unknown[]).map(emailAddress))];
  const tier = body.tier === null ? null : brand.tiers.find((one) => one.id === body.tier) ?? fail(400, "Choose a level of access.");
  if (!tier && idList(body.groupIds, "Groups").length + idList(body.episodeIds, "Episodes").length === 0) fail(400, "Choose what to open.");
  const expiresAt = lastDay(body.expiresAt);
  const id = crypto.randomUUID();
  await c.env.MAIN_DB.batch([
    c.env.MAIN_DB.prepare("INSERT INTO grants (id, tier, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(id, tier?.id ?? null, expiresAt, Date.now()),
    c.env.MAIN_DB.prepare("INSERT INTO grant_people (grant_id, email) SELECT ?, value FROM json_each(?)").bind(id, JSON.stringify(emails)),
    ...setOpens(c.env.MAIN_DB, "grant", id, body),
    log(`Gave ${tier ? `${tier.name} access` : "access to episodes"} ${expiresAt === null ? "with no end date" : `until ${new Date(expiresAt).toISOString()}`}`, whom(emails)),
  ]);
}

/** Ends one grant, for everyone in it or for one person. Anything a tag opens or they pay for stays. */
export async function takeBack(c: AppContext, log: Log): Promise<void> {
  const id = uuid(c.req.param("id"), "Access");
  const only = c.req.query("email");
  const { results } = await c.env.MAIN_DB.prepare("SELECT email FROM grant_people WHERE grant_id = ? AND (?2 IS NULL OR email = ?2)").bind(id, only ?? null).all<{ email: string }>();
  if (results.length === 0) fail(404, "That access was already removed.");
  await c.env.MAIN_DB.batch([
    only === undefined ? c.env.MAIN_DB.prepare("DELETE FROM grants WHERE id = ?").bind(id) : c.env.MAIN_DB.prepare("DELETE FROM grant_people WHERE grant_id = ? AND email = ?").bind(id, only),
    c.env.MAIN_DB.prepare(EMPTY_GRANTS),
    log("Removed access", whom(results.map(({ email }) => email))),
  ]);
}

const EMPTY_GRANTS = "DELETE FROM grants WHERE NOT EXISTS (SELECT 1 FROM grant_people WHERE grant_id = grants.id)";

/** For someone deleting their account. The log keeps what happened, but no longer who it was. */
export const forgetGiven = (db: D1Database, email: string) => [
  db.prepare("DELETE FROM grant_people WHERE email = ?").bind(email.toLowerCase()),
  db.prepare(EMPTY_GRANTS),
  db.prepare("UPDATE admin_log SET target = 'deleted account' WHERE target = ?").bind(email.toLowerCase()),
];

/** The addresses that can open Manage. */
export const ownerEmails = (env: Bindings): string[] => (env.ADMIN_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
