import { Coordinates, Qibla } from "adhan";
import { daily } from "../../brand/daily";
import type { Choice, Method } from "../../shared/prayer";
import type { Where } from "./where";

export { type Choice, type Method, NAMES, timesFor } from "../../shared/prayer";

const KEY = "prayer";
export function readChoice(): Choice {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Choice>;
  return { method: kept.method && kept.method in daily.prayer.methods ? kept.method : (daily.prayer.method as Method), laterAsr: kept.laterAsr === true };
}
export const keepChoice = (choice: Choice) => localStorage.setItem(KEY, JSON.stringify(choice));

/** Degrees clockwise from true north. */
export const qiblaFrom = ({ latitude, longitude }: Where): number => Qibla(new Coordinates(latitude, longitude));
