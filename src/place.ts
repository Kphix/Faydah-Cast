import { daily } from "../brand/daily";
import type { Choice, Method, Place } from "../shared/prayer";
import { fail, text, timeZone } from "./util";

/** About 10 km. The times change by less than a minute within that, and it says less about where someone lives. */
function degrees(value: unknown, most: number): number {
  if (typeof value !== "number" || !(Math.abs(value) <= most)) fail(400, "That place was not understood.");
  return Math.round(value * 10) / 10;
}

/** Where someone is and how they work out their prayer times, as the app sends it. */
export function readPlace(body: Record<string, unknown>): Place & Choice & { where: string; timeZone: string } {
  if (!Object.hasOwn(daily.prayer.methods, String(body.method)) || typeof body.laterAsr !== "boolean") fail(400, "That request was not understood.");
  return {
    latitude: degrees(body.latitude, 90), longitude: degrees(body.longitude, 180), where: text(body.where, "Place", 100), timeZone: timeZone(body.timeZone),
    method: body.method as Method, laterAsr: body.laterAsr,
  };
}
