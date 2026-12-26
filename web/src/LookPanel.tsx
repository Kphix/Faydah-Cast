import { useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { pairings } from "../../brand/fonts";
import { suggestions } from "./wording";
import { type Mode, mode, MODES, notNow, setFonts, setMode, useSuggestion } from "./look";
import { go, Link } from "./router";
import { motion, setMotion } from "./scene";
import { me } from "./state";
import { Icon, Problem, Slide, useTitle } from "./ui";
import { say } from "./say";

function Fonts() {
  const who = me.use();
  const [error, setError] = useState<string | null>(null);
  // Until there is a way to pay, a locked choice would lead nowhere.
  if (!who?.paying && !brand.features.upgradeInvite) return null;
  const choose = (id: string | null) => {
    if (!who?.paying) return go(who ? "/upgrade" : "/sign-in");
    setFonts(id).then(() => setError(null), (problem: Error) => setError(problem.message));
  };
  return (
    <section>
      <h2>{say`Fonts`}</h2>
      <p class="meta">{who?.paying ? say`Yours to choose as a member.` : say`Members can choose their own.`}</p>
      <Slide class="chips" label={say`Fonts`}>
        <button class="chip" aria-pressed={!who?.font} onClick={() => who?.paying && choose(null)}>{say`Standard`}</button>
        {pairings.map(({ id, name }) => (
          <button key={id} class="chip" aria-pressed={who?.font === id} aria-label={who?.paying ? undefined : say`${name}, for members`} onClick={() => choose(id)}>
            {!who?.paying && <Icon name="lock" />}{name}
          </button>
        ))}
      </Slide>
      {error && <Problem message={error} />}
    </section>
  );
}

export function LookPanel() {
  const current = mode.use();
  const moving = motion.use();
  return (
    <>
      <Slide class="modes" label={say`Mode`}>
        {(Object.keys(MODES) as Mode[]).map((key) => (
          <button key={key} aria-pressed={key === current} onClick={() => setMode(key)}><i class={`swatch ${key}`} /><strong>{MODES[key][0]}</strong><small>{MODES[key][1]}</small></button>
        ))}
      </Slide>
      <label class="check"><input type="checkbox" checked={moving} onChange={(event) => setMotion(event.currentTarget.checked)} /><span>{say`Moving background and tap effects`}<span class="meta">{say`Turn this off for a still screen, or to save battery.`}</span></span></label>
      <Fonts />
    </>
  );
}

export function LookPage() {
  useTitle(say`Your look`);
  return <div class="narrow"><h1>{say`Your look`}</h1><LookPanel /><p class="foot"><Link to="/" class="quiet">{say`Done`}</Link></p></div>;
}

/** One quiet card in the page, never a pop-up. */
export function LookSuggestion({ reflecting = false }: { reflecting?: boolean }) {
  const offer = useSuggestion(reflecting);
  if (!offer) return null;
  const { title, reason } = suggestions[offer];
  return (
    <aside class="offer" aria-label={say`Suggestion`}>
      <p><strong>{title}</strong></p>
      <p class="meta">{reason}</p>
      <div class="actions">
        <button class="primary" onClick={() => setMode(offer)}>{say`Switch`}</button>
        <button class="quiet" onClick={() => notNow(offer)}>{say`Not now`}</button>
      </div>
    </aside>
  );
}
