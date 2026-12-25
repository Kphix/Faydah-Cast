import { Hono } from "hono";
import type { Dashboard, Member, MemberPage } from "../../shared/types";
import { currentTiers, HAS_ACCESS } from "../access";
import { adminOnly } from "../auth";
import type { AppEnv } from "../env";
import { DAY_MS } from "../util";

const PER_PAGE = 50;
const HAS_PHONE = "EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = p.user_id)";

interface Row { id: string; email: string; display_name: string | null; created_at: number; tier: string | null; expires_at: number | null; email_consent: number | null; phone: number }
interface Heard { user_id: string; last_active_at: number; episodes_finished: number; seconds: number }

/** The people using the app, for the owner. Reflections are left out on purpose: listeners were told they are private. */
export const members = new Hono<AppEnv>()
  .get("/admin/dashboard", adminOnly, async (c) => {
    const now = Date.now();
    const row = await c.env.MAIN_DB.prepare(
      `SELECT COUNT(*) AS accounts, COUNT(CASE WHEN p.created_at > ? THEN 1 END) AS newThisWeek,
         COUNT(CASE WHEN ${HAS_ACCESS} THEN 1 END) AS withAccess, COUNT(CASE WHEN ${HAS_PHONE} THEN 1 END) AS reachable,
         (SELECT COUNT(*) FROM feedback WHERE created_at > ?) AS feedbackThisWeek
       FROM profiles p JOIN "user" u ON u."id" = p.user_id`,
    ).bind(now - 7 * DAY_MS, now, currentTiers(), now - 7 * DAY_MS).first<Dashboard>();
    return c.json(row!);
  })
  .get("/admin/members", adminOnly, async (c) => {
    const find = (c.req.query("find") ?? "").trim().toLowerCase().slice(0, 100);
    const page = Math.max(0, Math.floor(Number(c.req.query("page")) || 0));
    const now = Date.now();
    const rules = ["(instr(lower(u.\"email\"), ?) > 0 OR instr(lower(coalesce(p.display_name, '')), ?) > 0)"];
    const values: (string | number)[] = [find, find];
    const access = c.req.query("access");
    if (access === "yes" || access === "no") {
      rules.push(access === "yes" ? HAS_ACCESS : `NOT ${HAS_ACCESS}`);
      values.push(now, currentTiers());
    }
    const from = `FROM profiles p JOIN "user" u ON u."id" = p.user_id`;
    const where = `WHERE ${rules.join(" AND ")}`;
    const [counted, found] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(`SELECT COUNT(*) AS total ${from} ${where}`).bind(...values),
      c.env.MAIN_DB.prepare(
        `SELECT p.user_id AS id, u."email" AS email, p.display_name, p.created_at, given.tier, given.expires_at, ${HAS_PHONE} AS phone,
           (SELECT m.given FROM marketing_consents m WHERE m.user_id = p.user_id AND m.purpose = 'email' ORDER BY m.id DESC LIMIT 1) AS email_consent
         ${from} LEFT JOIN given_access given ON given.email = u."email" AND (given.expires_at IS NULL OR given.expires_at > ?) AND given.tier IN (SELECT value FROM json_each(?))
         ${where} ORDER BY p.created_at DESC, p.user_id LIMIT ${PER_PAGE} OFFSET ?`,
      ).bind(now, currentTiers(), ...values, page * PER_PAGE),
    ]);
    const rows = found!.results as Row[];
    const { results: heard } = await c.env.LISTENING_DB.prepare(
      "SELECT user_id, last_active_at, episodes_finished, free_seconds + paid_seconds AS seconds FROM listener_stats WHERE user_id IN (SELECT value FROM json_each(?))",
    ).bind(JSON.stringify(rows.map(({ id }) => id))).all<Heard>();
    const byId = new Map(heard.map((one) => [one.user_id, one]));
    return c.json<MemberPage>({
      total: (counted!.results[0] as { total: number }).total,
      members: rows.map((row): Member => {
        const stats = byId.get(row.id);
        return {
          id: row.id, email: row.email, name: row.display_name, joinedAt: row.created_at,
          access: row.tier === null ? null : { tier: row.tier, expiresAt: row.expires_at },
          lastActiveAt: stats?.last_active_at ?? null, minutes: Math.round((stats?.seconds ?? 0) / 60), finished: stats?.episodes_finished ?? 0,
          emailConsent: row.email_consent === 1, notifications: row.phone === 1,
        };
      }),
    });
  });
