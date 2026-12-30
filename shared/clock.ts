// What clocks on the wall show. Places change their clock rules with little notice, as Alberta did in 2026, and a phone
// without the update then shows an hour that is wrong. The server's rules are kept up to date, so the app asks it.

/** How far a place's clocks are from UTC: from each moment on, this many minutes. */
export interface Offsets { zone: string; steps: { from: number; minutes: number }[]; until: number }
/** What the server answers. */
export interface ServerClock extends Offsets { now: number }

const MINUTE = 60_000;
const DAY = 86_400_000;

const clocks = new Map<string, Intl.DateTimeFormat>();
function clockIn(timeZone: string): Intl.DateTimeFormat {
  let clock = clocks.get(timeZone);
  if (!clock) clocks.set(timeZone, clock = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }));
  return clock;
}
/** What this device's own rules say a clock there shows, written as if that clock were in UTC. */
export function ownWall(at: number, timeZone: string): number {
  const part = Object.fromEntries(clockIn(timeZone).formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year!, part.month! - 1, part.day, part.hour, part.minute);
}
const ownOffset = (at: number, timeZone: string) => Math.round((ownWall(at, timeZone) - Math.floor(at / MINUTE) * MINUTE) / MINUTE);

let trusted: Offsets | null = null;
/** From here on, these are used for that place in place of the device's own rules. */
export function trust(offsets: Offsets | null) {
  trusted = offsets;
}
function trustedOffset(at: number, timeZone: string): number | null {
  if (trusted?.zone !== timeZone || at >= trusted.until) return null;
  return trusted.steps.findLast(({ from }) => from <= at)?.minutes ?? null;
}

/** What a clock on the wall shows, written as if that clock were in UTC. */
export function wall(at: number, timeZone: string): number {
  const minutes = trustedOffset(at, timeZone);
  return minutes === null ? ownWall(at, timeZone) : (Math.floor(at / MINUTE) + minutes) * MINUTE;
}
/** Whether this device's own rules for a place are wrong at that moment. */
export function isOutdated(at: number, timeZone: string): boolean {
  const minutes = trustedOffset(at, timeZone);
  return minutes !== null && minutes !== ownOffset(at, timeZone);
}

/** The coming year's offsets in a place, looked at a week apart, and closer where they change. */
export function offsetsFrom(now: number, zone: string): Offsets {
  const from = Math.floor(now / MINUTE) * MINUTE - 7 * DAY;
  const until = from + 380 * DAY;
  const steps = [{ from, minutes: ownOffset(from, zone) }];
  for (let at = from; at < until; at += 7 * DAY) {
    let [before, after] = [at, at + 7 * DAY];
    const minutes = ownOffset(after, zone);
    if (minutes === steps.at(-1)!.minutes) continue;
    while (after - before > MINUTE) {
      const middle = before + Math.floor((after - before) / 2 / MINUTE) * MINUTE;
      if (ownOffset(middle, zone) === minutes) after = middle;
      else before = middle;
    }
    steps.push({ from: after, minutes });
  }
  return { zone, steps, until };
}
