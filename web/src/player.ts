import type { Episode, Offers, Progress } from "../../shared/types";
import { api } from "./api";
import { cheer } from "./cheer";
import { audioUrl, holdForRepeats, letGo, type Repeat } from "./repeat";
import { go, goSignIn } from "./router";
import { me, Store } from "./state";
import { say } from "./say";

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
  /** How long to keep going round, how many rounds are done, and the seconds spent so far. */
  repeat: Repeat | null;
  rounds: number;
  spent: number;
  ended: boolean;
}

/** Where the listener is up to, by episode id. Loaded early so that play can start from the tap. */
export const progress = new Store<Record<string, Progress>>({});

export async function refreshProgress(): Promise<void> {
  progress.set(me.get()?.ready ? await api<Record<string, Progress>>("/progress") : {});
}

const audio = new Audio();
audio.addEventListener("play", () => document.querySelectorAll("audio").forEach((voice) => voice.pause()));
audio.preload = "metadata";

export const player = new Store<PlayerState>({
  episode: null, playing: false, waiting: false, position: 0, duration: 0, speed: savedSpeed(), error: null,
  repeat: null, rounds: 0, spent: 0, ended: false,
});
const update = (change: Partial<PlayerState>) => player.set({ ...player.get(), ...change });

function savedSpeed(): number {
  const speed = Number(localStorage.getItem("speed"));
  return SPEEDS.includes(speed) ? speed : 1;
}

interface Listen { id: string; startMs: number; heard: number; reportedAt: number; repeats: number }
let listen: Listen | null = null;
let lastTime = 0;
let pausedAt = 0;
let startAt = 0;
/** Set while this code moves the audio, so that the only other move, going round again, can be recognised. */
let moving = false;
/** When a chosen time runs out this close to the end of an ordinary episode, it is allowed to finish. */
const LET_FINISH_SECONDS = 60;

function report(final = false, position = audio.currentTime) {
  const { episode } = player.get();
  if (!episode || !listen) return;
  listen.reportedAt = listen.heard;
  const positionMs = Math.round(position * 1000);
  const finished = progress.get()[episode.id]?.finished || positionMs >= episode.durationMs * 0.95;
  progress.set({ ...progress.get(), [episode.id]: { positionMs, finished } });
  const body = {
    listenId: listen.id, episodeId: episode.id, startMs: listen.startMs,
    positionMs, secondsListened: Math.round(listen.heard), repeats: listen.repeats,
  };
  // A missed report is made up by the next one, because each carries the running total.
  api("/listens", { method: "POST", body, keepalive: final }).catch((error) => console.warn("Listening report failed:", error));
}

/** The episode a notification's Play button asked for, until its page is ready to start it. */
export const wanted = new Store<string | null>(null);

export async function play(episode: Episode, { from, repeat }: { from?: number; repeat?: Repeat | null } = {}): Promise<void> {
  const who = me.get();
  if (!who?.ready) return goSignIn();
  if (player.get().episode?.id === episode.id) {
    if (repeat !== undefined) setRepeat(repeat);
    if (from !== undefined) seek(from);
    return resume();
  }

  if (!audio.paused) report();
  listen = null;
  update({ episode, playing: false, waiting: true, position: 0, duration: episode.durationMs / 1000, error: null, ended: false });
  setRepeat(repeat ?? null);
  showOnLockScreen(episode);
  const place = progress.get()[episode.id];
  startAt = from ?? (place && !episode.isInvocation && !place.finished && place.positionMs > 5000 ? place.positionMs / 1000 : 0);
  audio.src = audioUrl(episode);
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

/** For a voice message, which shouldn't play over an episode. */
export const pause = () => audio.pause();

export function toggle() {
  if (audio.paused) void resume();
  else audio.pause();
}

export function seek(seconds: number) {
  const { duration } = player.get();
  moving = true;
  audio.currentTime = Math.max(0, Math.min(seconds, duration || seconds));
  lastTime = audio.currentTime;
  update({ position: audio.currentTime, ended: false });
}

/** Where the sound is this instant. The position in `player` is up to a quarter of a second behind. */
export const heardUntil = () => audio.currentTime;

export const skip = (seconds: number) => seek(audio.currentTime + seconds);

export function setSpeed(speed: number) {
  audio.playbackRate = speed;
  localStorage.setItem("speed", String(speed));
  update({ speed });
}

/** The round being heard counts as the first. The browser does the looping, because iPhones allow that with the screen locked. */
export function setRepeat(repeat: Repeat | null) {
  update({ repeat, rounds: 0, spent: 0 });
  audio.loop = goesRoundAgain();
  const { episode } = player.get();
  if (episode) (repeat ? holdForRepeats(episode) : letGo()).catch((error) => console.warn("Repeating from the network:", error));
}

function goesRoundAgain(): boolean {
  const { repeat, rounds, spent } = player.get();
  if (!repeat) return false;
  if (repeat.kind === "times") return rounds + 1 < repeat.times;
  return repeat.kind === "always" || spent < repeat.minutes * 60;
}

export function startAgain() {
  setRepeat(player.get().repeat);
  seek(0);
  void resume();
}

export function stop() {
  if (!audio.paused) report();
  listen = null;
  audio.loop = false;
  void letGo();
  audio.removeAttribute("src");
  audio.load();
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  update({ episode: null, playing: false, waiting: false, error: null, repeat: null, ended: false });
}

audio.addEventListener("playing", () => {
  lastTime = audio.currentTime;
  if (!listen) {
    listen = { id: crypto.randomUUID(), startMs: Math.round((startAt || audio.currentTime) * 1000), heard: 0, reportedAt: 0, repeats: 0 };
    report();
  }
  update({ playing: true, waiting: false, error: null, ended: false });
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
  if (step > 0 && step < 5 * audio.playbackRate) spend(step / audio.playbackRate);
  tellLockScreen();
});
/** A round of dhikr always finishes. A long episode stops at the chosen time, unless it is nearly over. */
function spend(seconds: number) {
  const { episode, repeat, spent, duration } = player.get();
  if (repeat?.kind !== "minutes") return;
  update({ spent: spent + seconds });
  if (goesRoundAgain()) return;
  audio.loop = false;
  if (!episode?.isInvocation && (duration - audio.currentTime) / audio.playbackRate > LET_FINISH_SECONDS) {
    audio.pause();
    update({ spent: 0 });
    audio.loop = true;
  }
}
audio.addEventListener("seeking", () => {
  const wentRound = audio.loop && !moving;
  moving = false;
  if (!wentRound) return;
  // The last moments before the end never reach timeupdate. Over a hundred short rounds they add up.
  const tail = Math.min(1, Math.max(0, player.get().duration - lastTime));
  spend(tail / audio.playbackRate);
  if (listen) listen.heard += tail;
  update({ rounds: player.get().rounds + 1 });
  if (listen) {
    report(false, player.get().duration);
    listen.repeats += 1;
  }
  lastTime = 0;
  audio.loop = goesRoundAgain();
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
  cheer(player.get().episode?.isInvocation ? "dhikr" : "done");
  // Ready to do the same again if they tap play.
  update({ rounds: 0, spent: 0, ended: true });
  audio.loop = goesRoundAgain();
});
audio.addEventListener("error", () => {
  if (!audio.getAttribute("src")) return;
  const { episode } = player.get();
  if (episode && (!episode.isFree || episode.paidFrom !== null) && navigator.onLine) void leaveIfLocked(episode);
  update({ playing: false, waiting: false, error: navigator.onLine ? say`This episode couldn't play. Tap play to try again.` : say`You're offline. Tap play when you're back.` });
});
/** A members' episode that isn't theirs won't play, so take them to its page, which says how to open it. */
async function leaveIfLocked(episode: Episode): Promise<void> {
  const { open } = await api<Offers>(`/offers?episode=${episode.id}`).catch(() => ({ open: true }));
  if (open || player.get().episode?.id !== episode.id) return;
  stop();
  go(`/episode/${episode.id}`);
}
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
