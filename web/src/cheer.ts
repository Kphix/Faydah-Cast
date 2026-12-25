import { encouragement } from "../../brand/encouragement";
import { Store } from "./state";

const SHOWN_MS = 9000;
type Kind = keyof typeof encouragement.lines;

/** The line on show now, if any. */
export const cheering = new Store<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

/** Shows the next few words. They leave by themselves. The turn is kept, so opening the app again doesn't repeat a line. */
export function cheer(kind: Kind) {
  const lines = encouragement.lines[kind];
  if (lines.length === 0) return;
  const key = `cheer-${kind}`;
  const turn = Number(localStorage.getItem(key)) % lines.length;
  localStorage.setItem(key, String(turn + 1));
  cheering.set(lines[turn]!);
  clearTimeout(timer);
  timer = setTimeout(quiet, SHOWN_MS);
}
export const quiet = () => cheering.set(null);
