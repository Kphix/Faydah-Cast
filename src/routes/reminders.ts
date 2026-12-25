import { Hono } from "hono";
import { readyListener } from "../auth";
import type { AppEnv } from "../env";
import { liveEpisode } from "../episodes";
import { isPhoneKey, isPushAddress, publicKey } from "../push";
import { DAY_MS, fail, readJson, text, whole } from "../util";

const MAX_WAITING = 30;

/** A name every part of the app can use, such as "America/Edmonton". */
function timeZone(value: unknown): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: text(value, "Time zone", 60) }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

export const reminders = new Hono<AppEnv>()
  .put("/reminders/:episodeId", async (c) => {
    const listener = readyListener(c);
    const episode = await liveEpisode(c.env, c.req.param("episodeId"));
    if (!episode) fail(404, "That episode isn't here.");
    const now = Date.now();
    const at = whole((await readJson(c)).at, "Time", 0, now + 366 * DAY_MS);
    if (at < now) fail(400, "Pick a time that hasn't passed.");
    const waiting = await c.env.MAIN_DB.prepare("SELECT COUNT(*) AS n FROM reminders WHERE user_id = ? AND sent_at IS NULL AND remind_at > ? AND episode_id <> ?")
      .bind(listener.id, now, episode.id).first<{ n: number }>();
    if (waiting!.n >= MAX_WAITING) fail(409, `You can have ${MAX_WAITING} reminders waiting. Remove one first.`);
    await c.env.MAIN_DB.prepare("INSERT INTO reminders (user_id, episode_id, remind_at) VALUES (?1, ?2, ?3) ON CONFLICT (user_id, episode_id) DO UPDATE SET remind_at = ?3, sent_at = NULL")
      .bind(listener.id, episode.id, at).run();
    return c.json({ ok: true });
  })
  .delete("/reminders/:episodeId", async (c) => {
    const listener = readyListener(c);
    await c.env.MAIN_DB.prepare("DELETE FROM reminders WHERE user_id = ? AND episode_id = ?").bind(listener.id, c.req.param("episodeId")).run();
    return c.json({ ok: true });
  })
  .get("/push-key", (c) => c.json({ key: publicKey(c.env) }))
  .post("/phones", async (c) => {
    const listener = readyListener(c);
    const body = await readJson(c);
    const endpoint = text(body.endpoint, "Address", 1000);
    const [p256dh, auth] = [text(body.p256dh, "Key", 200), text(body.auth, "Key", 100)];
    if (!isPushAddress(endpoint) || !isPhoneKey(p256dh, auth)) fail(400, "This browser's notifications aren't supported.");
    // A shared phone belongs to whoever is signed in on it now.
    await c.env.MAIN_DB.prepare(
      `INSERT INTO push_subscriptions (endpoint, user_id, created_at, p256dh, auth, time_zone) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = ?2, created_at = ?3, p256dh = ?4, auth = ?5, time_zone = ?6`,
    )
      .bind(endpoint, listener.id, Date.now(), p256dh, auth, timeZone(body.timeZone)).run();
    return c.json({ ok: true });
  })
  .post("/phones/remove", async (c) => {
    const listener = readyListener(c);
    const endpoint = text((await readJson(c)).endpoint, "Address", 1000);
    await c.env.MAIN_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(endpoint, listener.id).run();
    return c.json({ ok: true });
  });
