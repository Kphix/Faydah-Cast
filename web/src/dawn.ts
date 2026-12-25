import type { TimeOfDay } from "../../brand/greetings";

const DAY_MS = 86_400_000;
const RADIANS = Math.PI / 180;
/** How far the sun is below the horizon at first light, and as it rises. */
const FIRST_LIGHT = -18;
const SUNRISE = -0.833;

/** Milliseconds between the sun reaching this height and local noon, or null if it never does that day. */
function beforeNoon(height: number, latitude: number, declination: number): number | null {
  const cos = (Math.sin(height * RADIANS) - Math.sin(latitude * RADIANS) * Math.sin(declination)) / (Math.cos(latitude * RADIANS) * Math.cos(declination));
  return Math.abs(cos) > 1 ? null : (Math.acos(cos) / RADIANS / 360) * DAY_MS;
}

interface SunTimes { firstLight: number; sunrise: number; sunset: number }

/** The sun's times on the days around now, since the local day can differ from the UTC day. Empty in midnight sun or polar night. */
function sunTimes(now: number, [latitude, longitude]: [number, number]): SunTimes[] {
  const utcDay = Math.floor(now / DAY_MS);
  return [utcDay - 1, utcDay, utcDay + 1].flatMap((day) => {
    const date = new Date(day * DAY_MS);
    const turn = (2 * Math.PI * ((day * DAY_MS - Date.UTC(date.getUTCFullYear(), 0, 1)) / DAY_MS)) / 365.25;
    // Standard short formulas for the sun's height through the year and the drift of solar noon, in minutes.
    const declination = 0.006918 - 0.399912 * Math.cos(turn) + 0.070257 * Math.sin(turn) - 0.006758 * Math.cos(2 * turn) + 0.000907 * Math.sin(2 * turn);
    const drift = 229.18 * (0.000075 + 0.001868 * Math.cos(turn) - 0.032077 * Math.sin(turn) - 0.014615 * Math.cos(2 * turn) - 0.040849 * Math.sin(2 * turn));
    const noon = day * DAY_MS + DAY_MS / 2 - (longitude * 4 + drift) * 60_000;
    const rise = beforeNoon(SUNRISE, latitude, declination);
    if (rise === null) return [];
    // In a northern summer the sky never gets fully dark, so use the last seventh of the night, as many timetables do.
    const light = beforeNoon(FIRST_LIGHT, latitude, declination) ?? rise + (DAY_MS - 2 * rise) / 7;
    return [{ firstLight: noon - light, sunrise: noon - rise, sunset: noon + rise }];
  });
}

/**
 * Whether it is between first light and sunrise, near enough for a greeting. It is not a prayer
 * timetable: the place is only the main city of the phone's time zone.
 */
export function isDawn(now: number, where: [number, number]): boolean {
  return sunTimes(now, where).some((day) => now >= day.firstLight && now < day.sunrise);
}

/** Falls back to 7 in the morning to 7 at night where the place isn't known, or the sun doesn't rise and set. */
export function sunIsUp(now: Date, where: [number, number] | null): boolean {
  const days = where ? sunTimes(now.getTime(), where) : [];
  if (days.length === 0) return now.getHours() >= 7 && now.getHours() < 19;
  return days.some((day) => now.getTime() >= day.sunrise && now.getTime() < day.sunset);
}

/** The main city of the phone's time zone, so nobody is asked for their location. */
export async function place(): Promise<[number, number] | null> {
  try {
    const { default: zones } = await import("./zones.json");
    return (zones as unknown as Record<string, [number, number]>)[Intl.DateTimeFormat().resolvedOptions().timeZone] ?? null;
  } catch {
    return null; // Most likely offline.
  }
}

/** `place` is null when the phone's time zone isn't known, and then dawn is taken as 4 to 7 in the morning. */
export function timeOfDay(now: Date, place: [number, number] | null): TimeOfDay {
  const hour = now.getHours();
  if (place ? isDawn(now.getTime(), place) : hour >= 4 && hour < 7) return "dawn";
  if (hour < 4 || hour >= 21) return "night";
  if (hour < 12) return "morning";
  return hour < 17 ? "afternoon" : "evening";
}
