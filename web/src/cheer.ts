import { encouragement } from "../../brand/encouragement";
import { Store } from "./state";

const SHOWN_MS = 9000;
const { on, lines } = encouragement;

/** The line on show now, if any. */
export const cheering = new Store<string | null>(null);
let next = Math.floor(Math.random() * lines.length);
let timer: ReturnType<typeof setTimeout> | undefined;

/** Shows the next few words. They leave by themselves. */
export function cheer() {
  if (!on || lines.length === 0) return;
  cheering.set(lines[next++ % lines.length]!);
  clearTimeout(timer);
  timer = setTimeout(quiet, SHOWN_MS);
}
export const quiet = () => cheering.set(null);
