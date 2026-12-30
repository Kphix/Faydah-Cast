import { type Pairing, pairings } from "../../brand/fonts";
import { brand } from "../../brand/brand";
import { api } from "./api";
import { place, sunIsUp } from "./dawn";
import { say } from "./say";
import { me, refreshMe, Store } from "./state";

/** `device` follows the phone's own light or dark setting. What people start with is `startingMode` in brand.ts. */
export const MODES = {
  device: [say`Same as my device`, say`Uses your phone's setting`],
  sun: [say`Automatic`, say`Day until sunset, then night`],
  day: [say`Day`, say`Light`],
  night: [say`Night`, say`Dark`],
  read: [say`Reading`, say`Warm page, larger words`],
};
export type Mode = keyof typeof MODES;
export type Shown = "day" | "night" | "read";

const DAY_MS = 86_400_000;
const isMode = (value: string | null): value is Mode => value !== null && value in MODES;
const kept = localStorage.getItem("mode");
/** Kept on this device, because a phone in bed and a computer at work can want different things. */
export const mode = new Store<Mode>(isMode(kept) ? kept : brand.startingMode);
/** Whether the sun is up where the listener is. null until it is worked out. */
const daylight = new Store<boolean | null>(null);
const deviceIsDark = matchMedia("(prefers-color-scheme: dark)");

function shown(): Shown {
  const choice = mode.get();
  if (choice === "device") return deviceIsDark.matches ? "night" : "day";
  if (choice === "sun") return (daylight.get() ?? !deviceIsDark.matches) ? "day" : "night";
  return choice;
}

const statusBar = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((tag) => ({ tag, usual: tag.content }));

export function applyLook() {
  const following = mode.get() === "device" && document.documentElement.dataset.kids === undefined;
  const root = document.documentElement.dataset;
  root.mode = root.kids === undefined ? shown() : "night"; // Kids stories is always dark and calm.
  // The strip around the phone's clock should match the page.
  for (const { tag, usual } of statusBar) tag.content = following ? usual : getComputedStyle(document.body).backgroundColor;
}

export function setMode(choice: Mode) {
  localStorage.setItem("mode", choice);
  mode.set(choice);
  applyLook();
}

async function checkSun() {
  const up = sunIsUp(new Date(), await place());
  if (up === daylight.get()) return;
  daylight.set(up);
  applyLook();
}

export function startLook() {
  applyLook();
  void useFonts(localStorage.getItem("font"));
  void checkSun();
  setInterval(() => void checkSun(), 5 * 60_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void checkSun(); });
  deviceIsDark.addEventListener("change", applyLook);
}

/** Which mode to offer, or null. It is only ever an offer: nothing changes until they tap Switch. */
export function suggestion(now: { mode: Mode; deviceDark: boolean; daylight: boolean | null; reflecting: boolean }): Shown | null {
  if (now.mode === "sun" || now.mode === "read") return null;
  if (now.reflecting) return "read";
  if (now.daylight === null) return null;
  const dark = now.mode === "night" || (now.mode === "device" && now.deviceDark);
  if (!now.daylight) return dark ? null : "night";
  // A phone that is set to dark in the daytime was set that way by its owner.
  return now.mode === "night" ? "day" : null;
}

const hiddenKey = (offer: Shown) => `not-now-${offer}`;
const dismissals = new Store(0);
export function notNow(offer: Shown) {
  localStorage.setItem(hiddenKey(offer), String(Date.now()));
  dismissals.set(dismissals.get() + 1);
}

export function useSuggestion(reflecting: boolean): Shown | null {
  dismissals.use();
  const offer = suggestion({ mode: mode.use(), deviceDark: deviceIsDark.matches, daylight: daylight.use(), reflecting });
  return offer && Date.now() - Number(localStorage.getItem(hiddenKey(offer))) > 7 * DAY_MS ? offer : null;
}

/** Fetches a pairing and puts it on. Anything unknown, or no longer theirs, goes back to the app's own fonts. */
async function useFonts(id: string | null) {
  const pairing: Pairing | undefined = pairings.find((one) => one.id === id);
  const { style } = document.documentElement;
  try {
    await pairing?.load();
  } catch (error) {
    return console.warn("Fonts not loaded:", error); // Most likely offline. The fonts already showing stay.
  }
  for (const part of ["display", "body"] as const) {
    if (pairing) style.setProperty(`--${part}`, `"Amiri", "${pairing[part]}", system-ui, sans-serif`);
    else style.removeProperty(`--${part}`);
  }
}

/** The account decides the fonts. This device remembers them only so the next visit opens with them on. */
me.watch(() => {
  const who = me.get();
  if (who === undefined || (who?.font ?? null) === localStorage.getItem("font")) return;
  if (who?.font) localStorage.setItem("font", who.font);
  else localStorage.removeItem("font");
  void useFonts(who?.font ?? null);
});

export async function setFonts(id: string | null) {
  await api("/me/font", { method: "PUT", body: { font: id } });
  await refreshMe();
}
