import { Hono } from "hono";
import { brand } from "../../brand/brand";
import type { OwnReminder, OwnReminders, PrayerPoint } from "../../shared/types";
import { readyListener } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { isOpenTo, listOwnReminders, nextOn } from "../ownReminders";
import { fail, readJson, text, timeZone, uuid, whole } from "../util";

/** Far more than anyone should need. They only stop the database being filled on purpose. */
const [MAX_POINTS, MAX_REMINDERS] = [200, 100];
const [LONGEST_POINT, LONGEST_NAME] = [1000, 80];

function allowed(c: AppContext, kind: OwnReminder["kind"]) {
  const listener = readyListener(c);
  if (!isOpenTo(listener, kind)) fail(402, "This is for members.");
  return listener;
}

function weekdays(value: unknown): number[] {
  if (!Array.isArray(value) || value.length > 7) fail(400, "That request was not understood.");
  const days = [...new Set(value.map((day) => whole(day, "Day", 0, 6)))].sort();
  return days.length > 0 ? days : fail(400, "Choose at least one day.");
}

const answer = async (c: AppContext) => {
  const listener = readyListener(c);
  return c.json<OwnReminders>({ open: { dhikr: isOpenTo(listener, "dhikr"), point: isOpenTo(listener, "point") }, reminders: await listOwnReminders(c.env, listener.id) });
};

export const ownReminders = new Hono<AppEnv>()
  .get("/own-reminders", answer)
  .put("/own-reminders/:kind/:id", async (c) => {
    const kind = c.req.param("kind");
    if (kind !== "dhikr" && kind !== "point") fail(404, "That isn't here.");
    const { id: user } = allowed(c, kind);
    const [db, item, body] = [c.env.MAIN_DB, uuid(c.req.param("id"), "Reminder"), await readJson(c)];
    const name = kind === "dhikr" ? text(body.name, "Name", LONGEST_NAME) : "";
    if (kind === "point" && !(await db.prepare("SELECT 1 FROM prayer_points WHERE id = ? AND user_id = ?").bind(item, user).first())) fail(404, "That isn't here.");
    const [minute, days, zone] = [whole(body.minute, "Time", 0, 1439), weekdays(body.days), timeZone(body.timeZone)];
    const { meta } = await db.prepare(
      `INSERT INTO own_reminders (user_id, kind, item_id, name, minute, days, time_zone, next_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE (SELECT COUNT(*) FROM own_reminders WHERE user_id = ?1 AND NOT (kind = ?2 AND item_id = ?3)) < ?9
       ON CONFLICT (user_id, kind, item_id) DO UPDATE SET name = ?4, minute = ?5, days = ?6, time_zone = ?7, next_at = ?8`,
    ).bind(user, kind, item, name, minute, JSON.stringify(days), zone, nextOn(Date.now(), minute, days, zone), MAX_REMINDERS).run();
    if (meta.changes === 0) fail(409, `You can have ${MAX_REMINDERS} reminders here. Remove one first.`);
    return answer(c);
  })
  // Anyone can take one away, even after their membership ends.
  .delete("/own-reminders/:kind/:id", async (c) => {
    await c.env.MAIN_DB.prepare("DELETE FROM own_reminders WHERE user_id = ? AND kind = ? AND item_id = ?").bind(readyListener(c).id, c.req.param("kind"), c.req.param("id")).run();
    return answer(c);
  });

if (brand.features.prayerPoints) {
  ownReminders
    // What someone wrote stays visible after their membership ends, so they can read and delete it.
    .get("/prayer-points", async (c) => {
      const { results } = await c.env.MAIN_DB.prepare("SELECT id, message, created_at AS createdAt FROM prayer_points WHERE user_id = ? ORDER BY created_at DESC").bind(readyListener(c).id).all<PrayerPoint>();
      return c.json(results);
    })
    .post("/prayer-points", async (c) => {
      const { id: user } = allowed(c, "point");
      const [id, message] = [crypto.randomUUID(), text((await readJson(c)).message, "Your prayer point", LONGEST_POINT)];
      const { meta } = await c.env.MAIN_DB.prepare("INSERT INTO prayer_points (id, user_id, message, created_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM prayer_points WHERE user_id = ?2) < ?5")
        .bind(id, user, message, Date.now(), MAX_POINTS).run();
      if (meta.changes === 0) fail(409, `You have ${MAX_POINTS} prayer points. Delete some to add more.`);
      return c.json({ id }, 201);
    })
    .put("/prayer-points/:id", async (c) => {
      const { id: user } = allowed(c, "point");
      const message = text((await readJson(c)).message, "Your prayer point", LONGEST_POINT);
      const { meta } = await c.env.MAIN_DB.prepare("UPDATE prayer_points SET message = ? WHERE id = ? AND user_id = ?").bind(message, c.req.param("id"), user).run();
      if (meta.changes === 0) fail(404, "That isn't here.");
      return c.json({ ok: true });
    })
    .delete("/prayer-points/:id", async (c) => {
      const [id, user] = [c.req.param("id"), readyListener(c).id];
      const [point] = await c.env.MAIN_DB.batch([
        c.env.MAIN_DB.prepare("DELETE FROM prayer_points WHERE id = ? AND user_id = ?").bind(id, user),
        c.env.MAIN_DB.prepare("DELETE FROM own_reminders WHERE kind = 'point' AND item_id = ? AND user_id = ?").bind(id, user),
      ]);
      if (point!.meta.changes === 0) fail(404, "That isn't here.");
      return c.json({ ok: true });
    });
}
