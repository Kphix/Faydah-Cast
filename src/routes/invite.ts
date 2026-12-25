import { Hono } from "hono";
import { brand } from "../../brand/brand";
import type { InviteFacts } from "../../brand/upgrade";
import type { Invite } from "../../shared/types";
import { isPaying } from "../access";
import { readyListener } from "../auth";
import type { AppEnv } from "../env";
import { EPISODE_TABLES, IS_LIVE } from "../episodes";
import { DAY_MS, fail, readJson, whole } from "../util";
import { freeLimit } from "./reflections";

const EVERY_MS = 7 * DAY_MS;
/** New listeners get time to enjoy the app first. */
const SETTLE_IN_MS = 2 * DAY_MS;
const FEW_LEFT = 3;

export const invite = new Hono<AppEnv>()
  /** Asks whether to invite this listener now. A yes counts as shown, so another device won't show it again this week. */
  .post("/invite", async (c) => {
    const listener = readyListener(c);
    if (!brand.features.upgradeInvite || isPaying(listener)) return c.json(null);
    const now = Date.now();
    const [profile, fresh] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("SELECT reflections_written AS written FROM profiles WHERE user_id = ?").bind(listener.id),
      c.env.MAIN_DB.prepare(`SELECT e.title FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.is_free = 0 AND e.publish_at > ? ORDER BY e.publish_at DESC LIMIT 2`).bind(now, now - EVERY_MS),
    ]);
    const titles = (fresh!.results as { title: string }[]).map((row) => row.title);
    const { written } = profile!.results[0] as { written: number };
    const left = freeLimit() - written;
    const messages: InviteFacts[] = [];
    if (titles.length > 0) messages.push({ kind: "newEpisodes", titles });
    if (left > 0 && left <= FEW_LEFT && written > 0) messages.push({ kind: "fewLeft", left, written });
    // Take turns between the messages that are true this week. When none is, there is nothing honest to say.
    const message = messages[Math.floor(now / EVERY_MS) % messages.length];
    if (!message) return c.json(null);

    const shown = await c.env.MAIN_DB.prepare(
      `INSERT INTO upgrade_invites (user_id, kind, shown_at)
       SELECT user_id, ?5, ?2 FROM profiles WHERE user_id = ?1 AND created_at <= ?3
         AND NOT EXISTS (SELECT 1 FROM upgrade_invites WHERE user_id = ?1 AND shown_at > ?4)
       RETURNING id`,
    ).bind(listener.id, now, now - SETTLE_IN_MS, now - EVERY_MS, message.kind).first<{ id: number }>();
    if (!shown) return c.json(null);
    const reply: Invite = { id: shown.id, ...message };
    return c.json(reply);
  })
  .put("/invite/:id", async (c) => {
    const listener = readyListener(c);
    const { outcome } = await readJson(c);
    if (outcome !== "closed" && outcome !== "accepted") fail(400, "That request was not understood.");
    await c.env.MAIN_DB.prepare("UPDATE upgrade_invites SET outcome = ? WHERE id = ? AND user_id = ? AND outcome IS NULL")
      .bind(outcome, whole(Number(c.req.param("id")), "Invitation", 1, Number.MAX_SAFE_INTEGER), listener.id).run();
    return c.json({ ok: true });
  });
