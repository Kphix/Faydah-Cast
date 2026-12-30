import { Hono } from "hono";
import { brand } from "../../brand/brand";
import type { InviteFacts } from "../../brand/upgrade";
import type { Invite } from "../../shared/types";
import { isPaying } from "../access";
import { readyListener } from "../auth";
import { comeBackFor } from "../leaving";
import type { AppEnv } from "../env";
import { EPISODE_TABLES, FOR_MEMBERS, IS_LIVE } from "../episodes";
import { DAY_MS, fail, readJson, whole } from "../util";
import { freeLimit } from "./reflections";

const WEEK_MS = 7 * DAY_MS;
/** New listeners get time to enjoy the app first. */
const SETTLE_IN_MS = 2 * DAY_MS;
const FEW_LEFT = 3;

export const invite = new Hono<AppEnv>()
  /** Asks whether to invite this listener now. A yes counts as shown, so another device won't show it again straight away. */
  .post("/invite", async (c) => {
    const listener = readyListener(c);
    if (!brand.features.upgradeInvite || !listener.canBuy || isPaying(listener) || (await comeBackFor(c.env, listener))) return c.json(null);
    const now = Date.now();
    const [profile, fresh, last, turning] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("SELECT reflections_written AS written FROM profiles WHERE user_id = ?").bind(listener.id),
      c.env.MAIN_DB.prepare(`SELECT e.title FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND ${FOR_MEMBERS} AND e.publish_at > ? ORDER BY e.publish_at DESC LIMIT 2`).bind(now, now, now - WEEK_MS),
      c.env.MAIN_DB.prepare("SELECT kind FROM upgrade_invites WHERE user_id = ? ORDER BY id DESC LIMIT 1").bind(listener.id),
      c.env.MAIN_DB.prepare(`SELECT e.title, e.paid_from FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.is_free = 1 AND e.paid_from > ? AND e.paid_from <= ? ORDER BY e.paid_from LIMIT 1`).bind(now, now, now + WEEK_MS),
    ]);
    const titles = (fresh!.results as { title: string }[]).map((row) => row.title);
    const { written } = profile!.results[0] as { written: number };
    const left = freeLimit(listener) - written;
    const messages: InviteFacts[] = [];
    const next = turning!.results[0] as { title: string; paid_from: number } | undefined;
    if (next) messages.push({ kind: "becomingPaid", title: next.title, paidFrom: next.paid_from });
    if (titles.length > 0) messages.push({ kind: "newEpisodes", titles });
    if (left > 0 && left <= FEW_LEFT && written > 0) messages.push({ kind: "fewLeft", left, written });
    // Never the same message twice in a row. When no other one is true, there is nothing honest to say.
    const before = (last!.results[0] as { kind: string } | undefined)?.kind;
    const message = messages.find(({ kind }) => kind !== before);
    if (!message) return c.json(null);

    const shown = await c.env.MAIN_DB.prepare(
      `INSERT INTO upgrade_invites (user_id, kind, shown_at)
       SELECT user_id, ?5, ?2 FROM profiles WHERE user_id = ?1 AND created_at <= ?3
         AND NOT EXISTS (SELECT 1 FROM upgrade_invites WHERE user_id = ?1 AND COALESCE(answered_at, shown_at) > ?4)
         -- Never on the same day as the weekly message.
         AND NOT EXISTS (SELECT 1 FROM weekly_messages WHERE user_id = ?1 AND COALESCE(seen_at, sent_at) > ?8)
         AND (SELECT COUNT(*) FROM upgrade_invites WHERE user_id = ?1 AND shown_at > ?6) < ?7
       RETURNING id`,
    ).bind(listener.id, now, now - SETTLE_IN_MS, now - brand.invites.restDays * DAY_MS, message.kind, now - WEEK_MS, brand.invites.perWeek, now - DAY_MS).first<{ id: number }>();
    if (!shown) return c.json(null);
    const reply: Invite = { id: shown.id, ...message };
    return c.json(reply);
  })
  .put("/invite/:id", async (c) => {
    const listener = readyListener(c);
    const { outcome } = await readJson(c);
    if (outcome !== "closed" && outcome !== "accepted") fail(400, "That request was not understood.");
    await c.env.MAIN_DB.prepare("UPDATE upgrade_invites SET outcome = ?, answered_at = ? WHERE id = ? AND user_id = ? AND outcome IS NULL")
      .bind(outcome, Date.now(), whole(Number(c.req.param("id")), "Invitation", 1, Number.MAX_SAFE_INTEGER), listener.id).run();
    return c.json({ ok: true });
  });
