import { Hono } from "hono";
import { brand } from "../../brand/brand";
import { DAYS_BACK, nextReminder, type Schedule } from "../../shared/deeds";
import { addDays, dayOf } from "../../shared/prayer";
import type { MyDeeds } from "../../shared/types";
import { reaches } from "../access";
import { readyListener } from "../auth";
import { listDeeds } from "../deeds";
import type { AppContext, AppEnv } from "../env";
import { fail, readJson, text, timeZone, whole } from "../util";

const MAX_DEEDS = 100;
const [LONGEST, LONGEST_NOTE] = [120, 1000];

function allowed(c: AppContext) {
  const listener = readyListener(c);
  if (!reaches(listener, brand.deeds.tier)) fail(402, "Good deeds are for members.");
  return listener;
}

function calendarDay(value: unknown): string {
  const day = text(value, "Day", 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day)) || addDays(day, 0) !== day) fail(400, "That day was not understood.");
  return day;
}

function readSchedule(value: unknown): Schedule {
  const given = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (given.every === "once") return { every: "once", day: calendarDay(given.day) };
  if (given.every === "month") return { every: "month", day: whole(given.day, "Day", 1, 31) };
  if (given.every !== "week" || !Array.isArray(given.days) || given.days.length > 7) fail(400, "That request was not understood.");
  const days = [...new Set(given.days.map((day) => whole(day, "Day", 0, 6)))].sort();
  return days.length > 0 ? { every: "week", days } : fail(400, "Choose at least one day.");
}

async function readDeed(c: AppContext) {
  const body = await readJson(c);
  const schedule = readSchedule(body.schedule);
  const minute = body.minute === null ? null : whole(body.minute, "Time", 0, 1439);
  const zone = timeZone(body.timeZone);
  return [text(body.message, "Your good deed", LONGEST), text(body.note, "Your note", LONGEST_NOTE, false), JSON.stringify(schedule), minute, zone,
    minute === null ? null : nextReminder(Date.now(), schedule, minute, zone)] as const;
}

export const deeds = new Hono<AppEnv>()
  // What someone wrote stays visible after their membership ends, so they can read and delete it.
  .get("/deeds", async (c) => {
    const listener = readyListener(c);
    return c.json<MyDeeds>({ open: reaches(listener, brand.deeds.tier), deeds: await listDeeds(c.env, listener.id) });
  })
  .post("/deeds", async (c) => {
    const { id: user } = allowed(c);
    const id = crypto.randomUUID();
    const { meta } = await c.env.MAIN_DB.prepare(
      `INSERT INTO deeds (id, user_id, message, note, schedule, minute, time_zone, next_at, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE (SELECT COUNT(*) FROM deeds WHERE user_id = ?2) < ?10`,
    ).bind(id, user, ...(await readDeed(c)), Date.now(), MAX_DEEDS).run();
    if (meta.changes === 0) fail(409, `You have ${MAX_DEEDS} good deeds. Delete some to add more.`);
    return c.json({ id }, 201);
  })
  .put("/deeds/:id", async (c) => {
    const { id: user } = allowed(c);
    const { meta } = await c.env.MAIN_DB.prepare("UPDATE deeds SET message = ?, note = ?, schedule = ?, minute = ?, time_zone = ?, next_at = ? WHERE id = ? AND user_id = ?")
      .bind(...(await readDeed(c)), c.req.param("id"), user).run();
    if (meta.changes === 0) fail(404, "That isn't here.");
    return c.json({ ok: true });
  })
  .put("/deeds/:id/done", async (c) => {
    const [{ id: user }, id, body] = [allowed(c), c.req.param("id"), await readJson(c)];
    if (typeof body.done !== "boolean") fail(400, "That request was not understood.");
    const [day, now] = [calendarDay(body.day), Date.now()];
    // Somewhere on Earth it is already tomorrow, and somewhere it is still yesterday.
    if (day > addDays(dayOf(now, "UTC"), 1) || day < addDays(dayOf(now, "UTC"), -DAYS_BACK)) fail(400, "Choose one of the last few days.");
    const db = c.env.MAIN_DB;
    if (!(await db.prepare("SELECT 1 FROM deeds WHERE id = ? AND user_id = ?").bind(id, user).first())) fail(404, "That isn't here.");
    await db.prepare(body.done ? "INSERT OR IGNORE INTO deeds_done (deed_id, day) VALUES (?, ?)" : "DELETE FROM deeds_done WHERE deed_id = ? AND day = ?").bind(id, day).run();
    return c.json({ ok: true });
  })
  .delete("/deeds/:id", async (c) => {
    const { meta } = await c.env.MAIN_DB.prepare("DELETE FROM deeds WHERE id = ? AND user_id = ?").bind(c.req.param("id"), readyListener(c).id).run();
    if (meta.changes === 0) fail(404, "That isn't here.");
    return c.json({ ok: true });
  });
