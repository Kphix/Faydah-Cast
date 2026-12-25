import { useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { player, setRepeat, startAgain } from "./player";
import { MAX_MINUTES, MAX_TIMES, type Repeat } from "./repeat";
import { Icon } from "./ui";

const same = (a: Repeat | null | undefined, b: Repeat | null | undefined) => JSON.stringify(a) === JSON.stringify(b);

/** Every way to repeat, from once to until they stop it. Where tracks have their own usual count, undefined means that. */
export function RepeatChoices({ value, onChange, offerUsual = false }: { value: Repeat | null | undefined; onChange: (repeat: Repeat | null | undefined) => void; offerUsual?: boolean }) {
  const [own, setOwn] = useState("");
  const [unit, setUnit] = useState<"times" | "minutes">("times");
  const choice = (label: string, repeat: Repeat | null | undefined) => (
    <button key={label} type="button" class="chip" aria-pressed={same(value, repeat)} onClick={() => onChange(repeat)}>{label}</button>
  );
  return (
    <div class="repeat-choices" role="group" aria-label="How long to repeat">
      <div class="chips">
        {offerUsual && choice("Usual", undefined)}
        {choice("Once", null)}
        {brand.repeat.times.map((times) => choice(`${times} times`, { kind: "times", times }))}
        {brand.repeat.minutes.map((minutes) => choice(`${minutes} min`, { kind: "minutes", minutes }))}
        {choice("Until I stop", { kind: "always" })}
      </div>
      <form class="own" onSubmit={(event) => {
        event.preventDefault();
        const count = Number(own);
        onChange(unit === "times" ? { kind: "times", times: count } : { kind: "minutes", minutes: count });
      }}>
        <input type="number" inputMode="numeric" required min={1} max={unit === "times" ? MAX_TIMES : MAX_MINUTES} placeholder="Your own" aria-label="Your own number" value={own} onInput={(event) => setOwn(event.currentTarget.value)} />
        <select aria-label="Times or minutes" value={unit} onChange={(event) => setUnit(event.currentTarget.value as typeof unit)}><option value="times">times</option><option value="minutes">minutes</option></select>
        <button class="quiet">Set</button>
      </form>
    </div>
  );
}

function soFar({ repeat, rounds, spent, ended }: ReturnType<typeof player.get>): string {
  if (!repeat) return "Repeat";
  if (ended && repeat.kind === "times") return `${repeat.times} times`;
  if (repeat.kind === "times") return `${rounds + 1} of ${repeat.times}`;
  if (repeat.kind === "always") return `Round ${rounds + 1}`;
  const left = Math.ceil(repeat.minutes - spent / 60);
  return left > 0 ? `${left} min left` : "Last round";
}

/** Sits in the player, folded until tapped. */
export function RepeatPanel() {
  const state = player.use();
  const [open, setOpen] = useState(false);
  return (
    <section class="repeat-panel">
      <div class="actions">
        <button class="quiet" aria-expanded={open} aria-label={state.repeat ? `Repeat: ${soFar(state)}` : "Repeat"} onClick={() => setOpen(!open)}><Icon name="repeat" size={20} />{soFar(state)}</button>
        <button class="quiet" onClick={startAgain}>Start again</button>
      </div>
      {open && <RepeatChoices value={state.repeat} onChange={(repeat) => { setRepeat(repeat ?? null); setOpen(false); }} />}
    </section>
  );
}
