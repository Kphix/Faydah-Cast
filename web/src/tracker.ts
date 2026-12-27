import { useEffect, useState } from "preact/hooks";
import { EMPTY, isEmpty, readTracker, type Tracker } from "../../shared/tracker";
import { me, Store } from "./state";

// Solat, fasts and menses are kept on this device and nowhere else, one set for each account that uses it. Nothing here may be
// sent to the server: the privacy notice promises that, and e2e/tracker.mjs checks it.

const keyFor = (email: string) => `tracker:${email}`;
const store = new Store<Tracker>(EMPTY);
/** Whose records are in the store. */
let loaded: string | null = null;

function load() {
  const email = me.get()?.email ?? null;
  if (email === loaded) return;
  loaded = email;
  const kept = email && localStorage.getItem(keyFor(email));
  store.set((kept && readTracker(JSON.parse(kept))) || EMPTY);
}
me.watch(load);
// Another tab of the app may have changed them.
addEventListener("storage", ({ key }) => {
  if (loaded === null || key !== keyFor(loaded)) return;
  loaded = null;
  load();
});

export const tracker = { use: () => store.use(), get: () => store.get() };

export function saveTracker(change: Partial<Tracker>) {
  if (loaded === null) return;
  const state = { ...store.get(), ...change };
  localStorage.setItem(keyFor(loaded), JSON.stringify(state));
  store.set(state);
  // Asks the browser not to clear it when the device runs low on space.
  void navigator.storage?.persist?.();
}
/** Deletes everything this person kept here. */
export function forgetTracker() {
  if (loaded === null) return;
  localStorage.removeItem(keyFor(loaded));
  store.set(EMPTY);
}

/** Members can use the trackers. Someone whose membership ended still sees, saves and deletes what they kept. */
export function useTrackerAccess(): { canMark: boolean; isShown: boolean; canBuy: boolean } {
  const who = me.use();
  const kept = store.use();
  return { canMark: who?.trackers === true, canBuy: who?.canBuy === true, isShown: !!who && (who.trackers || who.canBuy || !isEmpty(kept)) };
}

/** The time, looked at again every half minute while the page is open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
