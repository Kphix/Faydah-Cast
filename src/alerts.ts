import type { OwnerNews } from "../shared/types";
import { wakingTime } from "./announcements";
import { ownerEmails } from "./access";
import type { Bindings } from "./env";
import { type Notice, type Phone, push } from "./push";

/** New listeners are gathered up for this long, so a busy day is a few alerts and not hundreds. */
const GATHER_MS = 10 * 60_000;
const PHONES = 2;
const SHOWN = 5;
const KEEP_TRYING_SECONDS = 6 * 3600;

/** Starts counting from now, so the owner isn't told about everyone who joined before alerts existed. */
export const startAlerts = (env: Bindings, userId: string, now: number) =>
  env.MAIN_DB.prepare("INSERT OR IGNORE INTO owner_alerts (user_id, signups_seen_at, signups_told_at, questions_told_at, sales_told_at) VALUES (?1, ?2, ?2, ?2, ?2)").bind(userId, now).run();

/** What the owner hasn't dealt with yet. */
export async function ownerNews(env: Bindings, userId: string): Promise<OwnerNews> {
  await startAlerts(env, userId, Date.now());
  const since = "p.created_at > (SELECT signups_seen_at FROM owner_alerts WHERE user_id = ?1) AND p.user_id <> ?1";
  const [counts, joined] = await env.MAIN_DB.batch([
    env.MAIN_DB.prepare(
      `SELECT signups AS alertSignups, questions AS alertQuestions, sales AS alertSales, (SELECT COUNT(*) FROM profiles p WHERE ${since}) AS joinedCount,
         (SELECT COUNT(*) FROM conversations WHERE waiting_since IS NOT NULL AND blocked_at IS NULL) AS questions FROM owner_alerts WHERE user_id = ?1`,
    ).bind(userId),
    env.MAIN_DB.prepare(`SELECT u."email" AS email, p.display_name AS name, p.created_at AS joinedAt FROM profiles p JOIN "user" u ON u."id" = p.user_id WHERE ${since} ORDER BY p.created_at DESC LIMIT ${SHOWN}`).bind(userId),
  ]);
  const row = counts!.results[0] as { alertSignups: number; alertQuestions: number; alertSales: number; joinedCount: number; questions: number };
  return {
    joinedCount: row.joinedCount, questions: row.questions, joined: joined!.results as OwnerNews["joined"],
    alerts: { signups: row.alertSignups === 1, questions: row.alertQuestions === 1, sales: row.alertSales === 1 },
  };
}

/** Tells each owner's phones about new listeners, questions, payments and cancellations. At night it waits, and the morning alert covers everything. */
export async function sendOwnerAlerts(env: Bindings, now: number): Promise<void> {
  const db = env.MAIN_DB;
  const { results: owners } = await db.prepare(
    `SELECT a.* FROM owner_alerts a JOIN "user" u ON u."id" = a.user_id WHERE u."emailVerified" = 1 AND lower(u."email") IN (SELECT value FROM json_each(?))`,
  ).bind(JSON.stringify(ownerEmails(env))).all<{ user_id: string; signups: number; questions: number; sales: number; signups_told_at: number; questions_told_at: number; sales_told_at: number }>();

  for (const owner of owners) {
    const { results: phones } = await db.prepare("SELECT endpoint, p256dh, auth, time_zone FROM ringing_phones WHERE user_id = ? ORDER BY created_at DESC LIMIT ?")
      .bind(owner.user_id, PHONES).all<Phone & { time_zone: string }>();
    if (phones.length === 0 || wakingTime(now, phones[0]!.time_zone) > now) continue;

    const tell = async (column: "signups_told_at" | "questions_told_at" | "sales_told_at", notice: Notice) => {
      // Moved on first, so two runs can't both tell them.
      const { meta } = await db.prepare(`UPDATE owner_alerts SET ${column} = ? WHERE user_id = ? AND ${column} = ?`).bind(now, owner.user_id, owner[column]).run();
      if (meta.changes === 0) return;
      for (const phone of phones) {
        if ((await push(env, phone, notice, now, KEEP_TRYING_SECONDS)) === "gone") await db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(phone.endpoint).run();
      }
    };
    if (owner.signups && now - owner.signups_told_at >= GATHER_MS) {
      const row = await db.prepare("SELECT COUNT(*) AS n, MAX(display_name) AS name FROM profiles WHERE created_at > ? AND created_at <= ? AND user_id <> ?").bind(owner.signups_told_at, now, owner.user_id).first<{ n: number; name: string | null }>();
      if (row!.n > 0) await tell("signups_told_at", { title: row!.n === 1 ? `${row!.name ?? "Someone new"} joined` : `${row!.n} people joined`, body: "See who's new on your dashboard.", path: "/admin" });
    }
    if (owner.questions) {
      const row = await db.prepare(
        `SELECT COUNT(*) AS n, MAX(p.display_name) AS name FROM conversations c JOIN profiles p ON p.user_id = c.user_id
         WHERE c.waiting_since > ? AND c.waiting_since <= ? AND c.blocked_at IS NULL`,
      ).bind(owner.questions_told_at, now).first<{ n: number; name: string | null }>();
      if (row!.n > 0) await tell("questions_told_at", { title: row!.n === 1 ? `${row!.name ?? "A listener"} asked a question` : `${row!.n} people asked a question`, body: "Read it and reply in the app.", path: "/admin/messages" });
    }
    if (owner.sales) {
      const row = await db.prepare(
        `SELECT (SELECT COUNT(*) FROM sales WHERE paid_at > ?1 AND paid_at <= ?2) AS paid, COUNT(CASE WHEN cancelled THEN 1 END) AS cancelled, COUNT(CASE WHEN NOT cancelled THEN 1 END) AS concerns
         FROM leaving_reasons WHERE created_at > ?1 AND created_at <= ?2`,
      ).bind(owner.sales_told_at, now).first<{ paid: number; cancelled: number; concerns: number }>();
      const news = [[row!.paid, "A payment came in", "payments came in"], [row!.cancelled, "A member cancelled", "members cancelled"], [row!.concerns, "A member shared a concern", "members shared a concern"]] as const;
      const title = news.filter(([n]) => n > 0).map(([n, one, more]) => (n === 1 ? one : `${n} ${more}`)).join(". ");
      if (title) await tell("sales_told_at", { title, body: "See it on your payments page.", path: "/admin/payments" });
    }
  }
}
