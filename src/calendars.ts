import { brand } from "../brand/brand";
import { daily } from "../brand/daily";
import { addDays, type Block, blocksFor, type Change, dayOf, DAYS_AHEAD, fit, minuteOf, type Plan, type Slot, SLOTS, windowsOn } from "../shared/prayer";
import type { CalendarProvider, PrayerCalendar } from "../shared/types";
import { reaches, reachesNow } from "./access";
import { CalendarError, type CalendarEvent, type Edit, giveBack, lock, openCalendar, providersOn, unlock } from "./calendarServices";
import type { Bindings, Listener } from "./env";
import { DAY_MS } from "./util";

const HOUR_MS = 3_600_000;
const BUSY_MS = 2 * 60_000;
const SHORTEST = 5;
const LONGEST = 180;

interface LinkRow { user_id: string; provider: CalendarProvider; account: string; token: string; synced_at: number | null; due_at: number; problem: "reconnect" | "later" | null }
interface BlockRow { day: string; slot: Slot; event_id: string; starts_at: number; ends_at: number; title: string; note: string }

export async function readPlan(db: D1Database, userId: string): Promise<{ plan: Plan; changes: Change[]; changedAt: Map<string, number> } | null> {
  const [plans, changes] = await db.batch([
    db.prepare("SELECT plan FROM prayer_plans WHERE user_id = ?").bind(userId),
    db.prepare("SELECT day, slot, starts_at AS startsAt, length, updated_at AS at FROM prayer_changes WHERE user_id = ?").bind(userId),
  ]);
  const row = plans!.results[0] as { plan: string } | undefined;
  if (!row) return null;
  const rows = changes!.results as (Change & { at: number })[];
  return { plan: JSON.parse(row.plan) as Plan, changes: rows, changedAt: new Map(rows.map(({ day, slot, at }) => [`${day}.${slot}`, at])) };
}

export const saveChange = (db: D1Database, userId: string, { day, slot, startsAt, length }: Change, now: number) =>
  db.prepare(
    "INSERT INTO prayer_changes (user_id, day, slot, starts_at, length, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (user_id, day, slot) DO UPDATE SET starts_at = ?4, length = ?5, updated_at = ?6",
  ).bind(userId, day, slot, startsAt, length, now);

/** Everything the listener's page shows. */
export async function calendarFor(env: Bindings, listener: Listener, now: number): Promise<PrayerCalendar> {
  const [mine, link] = await Promise.all([
    readPlan(env.MAIN_DB, listener.id),
    env.MAIN_DB.prepare("SELECT provider, account, synced_at, due_at, problem FROM calendar_links WHERE user_id = ?").bind(listener.id).first<LinkRow>(),
  ]);
  const open = reaches(listener, brand.calendar.tier);
  return {
    // What someone set up stays visible after their membership ends, so they can delete it.
    open, providers: open ? providersOn(env) : [], plan: mine?.plan ?? null,
    blocks: mine && open ? blocksFor(mine.plan, mine.changes, dayOf(now, mine.plan.timeZone), DAYS_AHEAD) : [],
    link: link && { provider: link.provider, account: link.account, syncedAt: link.synced_at, isWaiting: link.due_at <= now, problem: link.problem },
  };
}

/** What the block says in the calendar. Colleagues may see it, so it is in English like most work calendars. */
export function eventFor(plan: Plan, { slot, opens, closes, startsAt, endsAt }: Block): CalendarEvent {
  if (plan.shows === "busy") return { startsAt, endsAt, title: "Busy", note: "" };
  const clock = (at: number) => {
    const minute = minuteOf(at, plan.timeZone);
    return `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2, "0")} ${minute < 720 ? "AM" : "PM"}`;
  };
  return {
    startsAt, endsAt, title: `${slot === "jumuah" ? daily.calendar.jumuah : daily.prayer.names[slot]} prayer`,
    note: `The time for this prayer is ${clock(opens)} to ${clock(closes)} on this day. It can be moved within that time. Added by ${brand.name}.`,
  };
}

const later = (blocks: Block[], now: number) => blocks.filter(({ startsAt, isSkipped }) => startsAt > now && !isSkipped);
const keyOf = ({ day, slot }: { day: string; slot: Slot }) => `${day}.${slot}`;
const readKey = (key: string): { day: string; slot: Slot } | null => {
  const [, day, slot] = /^(\d{4}-\d\d-\d\d)\.(\w+)$/.exec(key) ?? [];
  return day && SLOTS.includes(slot as Slot) ? { day, slot: slot as Slot } : null;
};

/**
 * Brings someone's calendar in line with their plan. What they moved or deleted in the calendar itself is read first, and kept.
 * Returns false when another run is already doing it.
 */
export async function syncCalendar(env: Bindings, userId: string, now: number): Promise<boolean> {
  const db = env.MAIN_DB;
  const link = await db.prepare("UPDATE calendar_links SET busy_until = ? WHERE user_id = ? AND busy_until < ? RETURNING *").bind(now + BUSY_MS, userId, now).first<LinkRow>();
  if (!link) return false;
  // Only if nothing asked for another sync meanwhile. Otherwise that one still has to happen.
  const finish = (problem: LinkRow["problem"], dueAt: number, more: D1PreparedStatement[] = []) => db.batch([
    ...more,
    db.prepare("UPDATE calendar_links SET busy_until = 0, problem = ?1, due_at = CASE WHEN due_at = ?2 THEN ?3 ELSE due_at END, synced_at = CASE WHEN ?1 IS NULL THEN ?4 ELSE synced_at END WHERE user_id = ?5")
      .bind(problem, link.due_at, dueAt, now, userId),
  ]);
  try {
    const [mine, isOpen, kept] = await Promise.all([
      readPlan(db, userId), reachesNow(env, userId, brand.calendar.tier, now),
      db.prepare("SELECT * FROM calendar_blocks WHERE user_id = ?").bind(userId).all<BlockRow>(),
    ]);
    const old = await unlock(env, link.token);
    const calendar = await openCalendar(env, link.provider, old);
    // Saved at once: some services stop taking the old token as soon as they hand out a new one.
    if (calendar.token !== old) await db.prepare("UPDATE calendar_links SET token = ? WHERE user_id = ?").bind(await lock(env, calendar.token), userId).run();

    const found = await calendar.find(now - 2 * DAY_MS, now + (DAYS_AHEAD + 7) * DAY_MS);
    const byId = new Map(found.map((one) => [one.id, one]));
    const written = new Map(kept.results.map((row) => [keyOf(row), row]));
    const changes = new Map((mine?.changes ?? []).map((change) => [keyOf(change), change]));
    const work: D1PreparedStatement[] = [];

    for (const [key, row] of written) {
      if (row.starts_at <= now) continue;
      const there = byId.get(row.event_id);
      // A change made in the app since the last sync is newer than what the calendar shows.
      const isNewer = (mine?.changedAt.get(key) ?? 0) > (link.synced_at ?? 0);
      if (mine && !isNewer && (!there || there.startsAt !== row.starts_at || there.endsAt !== row.ends_at) && !(there && Number.isNaN(there.startsAt))) {
        const length = there ? Math.min(LONGEST, Math.max(SHORTEST, Math.round((there.endsAt - there.startsAt) / 60_000))) : mine.plan.prayers[row.slot].length;
        const window = windowsOn(mine.plan, row.day)?.[row.slot];
        const change: Change = { day: row.day, slot: row.slot, length, startsAt: there && window ? fit(window, there.startsAt, length).startsAt : null };
        changes.set(key, change);
        work.push(saveChange(db, userId, change, now));
      }
      if (!there) written.delete(key);
    }
    // Blocks of ours that weren't recorded, because an earlier run stopped half-way.
    for (const { id, key, startsAt, endsAt } of found) {
      const about = readKey(key);
      if (about && startsAt > now && !written.has(key) && !kept.results.some((row) => row.event_id === id)) written.set(key, { ...about, event_id: id, starts_at: startsAt, ends_at: endsAt, title: "", note: "" });
    }

    const today = mine ? dayOf(now, mine.plan.timeZone) : "";
    const blocks = mine && isOpen ? blocksFor(mine.plan, [...changes.values()], today, DAYS_AHEAD) : [];
    const wanted = new Map(later(blocks, now).map((block) => [keyOf(block), eventFor(mine!.plan, block)]));
    // A prayer that has already begun or passed today is left as it is.
    const over = new Set(blocks.filter(({ startsAt }) => startsAt <= now).map(keyOf));
    const edits: Edit[] = [];
    for (const [key, event] of wanted) {
      const row = written.get(key);
      const there = row && byId.get(row.event_id);
      if (!row || !there) edits.push({ do: "add", key, event });
      else if (there.startsAt !== event.startsAt || there.endsAt !== event.endsAt || row.title !== event.title || row.note !== event.note) edits.push({ do: "change", key, id: there.id, event });
    }
    for (const [key, row] of written) if (!wanted.has(key) && !over.has(key) && row.starts_at > now) edits.push({ do: "remove", key, id: row.event_id });

    const done = await calendar.edit(edits);
    edits.forEach((edit, i) => {
      if (done[i] === null) return;
      if (edit.do === "remove") written.delete(edit.key);
      else written.set(edit.key, { ...readKey(edit.key)!, event_id: done[i]!, starts_at: edit.event.startsAt, ends_at: edit.event.endsAt, title: edit.event.title, note: edit.event.note });
    });
    // An edit that failed keeps its old row. Marked as just what the calendar shows, or the next run would take it for the listener's own move.
    edits.forEach((edit, i) => {
      const [row, there] = [written.get(edit.key), edit.do === "add" ? undefined : byId.get(edit.id)];
      if (done[i] === null && row && there && !Number.isNaN(there.startsAt)) written.set(edit.key, { ...row, starts_at: there.startsAt, ends_at: there.endsAt });
    });
    const failed = done.includes(null);
    const yesterday = addDays(today || dayOf(now, "UTC"), -1);
    await finish(failed ? "later" : null, failed ? now + 5 * 60_000 : now + HOUR_MS, [
      ...work,
      db.prepare("DELETE FROM calendar_blocks WHERE user_id = ?").bind(userId),
      db.prepare(
        `INSERT INTO calendar_blocks (user_id, day, slot, event_id, starts_at, ends_at, title, note)
         SELECT ?, value ->> 'day', value ->> 'slot', value ->> 'event_id', value ->> 'starts_at', value ->> 'ends_at', value ->> 'title', value ->> 'note' FROM json_each(?)`,
      ).bind(userId, JSON.stringify([...written.values()].filter(({ day }) => day >= yesterday))),
      db.prepare("DELETE FROM prayer_changes WHERE user_id = ? AND day < ?").bind(userId, yesterday),
    ]);
  } catch (error) {
    console.error(`Calendar not synced: ${(error as Error).message}`);
    const needsSignIn = error instanceof CalendarError && error.needsSignIn;
    // Tried again once a day even then, in case the refusal was a mistake on their side.
    await finish(needsSignIn ? "reconnect" : "later", now + (needsSignIn ? DAY_MS : HOUR_MS / 4));
  }
  return true;
}

/** Asks for a sync, and does it now unless one is already running. The minute job picks up whatever is left. */
export async function syncSoon(env: Bindings, userId: string, now: number): Promise<void> {
  const { meta } = await env.MAIN_DB.prepare("UPDATE calendar_links SET due_at = ? WHERE user_id = ?").bind(now - 1, userId).run();
  if (meta.changes > 0) await syncCalendar(env, userId, now);
}

/** Keeps every connected calendar up to date, a few people a minute, whoever has waited longest first. */
export async function syncCalendars(env: Bindings, now: number): Promise<void> {
  const { results } = await env.MAIN_DB.prepare("SELECT user_id FROM calendar_links WHERE due_at <= ? AND busy_until < ? ORDER BY due_at LIMIT ?")
    .bind(now, now, Number(env.CALENDARS_PER_RUN)).all<{ user_id: string }>();
  for (const { user_id } of results) await syncCalendar(env, user_id, now);
}

/** Takes the coming blocks out of the calendar and forgets it. False when the calendar couldn't be reached, so they are still there. */
export async function disconnect(env: Bindings, userId: string, now: number): Promise<boolean> {
  const db = env.MAIN_DB;
  const link = await db.prepare("SELECT * FROM calendar_links WHERE user_id = ?").bind(userId).first<LinkRow>();
  if (!link) return true;
  let isClear = false;
  try {
    const calendar = await openCalendar(env, link.provider, await unlock(env, link.token));
    const found = await calendar.find(now, now + (DAYS_AHEAD + 7) * DAY_MS);
    const done = await calendar.edit(found.filter(({ startsAt }) => !(startsAt <= now)).map(({ id, key }) => ({ do: "remove", id, key })));
    isClear = !done.includes(null);
    await giveBack(env, link.provider, calendar.token);
  } catch (error) {
    console.error(`Calendar not cleared: ${(error as Error).message}`);
  }
  await db.batch([
    db.prepare("DELETE FROM calendar_links WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM calendar_blocks WHERE user_id = ?").bind(userId),
  ]);
  return isClear;
}

/** Keeps a new connection. Any other calendar is let go first. */
export async function keepLink(env: Bindings, userId: string, provider: CalendarProvider, { token, account }: { token: string; account: string }, now: number): Promise<void> {
  const db = env.MAIN_DB;
  const before = await db.prepare("SELECT provider, account FROM calendar_links WHERE user_id = ?").bind(userId).first<LinkRow>();
  if (before && (before.provider !== provider || before.account !== account)) await disconnect(env, userId, now);
  await db.batch([
    // Blocks already in this calendar are found again by the mark they carry.
    db.prepare("DELETE FROM calendar_blocks WHERE user_id = ?").bind(userId),
    db.prepare("INSERT OR REPLACE INTO calendar_links (user_id, provider, account, token, connected_at, due_at) VALUES (?, ?, ?, ?, ?, ?)").bind(userId, provider, account, await lock(env, token), now, now),
  ]);
}

const escaped = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
/** Calendar files allow 75 bytes a line. A longer line goes on after a space. */
function folded(line: string): string {
  const lines = [""];
  let bytes = 0;
  for (const char of line) {
    const size = new TextEncoder().encode(char).length;
    if (bytes + size > 74) { lines.push(" "); bytes = 1; }
    lines[lines.length - 1] += char;
    bytes += size;
  }
  return lines.join("\r\n");
}

/** The coming blocks as a file that Google, Outlook and Apple calendars can all add, for workplaces that don't allow connected apps. */
export function calendarFile(env: Bindings, plan: Plan, changes: Change[], now: number): string {
  const host = new URL(env.BASE_URL).host;
  const stamp = (at: number) => `${new Date(at).toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const events = later(blocksFor(plan, changes, dayOf(now, plan.timeZone), DAYS_AHEAD), now).flatMap((block) => {
    const { title, note, startsAt, endsAt } = eventFor(plan, block);
    return ["BEGIN:VEVENT", `UID:${keyOf(block)}@${host}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(startsAt)}`, `DTEND:${stamp(endsAt)}`, `SUMMARY:${escaped(title)}`,
      ...(note ? [`DESCRIPTION:${escaped(note)}`] : []), "TRANSP:OPAQUE", "X-MICROSOFT-CDO-BUSYSTATUS:BUSY", "END:VEVENT"];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${escaped(brand.name)}//Prayer//EN`, "METHOD:PUBLISH", ...events, "END:VCALENDAR", ""].map(folded).join("\r\n");
}
