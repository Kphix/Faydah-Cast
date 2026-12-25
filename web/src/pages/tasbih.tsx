import { useState } from "preact/hooks";
import { daily } from "../../../brand/daily";
import { date } from "../format";
import { Link } from "../router";
import { choose, count, localDay, MAX_TARGET, startAgain, tasbih, undo } from "../tasbih";
import { Beads } from "../Beads";
import { Slide, useTitle } from "../ui";

export function TasbihPage() {
  useTitle(daily.tasbih.name);
  const state = tasbih.use();
  const [own, setOwn] = useState("");
  const { phrases, targets, done } = daily.tasbih;
  const phrase = phrases.find(({ id }) => id === state.phrase)!;
  const complete = state.count === state.target;
  const today = state.days[localDay(new Date())] ?? {};
  const total = (day: Record<string, number>) => Object.values(day).reduce((sum, n) => sum + n, 0);
  return (
    <div class="narrow">
      <p><Link to="/daily">{daily.title}</Link></p>
      <h1>{daily.tasbih.name}</h1>
      <button class="tasbih" onClick={count} aria-label={`Count ${phrase.name}`}>
        <span class="phrase" lang="ar" dir="rtl">{phrase.arabic}</span>
        <Beads counted={state.count} target={state.target} />
        <span class="meta">{complete ? done : "Tap anywhere here to count"}</span>
      </button>
      <p class="tally" role="status"><strong>{state.count}</strong> of {state.target}{state.rounds > 0 && ` · ${state.rounds} ${state.rounds === 1 ? "round" : "rounds"} complete`}</p>
      <div class="actions"><button class="quiet" disabled={state.count === 0} onClick={undo}>Undo one</button><button class="quiet" disabled={state.count === 0 && state.rounds === 0} onClick={startAgain}>Start again</button></div>

      <h2>Count what?</h2>
      <Slide class="chips" label="Count what?">{phrases.map(({ id, name }) => <button key={id} class="chip" aria-pressed={id === state.phrase} onClick={() => choose({ phrase: id })}>{name}</button>)}</Slide>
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
