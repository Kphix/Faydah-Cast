import { say } from "./say";
import { alphaCorrection, between, type Sight, sightFrom, type Turned } from "./sight";

/** What phones report as they turn. Only iPhones have these two extra fields. */
type Turn = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };
type Asks = { requestPermission?: () => Promise<"granted" | "denied"> };

/** Which way the top of the phone points, in degrees clockwise from magnetic north, or null if this isn't a compass reading. */
export function heading({ webkitCompassHeading, absolute, alpha }: Pick<Turn, "webkitCompassHeading" | "absolute" | "alpha">): number | null {
  if (typeof webkitCompassHeading === "number") return webkitCompassHeading >= 0 ? webkitCompassHeading : null;
  // Other phones turn the other way, and only an absolute reading is measured from north.
  return absolute && alpha !== null ? (360 - alpha) % 360 : null;
}

/** How far magnetic north is from true north here. In parts of Canada it is over 15 degrees, which would spoil the direction. */
export async function northOffset(latitude: number, longitude: number): Promise<number> {
  try {
    const { default: geomagnetism } = await import("geomagnetism");
    return geomagnetism.model().point([latitude, longitude]).decl;
  } catch (error) {
    console.warn("Compass not corrected:", error);
    return 0;
  }
}

/** Call straight from a tap, because iPhones ask for permission. Returns a way to stop. */
async function listen(onTurn: (turn: Turn) => void): Promise<() => void> {
  if (!("DeviceOrientationEvent" in window)) throw new Error(say`This device has no compass a web app can use.`);
  const { requestPermission } = DeviceOrientationEvent as unknown as Asks;
  if (requestPermission && (await requestPermission.call(DeviceOrientationEvent)) !== "granted") throw new Error(say`The compass wasn't allowed. Close the app fully, open it again and tap Allow.`);
  const kind = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
  const turned = (event: Event) => onTurn(event as Turn);
  addEventListener(kind, turned);
  return () => removeEventListener(kind, turned);
}

/** For a phone held flat: which way the top of the screen points. */
export const startCompass = (onHeading: (degrees: number) => void) => listen((turn) => {
  const degrees = heading(turn);
  if (degrees !== null) onHeading((degrees + screen.orientation.angle) % 360);
});

/** Turns each reading into angles counted from magnetic north, or null while an iPhone hasn't been leaned back far enough to learn where north is. */
export function northFinder(): (turn: Pick<Turn, "webkitCompassHeading" | "webkitCompassAccuracy" | "absolute" | "alpha" | "beta" | "gamma">) => Turned | null | undefined {
  let correction: number | null = null;
  let readings = 0;
  return ({ webkitCompassHeading: topEdge, webkitCompassAccuracy: accuracy, absolute, alpha, beta, gamma }) => {
    if (alpha === null || beta === null || gamma === null) return undefined;
    if (typeof topEdge !== "number") return absolute ? { alpha, beta, gamma } : undefined;
    const found = topEdge < 0 || (accuracy ?? 0) < 0 ? null : alphaCorrection({ alpha, beta, gamma }, topEdge);
    // An average that keeps following, so a compass that settles late still puts the direction right.
    if (found !== null) correction = correction === null ? found : correction + between(correction, found) * Math.max(1 / ++readings, 0.04);
    return correction === null ? null : { alpha: alpha + correction, beta, gamma };
  };
}

/** For a phone held up: which way its camera looks, whatever way the phone leans. Null means an iPhone must be leaned back first. */
export function startSight(onSight: (sight: Sight | null) => void): Promise<() => void> {
  const find = northFinder();
  return listen((turn) => {
    const turned = find(turn);
    if (turned !== undefined) onSight(turned && sightFrom(turned, screen.orientation.angle));
  });
}
