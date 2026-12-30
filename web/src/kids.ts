import { brand } from "../../brand/brand";
import type { Story } from "../../shared/types";
import { calling } from "./alerts";
import { api } from "./api";
import { stop } from "./player";
import { say } from "./say";
import { Store } from "./state";

// Kids stories: whether this device is locked in it, the parent's choices, and a player of its own.
// None of a child's listening goes through player.ts, so it never reaches the parent's history or the listening reports.

const LOCKED = "kids";
const CHOICES = "kids-choices";
const PLACES = "kids-places";

/** While this is true the app shows nothing but the kids space, even after it is closed and opened again. */
export const inKids = new Store(localStorage.getItem(LOCKED) === "1");
addEventListener("storage", ({ key }) => { if (key === LOCKED || key === null) inKids.set(localStorage.getItem(LOCKED) === "1"); });

export function enterKids() {
  stop();
  localStorage.setItem(LOCKED, "1");
  inKids.set(true);
}
/** Only once the code has been checked. */
export function leaveKids() {
  hush();
  localStorage.removeItem(LOCKED);
  inKids.set(false);
}

/** ages is the one group to show, or null for all of them. group is the one looked at last. */
interface Choices { words: boolean; night: boolean; ages: string | null; group: string }
const read = <T>(key: string, usual: T): T => {
  try {
    return { ...usual, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as T) };
  } catch {
    return usual;
  }
};
export const choices = new Store<Choices>(read(CHOICES, { words: true, night: true, ages: null, group: brand.kids.groups[0]!.id }));
export function choose(change: Partial<Choices>) {
  choices.set({ ...choices.get(), ...change });
  localStorage.setItem(CHOICES, JSON.stringify(choices.get()));
}

export function isNight(): boolean {
  const { from, until } = brand.kids.night;
  const hour = new Date().getHours();
  return hour >= from || hour < until;
}

/** Where each story was left, in seconds. It stays on this device. */
const places = new Store<Record<string, number>>(read(PLACES, {}));
export const usePlaces = () => places.use();
function keepPlace(id: string, seconds: number) {
  const { [id]: _, ...others } = places.get();
  places.set(seconds > 5 ? { ...others, [id]: Math.floor(seconds) } : others);
  localStorage.setItem(PLACES, JSON.stringify(places.get()));
}

/** At bedtime: how much longer to go on. */
export type Until = { stories: number } | { minutes: number };
interface KidsPlayer { story: Story | null; playing: boolean; position: number; duration: number; ended: boolean; error: string | null; until: Until; spent: number }

const audio = new Audio();
audio.preload = "metadata";
export const kidsPlayer = new Store<KidsPlayer>({ story: null, playing: false, position: 0, duration: 0, ended: false, error: null, until: { stories: 1 }, spent: 0 });
const update = (change: Partial<KidsPlayer>) => kidsPlayer.set({ ...kidsPlayer.get(), ...change });

/** The stories that follow at bedtime. Empty in the daytime, when every story stops at its end. */
let queue: Story[] = [];
let counted = false;
let last = 0;

export const storyHeard = () => audio.currentTime;

/** Gets a story ready without playing it. */
export function open(story: Story, next: Story[] = []) {
  hush();
  queue = next;
  counted = false;
  const from = places.get()[story.id] ?? 0;
  update({ story, position: from, duration: story.durationMs / 1000, ended: false, error: null, spent: 0 });
  audio.src = `/api/audio/${story.id}?v=${story.audioVersion}`;
  if (from) audio.addEventListener("loadedmetadata", () => { audio.currentTime = from; }, { once: true });
  showOnLockScreen(story);
}
/** Straight from a tap, because iPhones only allow sound that starts from one. */
export function playStory() {
  if (audio.error) {
    const { position } = kidsPlayer.get();
    audio.load();
    audio.addEventListener("loadedmetadata", () => { audio.currentTime = position; }, { once: true });
  }
  if (kidsPlayer.get().ended) update({ ended: false, spent: 0 });
  audio.play().catch((error: DOMException) => { if (error.name !== "AbortError") console.warn("The story didn't start:", error); });
}
export const pauseStory = () => audio.pause();
export const toggleStory = () => (audio.paused ? playStory() : pauseStory());
export function moveStory(seconds: number) {
  audio.currentTime = Math.max(0, Math.min(audio.currentTime + seconds, kidsPlayer.get().duration));
  update({ position: audio.currentTime });
}
export const setUntil = (until: Until) => update({ until, spent: 0 });

/** Stops and forgets what was playing, keeping its place. */
export function hush() {
  const { story, ended } = kidsPlayer.get();
  if (!story) return;
  audio.pause();
  if (!ended) keepPlace(story.id, audio.currentTime || kidsPlayer.get().position);
  queue = [];
  update({ story: null, playing: false, ended: false });
  audio.removeAttribute("src");
  audio.load();
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
}

audio.addEventListener("playing", () => {
  last = audio.currentTime;
  update({ playing: true, error: null });
  const { story } = kidsPlayer.get();
  if (!story || counted) return;
  counted = true;
  api(`/kids/plays/${story.id}`, { method: "POST" }).catch((error) => console.warn("Play not counted:", error));
});
audio.addEventListener("pause", () => {
  const { story } = kidsPlayer.get();
  update({ playing: false });
  if (story && !audio.ended && audio.getAttribute("src")) keepPlace(story.id, audio.currentTime);
});
audio.addEventListener("timeupdate", () => {
  if (audio.paused) return;
  const step = audio.currentTime - last;
  last = audio.currentTime;
  const { until, spent } = kidsPlayer.get();
  const now = spent + (step > 0 && step < 5 ? step : 0);
  update({ position: audio.currentTime, spent: now });
  if (queue.length > 0 && "minutes" in until && now >= until.minutes * 60) {
    audio.pause();
    update({ spent: 0 });
  }
});
audio.addEventListener("ended", () => {
  const { story, until, spent } = kidsPlayer.get();
  if (!story) return;
  keepPlace(story.id, 0);
  const next = queue[0];
  const goesOn = next && ("minutes" in until ? spent < until.minutes * 60 : until.stories > 1);
  if (!goesOn) return update({ playing: false, ended: true, position: 0, until: { stories: 1 } });
  // The same player goes on to the next one, which phones allow with the screen locked. The first goes to the end, so the queue never runs out.
  queue = [...queue.slice(1), story];
  counted = false;
  last = 0;
  keepPlace(next.id, 0);
  update({ story: next, position: 0, duration: next.durationMs / 1000, until: "stories" in until ? { stories: until.stories - 1 } : until });
  audio.src = `/api/audio/${next.id}?v=${next.audioVersion}`;
  showOnLockScreen(next);
  playStory();
});
audio.addEventListener("error", () => {
  if (audio.getAttribute("src")) update({ playing: false, error: navigator.onLine ? say`This story couldn't play. Tap play to try again.` : say`You're offline. Tap play when you're back.` });
});
addEventListener("pagehide", () => {
  const { story, playing } = kidsPlayer.get();
  if (story && playing) keepPlace(story.id, audio.currentTime);
});
// The adhan is never mixed with a story.
calling.watch(() => { if (calling.get()?.playing) audio.pause(); });

function showOnLockScreen(story: Story) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: story.title, artist: brand.name, artwork: [{ src: story.coverUrl ?? "/icons/icon-512.png", sizes: "512x512" }] });
  const actions: [MediaSessionAction, MediaSessionActionHandler | null][] = [["play", playStory], ["pause", pauseStory], ["seekbackward", () => moveStory(-15)], ["seekforward", () => moveStory(15)], ["seekto", null]];
  for (const [action, handler] of actions) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // This browser has no button for that action.
    }
  }
}
