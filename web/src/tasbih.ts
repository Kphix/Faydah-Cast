import { daily } from "../../brand/daily";
import { cheer } from "./cheer";
import { Store } from "./state";

export const MAX_TARGET = 10_000;
const KEEP_DAYS = 30;

/** Kept on this device only. */
export interface Tasbih {
  phrase: string;
  target: number;
  /** How far into the current round. */
  count: number;
  rounds: number;
  /** Every bead ever counted here. The days below only go back so far. */
  total: number;
  vibrate: boolean;
  /** What was counted each day, by phrase, newest day last. */
  days: Record<string, Record<string, number>>;
}

const KEY = "tasbih";
const FRESH: Tasbih = { phrase: daily.tasbih.phrases[0]!.id, target: daily.tasbih.targets[0]!, count: 0, rounds: 0, total: 0, vibrate: true, days: {} };

function read(): Tasbih {
  const kept = localStorage.getItem(KEY);
  const state = kept ? { ...FRESH, ...(JSON.parse(kept) as Partial<Tasbih>) } : FRESH;
  return daily.tasbih.phrases.some(({ id }) => id === state.phrase) ? state : { ...state, phrase: FRESH.phrase };
}
export const tasbih = new Store<Tasbih>(read());

function save(state: Tasbih) {
  localStorage.setItem(KEY, JSON.stringify(state));
  tasbih.set(state);
}

/** The date where the listener is, such as "2026-12-25". */
export const localDay = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** One bead. The first tap after a full round begins the next one. */
export function counted(state: Tasbih, now: Date): Tasbih {
  const count = state.count >= state.target ? 1 : state.count + 1;
  const day = localDay(now);
  const today = { ...state.days[day], [state.phrase]: (state.days[day]?.[state.phrase] ?? 0) + 1 };
  const days = Object.fromEntries(Object.entries({ ...state.days, [day]: today }).sort(([a], [b]) => a.localeCompare(b)).slice(-KEEP_DAYS));
  return { ...state, count, rounds: state.rounds + (count === state.target ? 1 : 0), total: state.total + 1, days };
}

/** Takes back the last tap, for when a finger slips. */
export function undone(state: Tasbih, now: Date): Tasbih {
  if (state.count === 0) return state;
  const day = localDay(now);
  const before = state.days[day]?.[state.phrase] ?? 0;
  const days = before > 0 ? { ...state.days, [day]: { ...state.days[day], [state.phrase]: before - 1 } } : state.days;
  return { ...state, count: state.count - 1, rounds: state.rounds - (state.count === state.target ? 1 : 0), total: Math.max(0, state.total - 1), days };
}

export function count() {
  const state = counted(tasbih.get(), new Date());
  save(state);
  if (state.count === state.target) cheer("dhikr");
  // Android only. iPhones don't let web apps vibrate.
  if (state.vibrate) navigator.vibrate?.(state.count === state.target ? [60, 60, 60] : 15);
}
export const undo = () => save(undone(tasbih.get(), new Date()));
export const startAgain = () => save({ ...tasbih.get(), count: 0, rounds: 0 });
export const choose = (change: Partial<Pick<Tasbih, "phrase" | "target" | "vibrate">>) => {
  const state = tasbih.get();
  const newRound = (change.phrase ?? state.phrase) !== state.phrase || (change.target ?? state.target) !== state.target;
  save({ ...state, ...change, ...(newRound ? { count: 0, rounds: 0 } : {}) });
};
