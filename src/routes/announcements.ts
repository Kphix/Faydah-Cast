import { Hono } from "hono";
import type { AnnouncementDraft, AnnouncementPage } from "../../shared/types";
import { listAnnouncements, reach, sendAnnouncements, toNotice } from "../announcements";
import { adminOnly, signedIn } from "../auth";
import type { AppEnv } from "../env";
import { type Phone, publicKey, push } from "../push";
import { DAY_MS, fail, readJson, text, uuid, whole } from "../util";
import { logged } from "./admin";

/** Longer than this and phones cut it off. */
const MAX_TITLE = 45;
const MAX_MESSAGE = 140;

const KINDS = ["episodes", "news", "offers"] as const;
const AUDIENCES = ["everyone", "free", "members", "topic", "tag", "segment"] as const;

function pick<T extends string>(value: unknown, choices: readonly T[], name: string): T {
  return choices.find((choice) => choice === value) ?? fail(400, `Choose ${name}.`);
}

function readWho(body: Record<string, unknown>): Pick<AnnouncementDraft, "kind" | "audience" | "targetId"> {
  const audience = pick(body.audience, AUDIENCES, "who gets it");
  return { kind: pick(body.kind, KINDS, "what kind it is"), audience, targetId: ["topic", "tag", "segment"].includes(audience) ? uuid(body.targetId, "Choice") : null };
}

const readWords = (body: Record<string, unknown>) => ({ title: text(body.title, "Title", MAX_TITLE), message: text(body.message, "Message", MAX_MESSAGE) });

export const announcements = new Hono<AppEnv>()
  .get("/admin/announcements", adminOnly, async (c) => {
    const [sent, { results: episodes }] = await Promise.all([
      listAnnouncements(c.env),
      c.env.MAIN_DB.prepare("SELECT e.id, e.title, e.publish_at AS publishAt FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.status = 'published' AND s.published = 1 AND e.child_ages IS NULL ORDER BY e.publish_at DESC LIMIT 100").all<AnnouncementPage["episodes"][number]>(),
    ]);
    return c.json<AnnouncementPage>({ ready: publicKey(c.env) !== null, sent, episodes });
  })
  .post("/admin/announcements/reach", adminOnly, async (c) => c.json(await reach(c.env, readWho(await readJson(c)))))
  /** To the owner's own phones, straight away, whatever they have ticked and whatever the time. */
  .post("/admin/announcements/test", adminOnly, async (c) => {
    const body = await readJson(c);
    const { title, message } = readWords(body);
    const episodeId = body.episodeId === null ? null : uuid(body.episodeId, "Episode");
    const { results } = await c.env.MAIN_DB.prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 5").bind(signedIn(c).id).all<Phone>();
    if (results.length === 0) fail(409, "Turn on notifications on your phone first, from Account, then Notifications.");
    const outcomes = await Promise.all(results.map((phone) => push(c.env, phone, toNotice(title, message, episodeId && `/episode/${episodeId}`), Date.now(), 300)));
    if (!outcomes.includes("sent")) fail(502, "The test couldn't be delivered. Turn notifications off and on again on your phone, then retry.");
    return c.json({ ok: true });
  })
  .post("/admin/announcements", adminOnly, async (c) => {
    if (!publicKey(c.env)) fail(409, "Notifications aren't set up yet. The app needs its notification key first.");
    const body = await readJson(c);
    const { kind, audience, targetId } = readWho(body);
    const { title, message } = readWords(body);
    const now = Date.now();
    const sendAt = body.sendAt === null ? now : whole(body.sendAt, "Time", 0, now + 366 * DAY_MS);
    if (sendAt < now) fail(400, "Pick a time that hasn't passed.");
    const episodeId = body.episodeId === null ? null : uuid(body.episodeId, "Episode");
    if (episodeId) {
      const ready = await c.env.MAIN_DB.prepare("SELECT 1 FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ? AND e.status = 'published' AND s.published = 1 AND e.child_ages IS NULL AND e.publish_at <= ?").bind(episodeId, sendAt).first();
      if (!ready) fail(409, "That episode won't be live when this is sent.");
    }
    const id = crypto.randomUUID();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO announcements (id, kind, audience, target_id, episode_id, title, message, send_at, created_at, at_good_time) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, kind, audience, targetId, episodeId, title, message, sendAt, now, body.atGoodTime === true ? 1 : 0),
      logged(c, body.sendAt === null ? "Sent notification" : "Scheduled notification", id),
    ]);
    if (body.sendAt === null) c.executionCtx.waitUntil(sendAnnouncements(c.env, now));
    return c.json({ id }, 201);
  })
  /** Stops whatever hasn't gone yet. A notification already on a phone can't be taken back. */
  .post("/admin/announcements/:id/stop", adminOnly, async (c) => {
    const id = uuid(c.req.param("id"), "Notification");
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE announcements SET status = 'cancelled' WHERE id = ?").bind(id),
      c.env.MAIN_DB.prepare("DELETE FROM announcement_deliveries WHERE announcement_id = ? AND claimed_at IS NULL").bind(id),
      logged(c, "Stopped notification", id),
    ]);
    return c.json({ ok: true });
  })
  /** The id is random and only that phone was given it, so this works even after signing out. */
  .post("/opened/:id", async (c) => {
    await c.env.MAIN_DB.prepare("UPDATE announcement_deliveries SET opened_at = ? WHERE id = ? AND opened_at IS NULL").bind(Date.now(), c.req.param("id")).run();
    return c.json({ ok: true });
  });
