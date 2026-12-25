import { brand } from "../brand/brand";
import type { GivenAccess, MyAccess } from "../shared/types";
import type { AppContext, Listener } from "./env";
import { emailAddress, fail, uuid, whole } from "./util";

/** How high a tier is, counting from 1. 0 is a free listener, or a tier this copy of the app no longer has. */
const levelOf = (tier: string) => brand.tiers.findIndex((one) => one.id === tier) + 1;

/**
 * Whether member extras and paid episodes are open to someone. The owner has everything.
 * When payments arrive, change HAS_ACCESS below as well: a listener's access is the highest of what they pay for and what they were given.
 */
export function isPaying(listener: Listener): boolean {
  return listener.isAdmin || (listener.access !== null && levelOf(listener.access.tier) > 0);
}

/** The same rule as isPaying, for choosing many listeners at once. Takes the current time and currentTiers(), with "user" as u. */
export const HAS_ACCESS = `EXISTS (SELECT 1 FROM given_access g WHERE g.email = u."email"
  AND (g.expires_at IS NULL OR g.expires_at > ?) AND g.tier IN (SELECT value FROM json_each(?)))`;
export const currentTiers = () => JSON.stringify(brand.tiers.map(({ id }) => id));

/** What the owner gave this address, if it hasn't ended. */
export async function accessGivenTo(db: D1Database, email: string): Promise<MyAccess | null> {
  const row = await db.prepare("SELECT tier, expires_at FROM given_access WHERE email = ? AND (expires_at IS NULL OR expires_at > ?)")
    .bind(email.toLowerCase(), Date.now()).first<{ tier: string; expires_at: number | null }>();
  return row && { tier: row.tier, expiresAt: row.expires_at };
}

export async function listGiven(c: AppContext): Promise<GivenAccess[]> {
  const { results } = await c.env.MAIN_DB.prepare(
    `SELECT g.id, g.email, g.tier, g.expires_at, g.created_at, p.user_id IS NOT NULL AS joined
     FROM given_access g LEFT JOIN "user" u ON u."email" = g.email LEFT JOIN profiles p ON p.user_id = u."id"
     ORDER BY g.created_at DESC, g.email`,
  ).all<{ id: string; email: string; tier: string; expires_at: number | null; created_at: number; joined: number }>();
  return results.map((row) => ({ id: row.id, email: row.email, tier: row.tier, expiresAt: row.expires_at, createdAt: row.created_at, joined: row.joined === 1 }));
}

type Log = (action: string, target: string) => D1PreparedStatement;

/** Giving access to someone who already has some replaces it. */
export async function give(c: AppContext, body: Record<string, unknown>, log: Log): Promise<void> {
  const email = emailAddress(body.email);
  const tier = brand.tiers.find((one) => one.id === body.tier) ?? fail(400, "Choose a level of access.");
  const now = Date.now();
  const expiresAt = body.expiresAt === null ? null : whole(body.expiresAt, "End date", 0, Number.MAX_SAFE_INTEGER);
  if (expiresAt !== null && expiresAt <= now) fail(400, "Choose an end date that hasn't passed.");
  await c.env.MAIN_DB.batch([
    c.env.MAIN_DB.prepare(
      `INSERT INTO given_access (id, email, tier, expires_at, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET tier = excluded.tier, expires_at = excluded.expires_at`,
    ).bind(crypto.randomUUID(), email, tier.id, expiresAt, now),
    log(`Gave ${tier.name} access ${expiresAt === null ? "with no end date" : `until ${new Date(expiresAt).toISOString()}`}`, email),
  ]);
}

export async function takeBack(c: AppContext, log: Log): Promise<void> {
  const row = await c.env.MAIN_DB.prepare("SELECT id, email FROM given_access WHERE id = ?").bind(uuid(c.req.param("id"), "Access")).first<{ id: string; email: string }>();
  if (!row) fail(404, "That access was already removed.");
  await c.env.MAIN_DB.batch([
    c.env.MAIN_DB.prepare("DELETE FROM given_access WHERE id = ?").bind(row.id),
    log("Removed access", row.email),
  ]);
}

/** For someone deleting their account. The log keeps what happened, but no longer who it was. */
export const forgetGiven = (db: D1Database, email: string) => [
  db.prepare("DELETE FROM given_access WHERE email = ?").bind(email.toLowerCase()),
  db.prepare("UPDATE admin_log SET target = 'deleted account' WHERE target = ?").bind(email.toLowerCase()),
];
