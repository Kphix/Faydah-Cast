import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import type { Achievements } from "../../shared/types";
import { api } from "./api";
import { cheer } from "./cheer";
import { length } from "./format";
import { player } from "./player";
import { me, refreshMe, Store, useApi } from "./state";
import { tasbih } from "./tasbih";
import { Icon, Problem } from "./ui";
import { locale, say } from "./say";

/** Where the goal floats on this device. x and y are fractions of the free space, so turning the phone keeps it on screen. */
interface Float { x: number; y: number; open: boolean; off: boolean; seenAt: number }
const KEY = "goal";
const FRESH: Float = { x: 1, y: 0.75, open: true, off: false, seenAt: Date.now() };
const EDGE = 8;
/** Moving less than this is a tap with an unsteady finger. */
const TAP = 6;
const STEP = 0.1;

function read(): Float {
  const kept = localStorage.getItem(KEY);
  return kept ? { ...FRESH, ...(JSON.parse(kept) as Partial<Float>) } : FRESH;
}
export const float = new Store<Float>(read());
export function setFloat(change: Partial<Float>) {
  const state = { ...float.get(), ...change };
  localStorage.setItem(KEY, JSON.stringify(state));
  float.set(state);
}

/** Opens by itself for someone who has been away, and otherwise stays as they left it. */
export function cameBack(now = Date.now()) {
  const away = now - float.get().seenAt > brand.goalOpensAfterDays * 86_400_000;
  setFloat({ seenAt: now, ...(away ? { open: true } : {}) });
}

const within = (value: number) => Math.min(1, Math.max(0, value));

/** The part of the screen that is free, clear of the main tabs and the player. */
function freeSpace(box: HTMLElement) {
  const tabs = document.querySelector("#main-tabs")!.getBoundingClientRect();
  const bar = document.querySelector(".player-bar")?.getBoundingClientRect();
  const atTop = tabs.top <= 0;
  const top = (atTop ? tabs.bottom : 0) + EDGE;
  const bottom = Math.min(atTop ? innerHeight : tabs.top, bar?.top ?? innerHeight) - EDGE;
  return { top, width: Math.max(1, innerWidth - 2 * EDGE - box.offsetWidth), height: Math.max(1, bottom - top - box.offsetHeight) };
}

const MAX_GOALS = 5;

function GoalForm({ onDone }: { onDone: () => void }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = (event: Event) => {
    event.preventDefault();
    api("/me/goals", { method: "POST", body: { message } }).then(refreshMe).then(() => { setFloat({ off: false }); onDone(); }, (problem: Error) => setError(problem.message));
  };
  return (
    <form onSubmit={save}>
      <label>{say`New goal`}<input required maxLength={120} dir="auto" placeholder={say`Listen every morning this week`} value={message} onInput={(event) => setMessage(event.currentTarget.value)} /></label>
      <div class="actions"><button class="primary">{say`Save goal`}</button><button type="button" class="quiet" onClick={onDone}>{say`Cancel`}</button></div>
      {error && <Problem message={error} />}
    </form>
  );
}

/** The listener's goals, floating above every page. Tap to open or shrink it, and drag it anywhere. */
export function FloatingGoal() {
  const goals = me.use()?.goals ?? [];
  const place = float.use();
  const hasPlayer = player.use().episode !== null;
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: Float; moved: boolean } | null>(null);
  const [, redraw] = useState(0);

  useLayoutEffect(() => {
    if (!box.current) return;
    const { top, width, height } = freeSpace(box.current);
    box.current.style.left = `${EDGE + place.x * width}px`;
    box.current.style.top = `${top + place.y * height}px`;
  });
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    addEventListener("resize", again);
    return () => removeEventListener("resize", again);
  }, []);
  if (!brand.features.goal || goals.length === 0 || place.off) return null;

  // The button they pressed is gone, so the keyboard moves on to the one that takes its place.
  const show = (open: boolean) => { setAdding(false); setFloat({ open }); requestAnimationFrame(() => box.current?.querySelector("button")?.focus({ preventScroll: true })); };
  const change = (work: Promise<unknown>, then?: () => void) => {
    setError(null);
    work.then(refreshMe).then(then, (problem: Error) => setError(problem.message));
  };
  const down = (event: PointerEvent) => {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, from: place, moved: false };
  };
  const move = (event: PointerEvent) => {
    const held = drag.current;
    if (!held || !box.current || !event.buttons) return;
    const [x, y] = [event.clientX - held.x, event.clientY - held.y];
    held.moved ||= Math.hypot(x, y) > TAP;
    const { width, height } = freeSpace(box.current);
    if (held.moved) setFloat({ x: within(held.from.x + x / width), y: within(held.from.y + y / height) });
  };
  const key = (event: KeyboardEvent) => {
    const [x, y] = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key] ?? [0, 0];
    if (!x && !y) return;
    event.preventDefault();
    setFloat({ x: within(place.x + x!), y: within(place.y + y!) });
  };
  return (
    <div class={`goal ${place.open ? "open" : ""}`} ref={box} role="region" aria-label={say`Your goals`} data-player={hasPlayer}>
      {!place.open ? (
        <button class="seed" aria-label={say`Open your goals, ${goals.length}`} title={say`Drag to move, or use the arrow keys`} onPointerDown={down} onPointerMove={move} onKeyDown={key}
          onClick={() => { const dragged = drag.current?.moved; drag.current = null; if (!dragged) show(true); }}>
          <svg viewBox="0 0 48 64" width="44" height="58" aria-hidden="true"><defs><radialGradient id="seed-shell" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#e3c288"/><stop offset=".45" stop-color="#a87b3a"/><stop offset="1" stop-color="#5a3c14"/></radialGradient></defs><g transform="rotate(16 24 32)"><path fill="url(#seed-shell)" d="M24 2c12 8 18 19 18 30S36 54 24 62C12 54 6 43 6 32S12 10 24 2z"/><path fill="none" stroke="#4a300e" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round" d="M24 9c-4 14-4 32 0 46M15 17c-4 10-3 21 2 31M33 17c4 10 3 21-2 31"/></g></svg>
        </button>
      ) : (
        <>
          <header><strong>{say`Your goals`}</strong><button class="round" aria-label={say`Shrink your goals`} onClick={() => show(false)}><Icon name="down" size={20} /></button></header>
          <ul>
            {goals.map(({ id, message }) => (
              <li key={id}>
                <button class="round" aria-label={say`I did it: ${message}`} title={say`I did it`} onClick={() => change(api(`/me/goals/${id}/reached`, { method: "POST", body: {} }), () => cheer("done"))}><span class="tick" /></button>
                <span class="about" dir="auto">{message}</span>
                <button class="round" aria-label={say`Remove goal: ${message}`} title={say`Remove`} onClick={() => change(api(`/me/goals/${id}`, { method: "DELETE" }))}><Icon name="close" size={18} /></button>
              </li>
            ))}
          </ul>
          {adding ? <GoalForm onDone={() => setAdding(false)} /> : <div class="actions">{goals.length < MAX_GOALS && <button class="quiet" onClick={() => setAdding(true)}>{say`Add a goal`}</button>}<button class="quiet" onClick={() => setFloat({ off: true })}>{say`Hide`}</button></div>}
          {error && <Problem message={error} />}
        </>
      )}
    </div>
  );
}

/** What they've done so far, and where a first goal begins. Only they see it. */
export function Journey() {
  const who = me.use()!;
  const beads = tasbih.use().total;
  const { off } = float.use();
  const [setting, setSetting] = useState(false);
  const { data } = useApi<Achievements>(brand.features.achievements ? "/me/achievements" : null);
  const { goal, achievements } = brand.features;
  const done: [string, string][] = !achievements || !data ? [] : [
    ...(data.seconds >= 60 ? [[say`Listened`, length(data.seconds * 1000)]] satisfies [string, string][] : []),
    ...(data.finished > 0 ? [[say`Finished`, data.finished.toLocaleString(locale)]] satisfies [string, string][] : []),
    ...(brand.features.tasbih && beads > 0 ? [[say`Tasbih counted`, beads.toLocaleString(locale)]] satisfies [string, string][] : []),
    ...(goal && data.goals > 0 ? [[say`Goals reached`, data.goals.toLocaleString(locale)]] satisfies [string, string][] : []),
  ];
  const canSet = goal && (who.goals.length === 0 || off);
  if (done.length === 0 && !canSet) return null;
  return (
    <section>
      <h2>{say`Your journey`}</h2>
      {done.length > 0 && <dl class="figures">{done.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      {canSet && (setting ? <GoalForm onDone={() => setSetting(false)} /> : <div class="actions">{who.goals.length > 0 ? <button class="quiet" onClick={() => setFloat({ off: false, open: true })}>{say`Show my goals`}</button> : <button class="quiet" onClick={() => setSetting(true)}>{say`Set yourself a goal`}</button>}</div>)}
    </section>
  );
}
