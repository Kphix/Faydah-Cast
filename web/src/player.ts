import type { Episode, Progress } from "../../shared/types";
import { api } from "./api";
import { goSignIn } from "./router";
import { me, Store } from "./state";

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
export const BACK_SECONDS = 15;
export const FORWARD_SECONDS = 30;
const REPORT_EVERY_SECONDS = 60;
/** Some iPhones stop audio in the background after a long pause unless it is loaded again. */
const LONG_PAUSE_MS = 5 * 60_000;

export interface PlayerState {
  episode: Episode | null;
  playing: boolean;
  waiting: boolean;
  position: number;
  duration: number;
  speed: number;
  error: string | null;
}

/** Where the listener is up to, by episode id. Loaded early so that play can start from the tap. */
export const progress = new Store<Record<string, Progress>>({});

export async function refreshProgress(): Promise<void> {
  progress.set(me.get()?.ready ? await api<Record<string, Progress>>("/progress") : {});
}

const audio = new Audio();
audio.preload = "metadata";

export const player = new Store<PlayerState>({
  episode: null, playing: false, waiting: false, position: 0, duration: 0, speed: savedSpeed(), error: null,
});
const update = (change: Partial<PlayerState>) => player.set({ ...player.get(), ...change });

function savedSpeed(): number {
  const speed = Number(localStorage.getItem("speed"));
  return SPEEDS.includes(speed) ? speed : 1;
}

interface Listen { id: string; startMs: number; heard: number; reportedAt: number }
let listen: Listen | null = null;
let lastTime = 0;
let pausedAt = 0;
let startAt = 0;

function report(final = false) {
  const { episode } = player.get();
  if (!episode || !listen) return;
  listen.reportedAt = listen.heard;
  const positionMs = Math.round(audio.currentTime * 1000);
  const finished = progress.get()[episode.id]?.finished || positionMs >= episode.durationMs * 0.95;
  progress.set({ ...progress.get(), [episode.id]: { positionMs, finished } });
  const body = {
    listenId: listen.id, episodeId: episode.id, startMs: listen.startMs,
    positionMs, secondsListened: Math.round(listen.heard),
  };
  // A missed report is made up by the next one, because each carries the running total.
  api("/listens", { method: "POST", body, keepalive: final }).catch((error) => console.warn("Listening report failed:", error));
}

export async function play(episode: Episode, from?: number): Promise<void> {
  const who = me.get();
  if (!who?.ready) return goSignIn();
  if (player.get().episode?.id === episode.id) {
    if (from !== undefined) seek(from);
    return resume();
  }

  if (!audio.paused) report();
  listen = null;
  update({ episode, playing: false, waiting: true, position: 0, duration: episode.durationMs / 1000, error: null });
  showOnLockScreen(episode);
  const place = progress.get()[episode.id];
  startAt = from ?? (place && !place.finished && place.positionMs > 5000 ? place.positionMs / 1000 : 0);
  audio.src = `/api/audio/${episode.id}`;
  if (startAt) seekWhenReady(startAt);
  // iPhones only allow sound that starts from the tap itself, so nothing may be awaited before this.
  await start();
}

function seekWhenReady(seconds: number) {
  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) seek(seconds);
  else audio.addEventListener("loadedmetadata", () => seek(seconds), { once: true });
}

async function start(): Promise<void> {
  audio.playbackRate = player.get().speed;
  try {
    await audio.play();
  } catch (error) {
    // Swapping episodes interrupts the previous play(), which is expected.
    if ((error as DOMException).name === "NotAllowedError") update({ waiting: false, playing: false });
  }
}

function resume(): Promise<void> {
  if (audio.error || (pausedAt && Date.now() - pausedAt > LONG_PAUSE_MS)) {
    const place = audio.currentTime || player.get().position;
    update({ error: null, waiting: true });
    audio.load();
    seekWhenReady(place);
  }
  return start();
}

export function toggle() {
  if (audio.paused) void resume();
  else audio.pause();
}

export function seek(seconds: number) {
  const { duration } = player.get();
  audio.currentTime = Math.max(0, Math.min(seconds, duration || seconds));
  lastTime = audio.currentTime;
  update({ position: audio.currentTime });
}

export const skip = (seconds: number) => seek(audio.currentTime + seconds);

export function setSpeed(speed: number) {
  audio.playbackRate = speed;
  localStorage.setItem("speed", String(speed));
  update({ speed });
}

export function stop() {
  if (!audio.paused) report();
  listen = null;
  audio.removeAttribute("src");
  audio.load();
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  update({ episode: null, playing: false, waiting: false, error: null });
}

audio.addEventListener("playing", () => {
  lastTime = audio.currentTime;
  if (!listen) {
    listen = { id: crypto.randomUUID(), startMs: Math.round((startAt || audio.currentTime) * 1000), heard: 0, reportedAt: 0 };
    report();
  }
  update({ playing: true, waiting: false, error: null });
});
audio.addEventListener("timeupdate", () => {
  const step = audio.currentTime - lastTime;
  lastTime = audio.currentTime;
  // Small steps forward are listening. Anything else is a jump.
  if (listen && !audio.paused && step > 0 && step < 5 * audio.playbackRate) {
    listen.heard += step;
    if (listen.heard - listen.reportedAt >= REPORT_EVERY_SECONDS * audio.playbackRate) report();
  }
  update({ position: audio.currentTime });
  tellLockScreen();
});
audio.addEventListener("durationchange", () => {
  if (Number.isFinite(audio.duration)) update({ duration: audio.duration });
});
audio.addEventListener("waiting", () => update({ waiting: true }));
audio.addEventListener("pause", () => {
  pausedAt = Date.now();
  update({ playing: false, waiting: false });
  report();
});
audio.addEventListener("ended", () => {
  listen = null;
  startAt = 0;
});
audio.addEventListener("error", () => {
  if (!audio.getAttribute("src")) return;
  update({ playing: false, waiting: false, error: navigator.onLine ? "This episode couldn't play. Tap play to try again." : "You're offline. Tap play when you're back." });
});
addEventListener("pagehide", () => { if (!audio.paused) report(true); });

function showOnLockScreen(episode: Episode) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: episode.title, artist: episode.showTitle,
    artwork: [{ src: episode.coverUrl ?? "/icons/icon-512.png", sizes: "512x512" }],
  });
  const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
    ["play", () => void resume()],
    ["pause", () => audio.pause()],
    ["seekbackward", (details) => skip(-(details.seekOffset ?? BACK_SECONDS))],
    ["seekforward", (details) => skip(details.seekOffset ?? FORWARD_SECONDS)],
    ["seekto", (details) => { if (details.seekTime !== undefined) seek(details.seekTime); }],
  ];
  for (const [action, handler] of actions) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // This browser has no button for that action.
    }
  }
}

function tellLockScreen() {
  const { duration } = player.get();
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState || !(duration > 0)) return;
  navigator.mediaSession.setPositionState({ duration, playbackRate: audio.playbackRate, position: Math.min(audio.currentTime, duration) });
}
