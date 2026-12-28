import { useState } from "preact/hooks";
import { daily } from "../wording";
import { date } from "../format";
import { choose, count, localDay, MAX_TARGET, startAgain, tasbih, undo } from "../tasbih";
import { Beads } from "../Beads";
import { brand } from "../../../brand/brand";
import { DailyBell, DailyReminders } from "../DailyReminders";
import { Slide, useTitle } from "../ui";
import { locale, rich, say } from "../say";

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
      <h1>{daily.tasbih.name}</h1>
      {brand.features.dailyReminders && <button class="to-reminders" onClick={() => document.getElementById("reminders")!.scrollIntoView({ block: "center" })}><DailyBell only={["tasbih", "salawat"]} /></button>}
      <button class="tasbih" onClick={count} aria-label={say`Count ${phrase.name}`}>
        <span class="phrase" lang="ar" dir="rtl">{phrase.arabic}</span>
        <Beads counted={state.count} target={state.target} />
        <span class="meta">{complete ? done : say`Tap anywhere here to count`}</span>
      </button>
      <p class="tally" role="status">{rich`${<strong>{state.count}</strong>} of ${state.target}`}{state.rounds > 0 && ` · ${state.rounds === 1 ? say`1 round complete` : say`${state.rounds} rounds complete`}`}</p>
      <div class="actions"><button class="quiet" disabled={state.count === 0} onClick={undo}>{say`Undo one`}</button><button class="quiet" disabled={state.count === 0 && state.rounds === 0} onClick={startAgain}>{say`Start again`}</button></div>

      {brand.features.dailyReminders && <section id="reminders" aria-label={say`Reminders`}><DailyReminders only={["tasbih", "salawat"]} /></section>}

      <h2>{say`Count what?`}</h2>
      <Slide class="chips" label={say`Count what?`}>{phrases.map(({ id, name }) => <button key={id} class="chip" aria-pressed={id === state.phrase} onClick={() => choose({ phrase: id })}>{name}</button>)}</Slide>
      <h2>{say`Count to`}</h2>
      <div class="chips">
        {[...new Set([...targets, state.target])].map((target) => <button key={target} class="chip" aria-pressed={target === state.target} onClick={() => choose({ target })}>{target}</button>)}
      </div>
      <form class="own" onSubmit={(event) => { event.preventDefault(); choose({ target: Number(own) }); setOwn(""); }}>
        <input type="number" inputMode="numeric" required min={1} max={MAX_TARGET} placeholder={say`Your own number`} aria-label={say`Your own number`} value={own} onInput={(event) => setOwn(event.currentTarget.value)} />
        <button class="quiet">{say`Set`}</button>
      </form>
      {"vibrate" in navigator && <label class="check"><input type="checkbox" checked={state.vibrate} onChange={(event) => choose({ vibrate: event.currentTarget.checked })} />{say`Vibrate with each bead`}</label>}

      <h2>{say`Today`}</h2>
      {total(today) === 0 ? <p class="meta">{say`Nothing counted yet.`}</p> : <dl class="facts">{phrases.filter(({ id }) => today[id]).map(({ id, name }) => <div key={id}><dt>{name}</dt><dd>{today[id]!.toLocaleString(locale)}</dd></div>)}<div><dt>{say`All`}</dt><dd>{total(today).toLocaleString(locale)}</dd></div></dl>}
      {Object.keys(state.days).length > 1 && (
        <details>
          <summary>{say`Earlier days`}</summary>
          <dl class="facts">{Object.entries(state.days).filter(([day]) => day !== localDay(new Date())).reverse().map(([day, counts]) => <div key={day}><dt>{date(new Date(`${day}T12:00`).getTime())}</dt><dd>{total(counts).toLocaleString(locale)}</dd></div>)}</dl>
        </details>
      )}
      <p class="meta">{say`Your counts stay on this device.`}</p>
    </div>
  );
}
