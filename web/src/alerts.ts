import { adhans } from "../../brand/adhans";
import { brand } from "../../brand/brand";
import { type Alerted, ALERTED, type Alerts, nextAlert, type Ring, RINGS } from "../../shared/prayer";
import type { PrayerAlerts } from "../../shared/types";
import { api } from "./api";
import { clock, rightNow } from "./clock";
import { pause } from "./player";
import { me, Store } from "./state";

// With the app closed, a notification comes, in the phone's own sound: web apps can't choose another. While the app is
// open it can do more, so this file plays the adhan, beeps or vibrates.

export const hasAlerts = brand.features.prayerAlerts && brand.features.prayerTimes;
/** What someone can choose. The adhan needs a recording. */
export const rings = RINGS.filter((ring) => ring !== "adhan" || adhans.length > 0);

/** Kept on this device too, so an open app rings on time without a connection. */
const KEY = "prayer-alerts";
const kept = localStorage.getItem(KEY);
export const alerts = new Store<Alerts | null>(kept ? (JSON.parse(kept) as Alerts) : null);

/** Saved, but silent since their membership ended. */
export const hasLeftover = new Store(false);

export function keepAlerts({ open, alerts: mine }: PrayerAlerts) {
  hasLeftover.set(!open && mine !== null);
  const ringing = open ? mine : null;
  if (ringing) localStorage.setItem(KEY, JSON.stringify(ringing));
  else localStorage.removeItem(KEY);
  alerts.set(ringing);
}

export async function refreshAlerts(): Promise<void> {
  if (!hasAlerts) return;
  keepAlerts(me.get()?.ready ? await api<PrayerAlerts>("/prayer-alerts") : { open: false, alerts: null });
}

/** The prayer that has just begun, on a card at the top of the screen until it is closed. */
export const calling = new Store<{ name: Alerted; at: number; hasAdhan: boolean; playing: boolean } | null>(null);

/** An alert later than this, such as after the phone was asleep, only shows. */
const LATE_MS = 2 * 60_000;
/** After this it doesn't even show. */
const OVER_MS = 30 * 60_000;
/** Longer waits are taken in steps, because a phone that sleeps loses count. */
const STEP_MS = 60_000;

const adhan = new Audio();
let held: { file: string; url: string } | null = null;
let sounds: AudioContext | null = null;

const fileFor = (name: Alerted, id: string): string | null => {
  const chosen = adhans.find((one) => one.id === id) ?? adhans[0];
  return chosen ? (name === "fajr" ? chosen.fajr : chosen.file) : null;
};

/** Fetched ahead of time, so it starts on the minute, and works without a connection. */
async function hold(file: string): Promise<string> {
  if (held?.file === file) return held.url;
  const response = await fetch(file);
  if (!response.ok) throw new Error(`The adhan didn't load: ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  if (held) URL.revokeObjectURL(held.url);
  held = { file, url };
  return url;
}

/** Three soft notes. */
export function beep() {
  sounds ??= new AudioContext();
  void sounds.resume();
  const start = sounds.currentTime + 0.05;
  for (const [i, pitch] of [659, 659, 880].entries()) {
    const [note, volume] = [sounds.createOscillator(), sounds.createGain()];
    const at = start + i * 0.45;
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.35, at + 0.03);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
    note.connect(volume).connect(sounds.destination);
    note.start(at);
    note.stop(at + 0.4);
  }
}
const vibrate = () => navigator.vibrate?.([400, 200, 400, 200, 400]);

const mark = (playing: boolean) => { const now = calling.get(); if (now && now.playing !== playing) calling.set({ ...now, playing }); };
adhan.addEventListener("ended", () => mark(false));
adhan.addEventListener("pause", () => mark(false));
adhan.addEventListener("playing", () => mark(true));

/** Resolves to false when the phone wouldn't play it without a tap. */
async function playFile(file: string): Promise<boolean> {
  try {
    const url = held?.file === file ? held.url : await hold(file);
    if (adhan.src !== url) adhan.src = url;
    adhan.currentTime = 0;
    await adhan.play();
    pause(); // The adhan is never mixed with an episode.
    return true;
  } catch (error) {
    if ((error as Error).name !== "AbortError") console.warn("The adhan didn't play:", error);
    return false;
  }
}
export const playAdhan = (name: Alerted) => { const file = fileFor(name, alerts.get()?.adhan ?? ""); return file ? playFile(file) : Promise.resolve(false); };
export const stopAdhan = () => adhan.pause();
export function close() {
  stopAdhan();
  calling.set(null);
}

/** Lets someone hear a choice as they make it. Call straight from the tap. */
export function sample(ring: Ring, id: string) {
  stopAdhan();
  if (ring === "beep") beep();
  else if (ring === "vibrate") vibrate();
  else if (ring === "adhan") {
    const file = fileFor("dhuhr", id);
    if (file) void playFile(file);
  }
}

let last = 0;
function ringNow(name: Alerted, at: number, ring: Ring) {
  if (at <= last) return; // The app's own clock and the notification both call this.
  last = at;
  const late = rightNow() - at;
  if (late > OVER_MS) return;
  const hasAdhan = ring === "adhan" && fileFor(name, alerts.get()?.adhan ?? "") !== null;
  calling.set({ name, at, hasAdhan, playing: false });
  if (late > LATE_MS || me.get()?.muted) return;
  // Only one window makes the sound.
  const once = (sound: () => unknown) => (navigator.locks ? void navigator.locks.request("prayer-alert", { ifAvailable: true }, async (lock) => { if (lock) { await sound(); await new Promise((done) => setTimeout(done, 5000)); } }) : void sound());
  const seen = document.visibilityState === "visible";
  if (hasAdhan) once(async () => { if (!(await playAdhan(name)) && seen) beep(); });
  // Out of sight, the notification has already made its sound.
  else if ((ring === "beep" || ring === "adhan") && seen) once(beep);
  else if (ring === "vibrate") vibrate();
}

let timer: ReturnType<typeof setTimeout> | undefined;
let due: { name: Alerted; at: number } | null = null;
function wait() {
  clearTimeout(timer);
  const mine = alerts.get();
  due = mine && nextAlert(mine, rightNow());
  if (!mine || !due) return;
  const file = mine.rings[due.name] === "adhan" ? fileFor(due.name, mine.adhan) : null;
  if (file && due.at - rightNow() < 30 * 60_000) hold(file).catch((error) => console.warn("The adhan isn't ready yet:", error));
  const tick = () => {
    if (!due) return;
    const left = due.at - rightNow();
    if (left > 0) timer = setTimeout(left > STEP_MS ? wait : tick, Math.min(left, STEP_MS));
    else {
      ringNow(due.name, due.at, mine.rings[due.name]);
      wait();
    }
  };
  tick();
}

const nameOf = (prayer: string | null) => ALERTED.find((one) => one === prayer);

/** A notification that arrived while the app is open. The address is the one it opens. */
export function arrived(address: string) {
  const { searchParams } = new URL(address, location.origin);
  const [name, at] = [nameOf(searchParams.get("alert")), Number(searchParams.get("at"))];
  if (name && at) ringNow(name, at, alerts.get()?.rings[name] ?? "muted");
}
/** A notification that was tapped. Its own button starts the adhan. A plain tap only shows the card, in case they don't want a sound just then. */
export function openedAlert(prayer: string, at: number, play: boolean) {
  const name = nameOf(prayer);
  if (!name || !(rightNow() - at < OVER_MS)) return;
  last = Math.max(last, at);
  const hasAdhan = (play || alerts.get()?.rings[name] === "adhan") && fileFor(name, alerts.get()?.adhan ?? "") !== null;
  if (calling.get()?.at !== at) calling.set({ name, at, hasAdhan, playing: false });
  if (play) void playAdhan(name);
}

export function startAlerts() {
  if (!hasAlerts) return;
  alerts.watch(wait);
  clock.watch(wait);
  wait();
  // iPhones allow sound later only if some was started from a tap.
  addEventListener("pointerup", () => { if (alerts.get()) { sounds ??= new AudioContext(); void sounds.resume(); } }, { passive: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && due) (due.at <= rightNow() ? ringLate() : wait()); });
}
function ringLate() {
  const mine = alerts.get();
  if (mine && due) ringNow(due.name, due.at, mine.rings[due.name]);
  wait();
}
