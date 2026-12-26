import { useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { player, setRepeat, startAgain } from "./player";
import { MAX_MINUTES, MAX_TIMES, type Repeat } from "./repeat";
import { Icon } from "./ui";
import { say } from "./say";

const same = (a: Repeat | null | undefined, b: Repeat | null | undefined) => JSON.stringify(a) === JSON.stringify(b);

/** Every way to repeat, from once to until they stop it. Where tracks have their own usual count, undefined means that. */
export function RepeatChoices({ value, onChange, offerUsual = false }: { value: Repeat | null | undefined; onChange: (repeat: Repeat | null | undefined) => void; offerUsual?: boolean }) {
  const [own, setOwn] = useState("");
  const [unit, setUnit] = useState<"times" | "minutes">("times");
  const choice = (label: string, repeat: Repeat | null | undefined) => (
    <button key={label} type="button" class="chip" aria-pressed={same(value, repeat)} onClick={() => onChange(repeat)}>{label}</button>
  );
  return (
    <div class="repeat-choices" role="group" aria-label={say`How long to repeat`}>
      <div class="chips">
        {offerUsual && choice(say`Usual`, undefined)}
        {choice(say`Once`, null)}
        {brand.repeat.times.map((times) => choice(say`${times} times`, { kind: "times", times }))}
        {brand.repeat.minutes.map((minutes) => choice(say`${minutes} min`, { kind: "minutes", minutes }))}
        {choice(say`Until I stop`, { kind: "always" })}
      </div>
      <form class="own" onSubmit={(event) => {
        event.preventDefault();
        const count = Number(own);
        onChange(unit === "times" ? { kind: "times", times: count } : { kind: "minutes", minutes: count });
      }}>
        <input type="number" inputMode="numeric" required min={1} max={unit === "times" ? MAX_TIMES : MAX_MINUTES} placeholder={say`Your own`} aria-label={say`Your own number`} value={own} onInput={(event) => setOwn(event.currentTarget.value)} />
        <select aria-label={say`Times or minutes`} value={unit} onChange={(event) => setUnit(event.currentTarget.value as typeof unit)}><option value="times">{say`times`}</option><option value="minutes">{say`minutes`}</option></select>
        <button class="quiet">{say`Set`}</button>
      </form>
    </div>
  );
}

function soFar({ repeat, rounds, spent, ended }: ReturnType<typeof player.get>): string {
  if (!repeat) return say`Repeat`;
  if (ended && repeat.kind === "times") return say`${repeat.times} times`;
  if (repeat.kind === "times") return say`${rounds + 1} of ${repeat.times}`;
  if (repeat.kind === "always") return say`Round ${rounds + 1}`;
  const left = Math.ceil(repeat.minutes - spent / 60);
  return left > 0 ? say`${left} min left` : say`Last round`;
}

/** Sits in the player, folded until tapped. */
export function RepeatPanel() {
  const state = player.use();
  const [open, setOpen] = useState(false);
  return (
    <section class="repeat-panel">
      <div class="actions">
        <button class="quiet" aria-expanded={open} aria-label={state.repeat ? say`Repeat: ${soFar(state)}` : say`Repeat`} onClick={() => setOpen(!open)}><Icon name="repeat" size={20} />{soFar(state)}</button>
        <button class="quiet" onClick={startAgain}>{say`Start again`}</button>
      </div>
      {open && <RepeatChoices value={state.repeat} onChange={(repeat) => { setRepeat(repeat ?? null); setOpen(false); }} />}
    </section>
  );
}
