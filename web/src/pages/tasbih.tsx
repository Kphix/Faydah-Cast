import { useState } from "preact/hooks";
import { daily } from "../../../brand/daily";
import { date } from "../format";
import { Link } from "../router";
import { choose, count, localDay, MAX_TARGET, startAgain, tasbih, undo } from "../tasbih";
import { useTitle } from "../ui";

/** However long the round, this many beads are drawn, so they stay big enough to see. */
const MOST_BEADS = 33;
const RADIUS = 9;

/** Piles beads into rows, widest at the bottom, the way loose beads settle. */
function pile(howMany: number, x: number, floor: number): [number, number][] {
  const places: [number, number][] = [];
  let width = 1;
  while ((width * (width + 1)) / 2 < howMany) width++;
  for (let row = 0; places.length < howMany; row++) {
    const inRow = Math.min(width - row, howMany - places.length);
    for (let i = 0; i < inRow; i++) places.push([x + (i - (width - row - 1) / 2) * RADIUS * 2, floor - row * RADIUS * 1.75]);
  }
  return places;
}

/** Each tap carries one bead from the heap into the bowl. */
function Beads({ counted, target }: { counted: number; target: number }) {
  const beads = Math.min(target, MOST_BEADS);
  const moved = Math.floor((counted / target) * beads);
  const heap = pile(beads, 78, 168);
  const bowl = pile(beads, 242, 168);
  return (
    <svg class="beads" viewBox="0 0 320 200" aria-hidden="true">
      <line x1="4" y1="179" x2="152" y2="179" />
      {Array.from({ length: beads }, (_, i) => {
        // The heap goes down from its top bead, and the bowl fills from the bottom.
        const [x, y] = i < moved ? bowl[i]! : heap[beads - 1 - i]!;
        return <circle key={i} r={RADIUS - 0.5} style={{ transform: `translate(${x}px, ${y}px)` }} />;
      })}
      {counted > 0 && moved === Math.floor(((counted - 1) / target) * beads) && <circle key={`extra-${counted}`} class="passing" r={RADIUS - 0.5} />}
      <path d="M168 128 C172 196 312 196 316 128" />
    </svg>
  );
}

export function TasbihPage() {
  useTitle(daily.tasbih.name);
  const state = tasbih.use();
  const [own, setOwn] = useState("");
  const { phrases, targets, done } = daily.tasbih;
  const phrase = phrases.find(({ id }) => id === state.phrase)!;
  const complete = state.count === state.target;
  const today = state.days[localDay(new Date())] ?? {};
  const total = (day: Record<string, number>) => Object.values(day).reduce((sum, n) => sum + n, 0);
  const around = 2 * Math.PI * 46;
  return (
    <div class="narrow">
      <p><Link to="/daily">{daily.title}</Link></p>
      <h1>{daily.tasbih.name}</h1>
      <button class="tasbih" onClick={count} aria-label={`Count ${phrase.name}`}>
        <span class="phrase" lang="ar" dir="rtl">{phrase.arabic}</span>
        <Beads counted={state.count} target={state.target} />
        <span class="ring">
          <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" /><circle class="part" cx="50" cy="50" r="46" stroke-dasharray={around} stroke-dashoffset={around * (1 - state.count / state.target)} /></svg>
          <strong>{state.count}</strong>
        </span>
        <span class="meta">{complete ? done : "Tap anywhere here to count"}</span>
      </button>
      <p class="tally" role="status">{state.count} of {state.target}{state.rounds > 0 && ` · ${state.rounds} ${state.rounds === 1 ? "round" : "rounds"} complete`}</p>
      <div class="actions"><button class="quiet" disabled={state.count === 0} onClick={undo}>Undo one</button><button class="quiet" disabled={state.count === 0 && state.rounds === 0} onClick={startAgain}>Start again</button></div>

      <h2>Count what?</h2>
      <div class="chips">{phrases.map(({ id, name }) => <button key={id} class="chip" aria-pressed={id === state.phrase} onClick={() => choose({ phrase: id })}>{name}</button>)}</div>
      <h2>Count to</h2>
      <div class="chips">
        {[...new Set([...targets, state.target])].map((target) => <button key={target} class="chip" aria-pressed={target === state.target} onClick={() => choose({ target })}>{target}</button>)}
      </div>
      <form class="own" onSubmit={(event) => { event.preventDefault(); choose({ target: Number(own) }); setOwn(""); }}>
        <input type="number" inputMode="numeric" required min={1} max={MAX_TARGET} placeholder="Your own number" aria-label="Your own number" value={own} onInput={(event) => setOwn(event.currentTarget.value)} />
        <button class="quiet">Set</button>
      </form>
      {"vibrate" in navigator && <label class="check"><input type="checkbox" checked={state.vibrate} onChange={(event) => choose({ vibrate: event.currentTarget.checked })} />Vibrate with each bead</label>}

      <h2>Today</h2>
      {total(today) === 0 ? <p class="meta">Nothing counted yet.</p> : <dl class="facts">{phrases.filter(({ id }) => today[id]).map(({ id, name }) => <div key={id}><dt>{name}</dt><dd>{today[id]!.toLocaleString()}</dd></div>)}<div><dt>All</dt><dd>{total(today).toLocaleString()}</dd></div></dl>}
      {Object.keys(state.days).length > 1 && (
        <details>
          <summary>Earlier days</summary>
          <dl class="facts">{Object.entries(state.days).filter(([day]) => day !== localDay(new Date())).reverse().map(([day, counts]) => <div key={day}><dt>{date(new Date(`${day}T12:00`).getTime())}</dt><dd>{total(counts).toLocaleString()}</dd></div>)}</dl>
        </details>
      )}
      <p class="meta">Your counts stay on this device.</p>
    </div>
  );
}
