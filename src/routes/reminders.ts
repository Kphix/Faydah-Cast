import { Hono } from "hono";
import { daily } from "../../brand/daily";
import { listenTimes } from "../../brand/listenTimes";
import { reaches } from "../access";
import { readyListener } from "../auth";
import { listDaily, moveDaily, nextAt } from "../daily";
import { moveDeeds } from "../deeds";
import type { AppEnv } from "../env";
import { moveOwnReminders } from "../ownReminders";
import { liveEpisode } from "../episodes";
import { isPhoneKey, isPushAddress, publicKey } from "../push";
import { moveReminders, nextOn } from "../reminders";
import { DAY_MS, fail, readJson, text, timeZone, whole } from "../util";

const MAX_WAITING = 30;

/** When to come: once at a set moment, or round again on chosen weekdays at the same time of day. */
function readTime(body: Record<string, unknown>, now: number): { at: number; days: string | null; minute: number | null; zone: string | null } {
  if (body.days === undefined) {
    const at = whole(body.at, "Time", 0, now + 366 * DAY_MS);
    return at < now ? fail(400, "Pick a time that hasn't passed.") : { at, days: null, minute: null, zone: null };
  }
  if (!Array.isArray(body.days) || body.days.length === 0) fail(400, "Choose at least one day.");
  const days = [...new Set(body.days.map((day) => whole(day, "Day", 0, 6)))].sort().join("");
  const [minute, zone] = [whole(body.minute, "Time", 0, 1439), timeZone(body.timeZone)];
  return { at: nextOn(now, days, minute, zone), days, minute, zone };
}

export const reminders = new Hono<AppEnv>()
  .put("/reminders/:episodeId", async (c) => {
    const listener = readyListener(c);
    const episode = await liveEpisode(c.env, c.req.param("episodeId"));
    if (!episode) fail(404, "That episode isn't here.");
    if (listenTimes.tier !== "free" && !reaches(listener, listenTimes.tier)) fail(402, "Setting a time to listen is for members.");
    const [now, body] = [Date.now(), await readJson(c)];
    const { at, days, minute, zone } = readTime(body, now);
    const moment = listenTimes.moments.find(({ id }) => id === body.moment)?.id ?? null;
    const waiting = await c.env.MAIN_DB.prepare("SELECT COUNT(*) AS n FROM reminders WHERE user_id = ? AND sent_at IS NULL AND remind_at > ? AND episode_id <> ?")
      .bind(listener.id, now, episode.id).first<{ n: number }>();
    if (waiting!.n >= MAX_WAITING) fail(409, `You can have ${MAX_WAITING} reminders waiting. Remove one first.`);
    await c.env.MAIN_DB.prepare(
      `INSERT INTO reminders (user_id, episode_id, remind_at, days, minute, time_zone, moment) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (user_id, episode_id) DO UPDATE SET remind_at = ?3, days = ?4, minute = ?5, time_zone = ?6, moment = ?7, sent_at = NULL, due_at = NULL`,
    ).bind(listener.id, episode.id, at, days, minute, zone, moment).run();
    return c.json({ ok: true });
  })
  .delete("/reminders/:episodeId", async (c) => {
    const listener = readyListener(c);
    await c.env.MAIN_DB.prepare("DELETE FROM reminders WHERE user_id = ? AND episode_id = ?").bind(listener.id, c.req.param("episodeId")).run();
    return c.json({ ok: true });
  })
  .get("/daily-reminders", async (c) => c.json(await listDaily(c.env, readyListener(c).id)))
  .put("/daily-reminders/:kind", async (c) => {
    const { id } = readyListener(c);
    const kind = daily.reminders.find((one) => one.id === c.req.param("kind")) ?? fail(404, "That reminder isn't here.");
    const body = await readJson(c);
    if (body.minute === null) await c.env.MAIN_DB.prepare("DELETE FROM daily_reminders WHERE user_id = ? AND kind = ?").bind(id, kind.id).run();
    else {
      const [minute, zone] = [whole(body.minute, "Time", 0, 1439), timeZone(body.timeZone)];
      await c.env.MAIN_DB.prepare(
        "INSERT INTO daily_reminders (user_id, kind, minute, time_zone, next_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (user_id, kind) DO UPDATE SET minute = ?3, time_zone = ?4, next_at = ?5",
      ).bind(id, kind.id, minute, zone, nextAt(Date.now(), minute, zone)).run();
    }
    return c.json(await listDaily(c.env, id));
  })
  .get("/push-key", (c) => c.json({ key: publicKey(c.env) }))
  .post("/phones", async (c) => {
    const listener = readyListener(c);
    const body = await readJson(c);
    const endpoint = text(body.endpoint, "Address", 1000);
    const [p256dh, auth] = [text(body.p256dh, "Key", 200), text(body.auth, "Key", 100)];
    if (!isPushAddress(endpoint) || !isPhoneKey(p256dh, auth)) fail(400, "This browser's notifications aren't supported.");
    // A shared phone belongs to whoever is signed in on it now.
    const zone = timeZone(body.timeZone);
    await c.env.MAIN_DB.prepare(
      `INSERT INTO push_subscriptions (endpoint, user_id, created_at, p256dh, auth, time_zone, language) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = ?2, created_at = ?3, p256dh = ?4, auth = ?5, time_zone = ?6, language = ?7`,
    )
      .bind(endpoint, listener.id, Date.now(), p256dh, auth, zone, body.language === "ar" ? "ar" : "en").run();
    const now = Date.now();
    await Promise.all([
      moveDaily(c.env, listener.id, zone, now), moveOwnReminders(c.env, listener.id, zone, now),
      moveReminders(c.env, listener.id, zone, now), moveDeeds(c.env, listener.id, zone, now),
    ]);
    return c.json({ ok: true });
  })
  .post("/phones/remove", async (c) => {
    const listener = readyListener(c);
    const endpoint = text((await readJson(c)).endpoint, "Address", 1000);
    await c.env.MAIN_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(endpoint, listener.id).run();
    return c.json({ ok: true });
  });
