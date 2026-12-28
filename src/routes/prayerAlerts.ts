import { Hono } from "hono";
import { brand } from "../../brand/brand";
import { ALERTED, type Alerts, type Ring, RINGS } from "../../shared/prayer";
import type { PrayerAlerts } from "../../shared/types";
import { reaches } from "../access";
import { readyListener } from "../auth";
import type { AppEnv } from "../env";
import { readPlace } from "../place";
import { readAlerts, saveAlerts } from "../prayerAlerts";
import { fail, readJson, text } from "../util";

export const prayerAlerts = new Hono<AppEnv>()
  .get("/prayer-alerts", async (c) => {
    const listener = readyListener(c);
    // What someone set up stays visible after their membership ends, so they can delete it.
    return c.json<PrayerAlerts>({ open: reaches(listener, brand.prayerAlerts.tier), alerts: await readAlerts(c.env, listener.id) });
  })
  .put("/prayer-alerts", async (c) => {
    const listener = readyListener(c);
    if (!reaches(listener, brand.prayerAlerts.tier)) fail(402, "Adhan alerts are for members.");
    const body = await readJson(c);
    const given = (body.rings ?? {}) as Record<string, unknown>;
    const rings = Object.fromEntries(ALERTED.map((name) => [name, RINGS.find((ring) => ring === given[name]) ?? fail(400, "That request was not understood.")])) as Record<string, Ring>;
    if (Object.values(rings).every((ring) => ring === "off")) fail(400, "Choose at least one prayer.");
    const alerts: Alerts = { ...readPlace(body), adhan: text(body.adhan, "Adhan", 40, false), rings: rings as Alerts["rings"] };
    await saveAlerts(c.env, listener.id, alerts, Date.now());
    return c.json<PrayerAlerts>({ open: true, alerts });
  })
  // Open to people whose membership has ended too, so they can always take their place back.
  .delete("/prayer-alerts", async (c) => {
    const listener = readyListener(c);
    await c.env.MAIN_DB.prepare("DELETE FROM prayer_alerts WHERE user_id = ?").bind(listener.id).run();
    return c.json<PrayerAlerts>({ open: reaches(listener, brand.prayerAlerts.tier), alerts: null });
  });
