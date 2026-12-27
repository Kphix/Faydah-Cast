import { type Context, Hono } from "hono";
import { brand } from "../../brand/brand";
import { daily } from "../../brand/daily";
import { addDays, blocksFor, dayOf, DAYS_AHEAD, fit, type Method, type Plan, type Slot, SLOTS, windowsOn } from "../../shared/prayer";
import type { CalendarProvider } from "../../shared/types";
import { reaches } from "../access";
import { readyListener } from "../auth";
import { calendarFile, calendarFor, disconnect, keepLink, readPlan, saveChange, syncSoon } from "../calendars";
import { finishSignIn, providersOn, signInPage } from "../calendarServices";
import type { AppContext, AppEnv } from "../env";
import { fail, keyedHash, readJson, text, timeZone, whole } from "../util";

const PAGE = "/daily/prayer/calendar";
const LONGEST = 180;
const SIGN_IN_MS = 15 * 60_000;

function allowed(c: AppContext) {
  const listener = readyListener(c);
  if (!reaches(listener, brand.calendar.tier)) fail(402, "Prayer in your calendar is for members.");
  return listener;
}
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : fail(400, "That request was not understood."));
const slotIn = (value: unknown): Slot => SLOTS.find((slot) => slot === value) ?? fail(400, "That prayer isn't here.");

/** About 10 km. The times change by less than a minute within that, and it says less about where someone lives. */
function degrees(value: unknown, most: number): number {
  if (typeof value !== "number" || !(Math.abs(value) <= most)) fail(400, "That place was not understood.");
  return Math.round(value * 10) / 10;
}

function readNewPlan(body: Record<string, unknown>): Plan {
  if (!Object.hasOwn(daily.prayer.methods, String(body.method)) || typeof body.laterAsr !== "boolean" || !["name", "busy"].includes(String(body.shows))) fail(400, "That request was not understood.");
  const prayers = record(body.prayers);
  return {
    latitude: degrees(body.latitude, 90), longitude: degrees(body.longitude, 180), where: text(body.where, "Place", 100), timeZone: timeZone(body.timeZone),
    method: body.method as Method, laterAsr: body.laterAsr, shows: body.shows as Plan["shows"],
    prayers: Object.fromEntries(SLOTS.map((slot) => {
      const { on, minute, length } = record(prayers[slot]);
      if (typeof on !== "boolean") fail(400, "That request was not understood.");
      return [slot, { on, minute: minute === null ? null : whole(minute, "Time", 0, 1439), length: whole(length, "Length", 5, LONGEST) }];
    })) as Plan["prayers"],
  };
}

async function planOf(c: AppContext, userId: string) {
  return (await readPlan(c.env.MAIN_DB, userId)) ?? fail(409, "Choose your prayers first.");
}

/** Proves that whoever comes back from Google or Microsoft is the listener who left, not long ago. */
async function stateFor(c: AppContext, userId: string, provider: string, until: number): Promise<string> {
  return `${provider}.${until}.${await keyedHash(c.env.BETTER_AUTH_SECRET, `calendar ${userId} ${provider} ${until}`)}`;
}

const answer = async (c: Context<AppEnv>, listener: ReturnType<typeof allowed>) => c.json(await calendarFor(c.env, listener, Date.now()));

export const calendar = new Hono<AppEnv>()
  .get("/calendar", async (c) => answer(c, readyListener(c)))
  .put("/calendar/plan", async (c) => {
    const listener = allowed(c);
    const [plan, now] = [readNewPlan(await readJson(c)), Date.now()];
    await c.env.MAIN_DB.prepare("INSERT INTO prayer_plans (user_id, plan, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET plan = ?2, updated_at = ?3")
      .bind(listener.id, JSON.stringify(plan), now).run();
    await syncSoon(c.env, listener.id, now);
    return answer(c, listener);
  })
  .put("/calendar/changes/:day/:slot", async (c) => {
    const listener = allowed(c);
    const [{ plan }, now, day, slot] = [await planOf(c, listener.id), Date.now(), c.req.param("day"), slotIn(c.req.param("slot"))];
    const today = dayOf(now, plan.timeZone);
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || day < today || day >= addDays(today, DAYS_AHEAD)) fail(400, "Choose one of the days shown.");
    const [block] = blocksFor(plan, [], day, 1).filter((one) => one.slot === slot);
    if (!block) fail(404, "That prayer isn't in your calendar on that day.");
    const body = await readJson(c);
    const length = body.length === undefined ? plan.prayers[slot].length : whole(body.length, "Length", 5, LONGEST);
    const startsAt = body.startsAt === null ? null : fit(windowsOn(plan, day)![slot], whole(body.startsAt, "Time", 0, Number.MAX_SAFE_INTEGER), length).startsAt;
    await saveChange(c.env.MAIN_DB, listener.id, { day, slot, startsAt, length }, now).run();
    await syncSoon(c.env, listener.id, now);
    return answer(c, listener);
  })
  .delete("/calendar/changes/:day/:slot", async (c) => {
    const listener = allowed(c);
    await c.env.MAIN_DB.prepare("DELETE FROM prayer_changes WHERE user_id = ? AND day = ? AND slot = ?").bind(listener.id, c.req.param("day"), c.req.param("slot")).run();
    await syncSoon(c.env, listener.id, Date.now());
    return answer(c, listener);
  })
  .post("/calendar/sync", async (c) => {
    const listener = allowed(c);
    await syncSoon(c.env, listener.id, Date.now());
    return answer(c, listener);
  })
  .post("/calendar/connect", async (c) => {
    const listener = allowed(c);
    await planOf(c, listener.id);
    const { provider } = await readJson(c);
    const found = providersOn(c.env).find((one) => one === provider) ?? fail(400, "That calendar can't be connected.");
    return c.json({ url: await signInPage(c.env, found, await stateFor(c, listener.id, found, Date.now() + SIGN_IN_MS)) });
  })
  .get("/calendar/back", async (c) => {
    const listener = c.get("listener");
    const [state = "", code] = [c.req.query("state"), c.req.query("code")];
    const [provider = "", until = ""] = state.split(".");
    const isTheirs = listener && Number(until) > Date.now() && state === (await stateFor(c, listener.id, provider, Number(until)));
    // Saying no, and a workplace that has to approve the app first, both come back without a code.
    if (!isTheirs || !code || !reaches(listener, brand.calendar.tier)) return c.redirect(`${PAGE}?connected=no`);
    try {
      await keepLink(c.env, listener.id, provider as CalendarProvider, await finishSignIn(c.env, provider as CalendarProvider, code, state), Date.now());
    } catch (error) {
      console.error(`Calendar not connected: ${(error as Error).message}`);
      return c.redirect(`${PAGE}?connected=no`);
    }
    return c.redirect(`${PAGE}?connected=yes`);
  })
  .get("/calendar/file", async (c) => {
    const { plan, changes } = await planOf(c, allowed(c).id);
    return c.body(calendarFile(c.env, plan, changes, Date.now()), 200, { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="prayer.ics"' });
  })
  // Open to people whose membership has ended too, so they can always take their calendar and place back.
  .delete("/calendar/link", async (c) => {
    const listener = readyListener(c);
    const isClear = await disconnect(c.env, listener.id, Date.now());
    return c.json({ isClear });
  })
  .delete("/calendar", async (c) => {
    const listener = readyListener(c);
    const isClear = await disconnect(c.env, listener.id, Date.now());
    await c.env.MAIN_DB.batch(["prayer_plans", "prayer_changes"].map((table) => c.env.MAIN_DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(listener.id)));
    return c.json({ isClear });
  });
