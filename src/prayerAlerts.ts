import { brand } from "../brand/brand";
import { daily } from "../brand/daily";
import { type Alerted, type Alerts, nextAlert } from "../shared/prayer";
import { reachesNow } from "./access";
import type { Bindings } from "./env";
import { type Phone, sendTo } from "./push";
import { DAY_MS } from "./util";

const PHONES = 2;
/** Later than this and it would only confuse, so that prayer is skipped. Phones that are off give up on it then too. */
const TOO_LATE_MS = 15 * 60_000;

export async function readAlerts(env: Bindings, userId: string): Promise<Alerts | null> {
  const row = await env.MAIN_DB.prepare("SELECT settings FROM prayer_alerts WHERE user_id = ?").bind(userId).first<{ settings: string }>();
  return row && (JSON.parse(row.settings) as Alerts);
}

/** What comes next, as the two columns hold it. Where there is nothing to work out, it looks again tomorrow. */
function upcoming(alerts: Alerts, now: number): [Alerted | null, number] {
  const next = nextAlert(alerts, now);
  return next ? [next.name, next.at] : [null, now + DAY_MS];
}

export const saveAlerts = (env: Bindings, userId: string, alerts: Alerts, now: number) =>
  env.MAIN_DB.prepare("INSERT INTO prayer_alerts (user_id, settings, next_prayer, next_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (user_id) DO UPDATE SET settings = ?2, next_prayer = ?3, next_at = ?4")
    .bind(userId, JSON.stringify(alerts), ...upcoming(alerts, now)).run();

/** Sends the alerts for prayers that have just begun. Returns how many phones it used of the number it may. */
export async function sendPrayerAlerts(env: Bindings, now: number, most: number): Promise<number> {
  if (!brand.features.prayerAlerts || !brand.features.prayerTimes) return 0;
  const db = env.MAIN_DB;
  const { results: due } = await db.prepare(
    "SELECT a.* FROM prayer_alerts a WHERE a.next_at <= ? AND EXISTS (SELECT 1 FROM ringing_phones p WHERE p.user_id = a.user_id) ORDER BY a.next_at LIMIT ?",
  ).bind(now, Math.floor(most / PHONES)).all<{ user_id: string; settings: string; next_prayer: Alerted | null; next_at: number }>();
  const used = await Promise.all(due.map(async ({ user_id, settings, next_prayer, next_at }) => {
    const alerts = JSON.parse(settings) as Alerts;
    // Moved on first, so two runs can't both send it.
    const { meta } = await db.prepare("UPDATE prayer_alerts SET next_prayer = ?, next_at = ? WHERE user_id = ? AND next_at = ? AND settings = ?").bind(...upcoming(alerts, now), user_id, next_at, settings).run();
    if (meta.changes === 0 || next_prayer === null || now - next_at > TOO_LATE_MS) return 0;
    if (!(await reachesNow(env, user_id, brand.prayerAlerts.tier, now))) return 0;
    const { results: phones } = await db.prepare("SELECT endpoint, p256dh, auth FROM ringing_phones WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(user_id, PHONES).all<Phone>();
    const ring = alerts.rings[next_prayer];
    const clock = new Date(next_at).toLocaleTimeString("en-US", { timeZone: alerts.timeZone, hour: "numeric", minute: "2-digit" });
    const notice = {
      title: daily.alerts.title(daily.prayer.names[next_prayer]), body: clock, path: `/daily/prayer?alert=${next_prayer}&at=${next_at}`,
      // One takes the place of the last, so they don't pile up.
      tag: "prayer", silent: ring === "muted", ring,
    };
    await Promise.all(phones.map((phone) => sendTo(env, phone, notice, now, Math.ceil((next_at + TOO_LATE_MS - now) / 1000))));
    return phones.length;
  }));
  return used.reduce((sum, n) => sum + n, 0);
}
