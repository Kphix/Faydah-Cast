import { brand } from "../brand/brand";
import { weekly } from "../brand/weekly";
import type { Bindings } from "./env";
import { DAY_MS } from "./util";

const LOOK_BACK_MS = 28 * DAY_MS;
/** Before someone has listened on this many days, their hours say too little. */
const ENOUGH_DAYS = 5;
const AT_ONCE = 50;

const isQuiet = (hour: number) => {
  const { from, until } = brand.quietHours;
  return from > until ? hour >= from || hour < until : hour >= from && hour < until;
};
/** The nearest hour a phone may ring. */
export function allowedHour(hour: number): number {
  for (let away = 0; away < 24; away++) for (const near of [hour - away, hour + away]) if (!isQuiet((near + 24) % 24)) return (near + 24) % 24;
  return hour;
}

/** The hour someone listens in on the most different days, or null while there is too little to go by. */
export function usualHour(startedAt: number[], timeZone: string): number | null {
  const clock = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const days = new Set<string>();
  const hours = new Map<number, Set<string>>();
  for (const at of startedAt) {
    const parts = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, value]));
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    days.add(day);
    const hour = Number(parts.hour);
    hours.set(hour, (hours.get(hour) ?? new Set()).add(day));
  }
  if (days.size < ENOUGH_DAYS) return null;
  // Of two equally usual hours, the later one, when more people are done with work.
  return [...hours].sort(([a, one], [b, other]) => other.size - one.size || b - a)[0]![0];
}

/** Works out the hour again for everyone who asked for it, or for one person. Only the hour is kept. */
export async function pickGoodHours(env: Bindings, now: number, userId?: string): Promise<void> {
  const { results: people } = await env.MAIN_DB.prepare(
    `SELECT f.user_id, (SELECT time_zone FROM push_subscriptions p WHERE p.user_id = f.user_id ORDER BY created_at DESC LIMIT 1) AS time_zone
     FROM profiles f WHERE f.good_time_since IS NOT NULL AND (?1 IS NULL OR f.user_id = ?1)`,
  ).bind(userId ?? null).all<{ user_id: string; time_zone: string | null }>();
  for (let from = 0; from < people.length; from += AT_ONCE) {
    const some = people.slice(from, from + AT_ONCE).filter(({ time_zone }) => time_zone !== null);
    if (some.length === 0) continue;
    const { results: plays } = await env.LISTENING_DB.prepare("SELECT user_id, started_at FROM play_events WHERE user_id IN (SELECT value FROM json_each(?)) AND started_at > ?")
      .bind(JSON.stringify(some.map(({ user_id }) => user_id)), now - LOOK_BACK_MS).all<{ user_id: string; started_at: number }>();
    await env.MAIN_DB.batch(some.map(({ user_id, time_zone }) => {
      const hour = usualHour(plays.filter((one) => one.user_id === user_id).map(({ started_at }) => started_at), time_zone!);
      // Checked again as it is saved, in case they switched it off a moment ago.
      return env.MAIN_DB.prepare("UPDATE profiles SET good_hour = ? WHERE user_id = ? AND good_time_since IS NOT NULL").bind(hour === null ? null : allowedHour(hour), user_id);
    }));
  }
}

/** The hour a person's phone hears from us, as SQL on a profile called f. */
export const HOUR_FOR = `COALESCE(f.good_hour, ${weekly.hour})`;
