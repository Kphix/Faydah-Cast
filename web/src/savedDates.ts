import { brand } from "../../brand/brand";
import { type Method, METHODS } from "../../shared/hijri";
import { Store } from "./state";

/** A converted date someone kept, with the calculation it was converted by, so its Hijri date never changes. */
export interface SavedDate { id: string; name: string; day: number; by: Method }

export const MOST_DATES = brand.savedDates.most;
export const LONGEST_NAME = 60;

const KEY = "savedDates";
function read(): SavedDate[] {
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? (kept as SavedDate[]).filter((one) => typeof one?.name === "string" && Number.isInteger(one.day) && METHODS.includes(one.by)) : [];
  } catch {
    return [];
  }
}
/** Kept on this device only, soonest saved first. */
export const savedDates = new Store<SavedDate[]>(read());
function keep(list: SavedDate[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  savedDates.set(list);
}

export function saveDate(date: Omit<SavedDate, "id">) {
  if (savedDates.get().length < MOST_DATES) keep([...savedDates.get(), { ...date, id: crypto.randomUUID() }]);
}
export const forgetDate = (id: string) => keep(savedDates.get().filter((one) => one.id !== id));
export const forgetDates = () => keep([]);
