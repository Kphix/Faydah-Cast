import type { Episode } from "../../shared/types";

/** How long to keep an episode going round. */
export type Repeat = { kind: "times"; times: number } | { kind: "minutes"; minutes: number } | { kind: "always" };

export const MAX_TIMES = 9999;
export const MAX_MINUTES = 12 * 60;

/** Must match web/public/sw.js, which answers the player from this store. */
const STORE = "repeats-v1";
/** Longer audio is streamed each time round, so it can't fill the phone. */
const MAX_BYTES = 40 * 1024 * 1024;

/** The version changes with the recording, so a replaced one is never hidden by an old copy. */
export const audioUrl = (episode: Episode) => `/api/audio/${episode.id}?v=${episode.audioVersion}`;

export const usual = (episode: Episode): Repeat | null => (episode.usualTimes && episode.usualTimes > 1 ? { kind: "times", times: episode.usualTimes } : null);

/** Fetches the whole file once, so going round again uses no data. Only the track being repeated is held. If this fails, it streams as usual. */
export async function holdForRepeats(episode: Episode): Promise<void> {
  // One about to become a members' episode is streamed, so no copy outlasts its last free day.
  if (!episode.isFree || episode.paidFrom !== null || !("caches" in window) || !navigator.serviceWorker?.controller) return;
  const url = audioUrl(episode);
  if (await caches.open(STORE).then((store) => store.match(url))) return;
  await letGo();
  const response = await fetch(url);
  if (response.status !== 200 || Number(response.headers.get("content-length")) > MAX_BYTES) return void response.body?.cancel();
  await caches.open(STORE).then((store) => store.put(url, response));
}

export async function letGo(): Promise<void> {
  if ("caches" in window) await caches.delete(STORE);
}
