import { say } from "./say";

/** What phones report as they turn. Only iPhones have the first field. */
type Turn = DeviceOrientationEvent & { webkitCompassHeading?: number };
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
export async function startCompass(onHeading: (degrees: number) => void): Promise<() => void> {
  if (!("DeviceOrientationEvent" in window)) throw new Error(say`This device has no compass a web app can use.`);
  const { requestPermission } = DeviceOrientationEvent as unknown as Asks;
  if (requestPermission && (await requestPermission.call(DeviceOrientationEvent)) !== "granted") throw new Error(say`The compass wasn't allowed. Close the app fully, open it again and tap Allow.`);
  const kind = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
  const turned = (event: Event) => {
    const degrees = heading(event as Turn);
    if (degrees !== null) onHeading((degrees + screen.orientation.angle) % 360);
  };
  addEventListener(kind, turned);
  return () => removeEventListener(kind, turned);
}
