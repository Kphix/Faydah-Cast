// The sums behind the Qiblah camera: which way the phone's camera looks, and where a direction falls on the screen.

/** Compass directions in the room: east, north, up. On the screen: right, up, towards the viewer. */
export type Vector = [number, number, number];
/** The room directions of the screen's right, its top, and straight out of it towards the viewer. */
export interface Sight { right: Vector; up: Vector; out: Vector }
export interface Turned { alpha: number; beta: number; gamma: number }

const RAD = Math.PI / 180;
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: Vector, b: Vector, by: number): Vector => [a[0] + (b[0] - a[0]) * by, a[1] + (b[1] - a[1]) * by, a[2] + (b[2] - a[2]) * by];
const unit = (a: Vector): Vector => { const size = Math.hypot(...a) || 1; return [a[0] / size, a[1] / size, a[2] / size]; };
/** From -180 to 180: how far to turn from one bearing to another. Right is above zero. */
export const between = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/** The browser's three angles as directions in the room (W3C Device Orientation: about z, then x, then y). `screen` is how far the picture is turned on the phone. */
export function sightFrom({ alpha, beta, gamma }: Turned, screen = 0): Sight {
  const [ca, sa, cb, sb, cg, sg] = [Math.cos(alpha * RAD), Math.sin(alpha * RAD), Math.cos(beta * RAD), Math.sin(beta * RAD), Math.cos(gamma * RAD), Math.sin(gamma * RAD)];
  const x: Vector = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const y: Vector = [-sa * cb, ca * cb, sb];
  const out: Vector = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  const [c, s] = [Math.cos(screen * RAD), Math.sin(screen * RAD)];
  return { right: [x[0] * c - y[0] * s, x[1] * c - y[1] * s, x[2] * c - y[2] * s], up: [x[0] * s + y[0] * c, x[1] * s + y[1] * c, x[2] * s + y[2] * c], out };
}

/** The bearing the camera looks along, and how far above the horizon, in degrees. */
export function looking({ out }: Sight): { bearing: number; height: number } {
  return { bearing: (Math.atan2(-out[0], -out[1]) / RAD + 360) % 360, height: Math.asin(Math.max(-1, Math.min(1, -out[2]))) / RAD };
}

/**
 * iPhones count `alpha` from wherever the phone pointed at first, and give the bearing of the phone's top edge apart.
 * This is what to add to `alpha` so that it counts from north. The top edge has no useful bearing once the phone stands
 * upright, so then the answer is null and the last one still holds.
 */
export function alphaCorrection(turned: Turned, topEdge: number): number | null {
  const { up, out } = sightFrom(turned);
  if (out[2] < 0.34) return null; // Leaning back less than about 20 degrees.
  const measured = Math.atan2(up[0], up[1]) / RAD;
  return between(topEdge, measured);
}

/** Eases towards the newest reading, because compasses shake. */
export function ease(from: Sight, to: Sight, by: number): Sight {
  const out = unit(mix(from.out, to.out, by));
  const roughly = mix(from.up, to.up, by);
  const lean = dot(roughly, out);
  const up = unit([roughly[0] - out[0] * lean, roughly[1] - out[1] * lean, roughly[2] - out[2] * lean]);
  return { up, out, right: [up[1] * out[2] - up[2] * out[1], up[2] * out[0] - up[0] * out[2], up[0] * out[1] - up[1] * out[0]] };
}

/** Where something in the room falls on the screen, from its middle, with y downwards. Null when it is behind the camera. `zoom` is the camera's focal length in screen pixels. */
export function onScreen(sight: Sight, place: Vector, zoom: number): [x: number, y: number] | null {
  const away = -dot(place, sight.out);
  if (away < 0.05) return null;
  return [(dot(place, sight.right) / away) * zoom, (-dot(place, sight.up) / away) * zoom];
}

/** A place on the ground or in the air: so far along a bearing, so far to its right, and so high above the eyes. */
export function along(bearing: number, far: number, aside = 0, high = 0): Vector {
  const [s, c] = [Math.sin(bearing * RAD), Math.cos(bearing * RAD)];
  return [s * far + c * aside, c * far - s * aside, high];
}

const KAABA = { latitude: 21.4225, longitude: 39.8262 };
/** Kilometres over the ground to the Kaaba. */
export function toKaaba({ latitude, longitude }: { latitude: number; longitude: number }): number {
  const half = (degrees: number) => Math.sin((degrees * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(half(KAABA.latitude - latitude) + Math.cos(latitude * RAD) * Math.cos(KAABA.latitude * RAD) * half(KAABA.longitude - longitude)));
}
