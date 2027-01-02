import { brand } from "../../brand/brand";
import type { LiveNow, LivePageData, MyLiveMessage, ToListener } from "../../shared/types";
import { api } from "./api";
import { type Line, openLine } from "./line";
import { player, stop as stopEpisode } from "./player";
import { me, refreshMe, Store } from "./state";

/** When more than this is waiting to be heard, the sound runs a touch faster until it is close to live again. */
const TOO_FAR_BEHIND_SECONDS = 8;
const CLOSE_ENOUGH_SECONDS = 3;
const CATCH_UP_SPEED = 1.08;
const LONGEST_WAIT_MS = 10_000;

export interface LiveState {
  /** The class they are in, which stays after it ends so that the page can say so. */
  now: LiveNow | null;
  ended: boolean;
  /** They want to hear it. The sound itself can still be on its way. */
  on: boolean;
  sounding: boolean;
  muted: boolean;
  here: boolean;
  listening: number;
  mine: MyLiveMessage[];
}
const NOTHING: LiveState = { now: null, ended: false, on: false, sounding: false, muted: false, here: true, listening: 0, mine: [] };
export const live = new Store<LiveState>(NOTHING);
const update = (change: Partial<LiveState>) => live.set({ ...live.get(), ...change });
export const isLiveOn = () => live.get().on;

const audio = new Audio();
audio.preload = "none";
let line: Line | null = null;
let tries = 0;
let again: ReturnType<typeof setTimeout> | undefined;

/** Loads the class that is on and opens the line to it. Returns null when there isn't one they can join. */
export async function enter(): Promise<LiveNow | null> {
  const { live: now, mine } = await api<LivePageData>("/live");
  const who = me.get();
  if (who) me.set({ ...who, live: now });
  if (!now?.open) {
    if (live.get().now && !live.get().ended) finish();
    return now;
  }
  const isNew = live.get().now?.id !== now.id;
  update(isNew ? { ...NOTHING, on: live.get().on, now, mine } : { now, mine, ended: false });
  if (isNew) { line?.close(); line = null; }
  line ??= openLine<ToListener>(`/live/${now.id}/line`, { onMessage: heard, onLost: lost });
  return now;
}

function heard(message: ToListener) {
  if (message.type === "state") update({ muted: message.muted, here: message.here, listening: message.listening });
  else if (message.type === "answered") update({ mine: live.get().mine.map((one) => (message.ids.includes(one.id) ? { ...one, answered: message.answered } : one)) });
  else finish();
}

/** After a break, asks whether the class is still on, and for anything answered meanwhile. */
function lost(): boolean {
  enter().catch((error) => console.warn("Live class not reached:", error));
  return !live.get().ended;
}

function finish() {
  quiet();
  line?.close();
  line = null;
  update({ ended: true });
  refreshMe().catch((error) => console.warn("Not refreshed:", error));
}

/** Must be called straight from a tap, because phones only let sound start from one. */
export function listen(now: LiveNow) {
  stopEpisode();
  if (live.get().now?.id !== now.id) live.set({ ...NOTHING, now });
  update({ on: true, ended: false });
  document.body.classList.add("has-player");
  connect();
  showOnLockScreen(now);
}

function connect() {
  clearTimeout(again);
  const { now } = live.get();
  // A new address each time, so nothing old is ever played.
  audio.src = `/api/live/${now!.id}/sound?t=${Date.now()}`;
  audio.play().catch((error: DOMException) => { if (error.name === "NotAllowedError") quiet(); });
}

function reconnect() {
  if (!live.get().on) return;
  update({ sounding: false });
  clearTimeout(again);
  again = setTimeout(() => {
    enter().then(() => { if (live.get().on) connect(); }, () => reconnect());
  }, Math.min(LONGEST_WAIT_MS, 500 * 2 ** tries++));
}

/** Stops the sound. They stay in the class and can still type. */
export function quiet() {
  clearTimeout(again);
  if (!live.get().on) return;
  update({ on: false, sounding: false });
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  document.body.classList.toggle("has-player", player.get().episode !== null);
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
}

/** They left the page. The line is only kept while they are still listening. */
export function leavePage() {
  if (live.get().on) return;
  line?.close();
  line = null;
  live.set(NOTHING);
}

export async function sendLive(message: string): Promise<void> {
  const sent = await api<MyLiveMessage>(`/live/${live.get().now!.id}/messages`, { method: "POST", body: { message } });
  update({ mine: [...live.get().mine.filter(({ id }) => id !== sent.id), sent] });
}

function showOnLockScreen(now: LiveNow) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: now.title, artist: brand.name, artwork: [{ src: "/icons/icon-512.png", sizes: "512x512" }] });
  const actions: [MediaSessionAction, MediaSessionActionHandler | null][] = [["play", () => listen(now)], ["pause", quiet], ["seekbackward", null], ["seekforward", null], ["seekto", null]];
  for (const [action, handler] of actions) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch { /* This browser has no button for that action. */ }
  }
}

audio.addEventListener("playing", () => { tries = 0; update({ sounding: true }); });
audio.addEventListener("waiting", () => update({ sounding: false }));
audio.addEventListener("ended", reconnect);
audio.addEventListener("error", () => { if (audio.getAttribute("src")) reconnect(); });
audio.addEventListener("pause", () => { if (audio.getAttribute("src") && !audio.ended && !audio.error) quiet(); }); // A call, or the phone's own button.
audio.addEventListener("timeupdate", () => {
  if (audio.buffered.length === 0) return;
  const behind = audio.buffered.end(audio.buffered.length - 1) - audio.currentTime;
  if (behind > TOO_FAR_BEHIND_SECONDS) audio.playbackRate = CATCH_UP_SPEED;
  else if (behind < CLOSE_ENOUGH_SECONDS) audio.playbackRate = 1;
});
player.watch(() => { if (player.get().playing) quiet(); });
