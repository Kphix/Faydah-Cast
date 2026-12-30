import { brand } from "../../brand/brand";
import { isOutdated, type Offsets, type ServerClock, trust, wall } from "../../shared/clock";
import { api } from "./api";
import { clockTime } from "./format";
import { Store } from "./state";
import { deviceZone, where } from "./where";

// Prayer times can't trust the phone. One without updates shows Alberta an hour early, and someone who moves its clock
// by hand to make up for that shifts every moment it works out. So both are checked against the server.

/** `ahead` is how far the phone's clock runs before the server's. */
interface Kept { offsets: Offsets; ahead: number }

const KEY = "clock";
const MINUTE = 60_000;
/** A difference below this is only the wait for the answer. */
const CLOSE_MS = 30_000;
const SLOW_MS = 10_000;
/** Someone would notice a clock this wrong. */
const WRONG_MS = 5 * MINUTE;
const CHECK_AGAIN_MS = 30 * MINUTE;

function read(): Kept | null {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
  if (kept?.offsets.zone !== deviceZone()) return null;
  trust(kept.offsets);
  // Without a connection, a clock moved by hand is only assumed to be moved still while the phone's rules are still wrong.
  return isOutdated(Date.now() - kept.ahead, kept.offsets.zone) ? kept : { ...kept, ahead: 0 };
}
export const clock = new Store<Kept | null>(read());

/** The moment it really is. */
export const rightNow = () => Date.now() - (clock.get()?.ahead ?? 0);
/** A prayer's time on a clock that is right, even where the phone's isn't. */
export const prayerTime = (at: number, timeZone = deviceZone()) => clockTime(new Date(wall(at, timeZone)), "UTC");
/** Whether the phone's own clock would mislead someone. */
export const isWrong = () => Math.abs(clock.get()?.ahead ?? 0) >= WRONG_MS || isOutdated(rightNow(), deviceZone());

/** When it was last checked, on the phone's clock, and on a counter that moving the clock doesn't change. */
let checked: { at: number; count: number } | null = null;
async function check(): Promise<void> {
  if (!where.get()) return; // Only for those who use prayer times, as the privacy notice says.
  const [sent, count] = [Date.now(), performance.now()];
  if (checked && sent - checked.at < CHECK_AGAIN_MS && Math.abs(sent - checked.at - (count - checked.count)) < CLOSE_MS) return;
  checked = { at: sent, count };
  const zone = deviceZone();
  try {
    const { now, ...offsets } = await api<ServerClock>(`/clock?zone=${encodeURIComponent(zone)}`);
    const wait = performance.now() - count;
    const ahead = sent + wait / 2 - now;
    // A slow answer can't tell the time well, so what was known before stays.
    const kept = { offsets, ahead: wait > SLOW_MS ? clock.get()?.ahead ?? 0 : Math.abs(ahead) < CLOSE_MS ? 0 : Math.round(ahead) };
    trust(offsets);
    localStorage.setItem(KEY, JSON.stringify(kept));
    clock.set(kept);
  } catch {
    checked = null; // Most likely offline. It is tried again when the app is next looked at.
  }
}

export function startClock() {
  if (!brand.features.prayerTimes) return;
  void check();
  where.watch(() => void check());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
  addEventListener("online", () => void check());
}
