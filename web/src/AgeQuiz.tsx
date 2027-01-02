import { useRef, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { type Method, monthStart } from "../../shared/hijri";
import { Confetti } from "./Confetti";
import { fullDay, hijri } from "./format";
import { ageOn, dateOf, field, shift, useToday } from "./hijri";
import { MOST_DATES, saveDate, savedDates } from "./savedDates";
import { rich, say } from "./say";
import { Icon } from "./ui";
import { daily } from "./wording";

const OLDEST = 130;

function Answer({ born, guess, by, onAgain }: { born: number; guess: number; by: Method; onAgain: () => void }) {
  const [today, ahead, saved] = [useToday(), shift.use(), savedDates.use()];
  const [isSaved, setSaved] = useState(false);
  const { years, gregorianYears, monthsAhead, next } = ageOn(born, today, ahead, by);
  return (
    <div class="age-answer">
      <Confetti />
      <div role="status">
        <p class="meta">{guess === years ? say`You got it!` : say`You said ${String(guess)}.`}</p>
        <p class="age"><strong>{years}</strong> {daily.age.answer}</p>
        <p>{years > gregorianYears
          ? rich`By the Gregorian calendar you are ${<b>{gregorianYears}</b>}, but the Islamic calendar has already counted more.`
          : say`Your age is the same number in both calendars for now, but the Islamic one is moving ahead.`}</p>
        {monthsAhead > 1 && <p>{say`You are about ${monthsAhead} months ahead.`}</p>}
        <p class="meta">{daily.age.why}</p>
        <p class="meta">{say`Born ${hijri(born, by)}. You turn ${String(years + 1)} on ${fullDay(dateOf(next))}.`}</p>
        <p class="meta">{say`If you were born after sunset, your Islamic date is a day later.`}</p>
      </div>
      <div class="actions">
        {brand.features.savedDates && (isSaved
          ? <p class="meta" role="status">{say`Saved in your dates`}</p>
          : saved.length < MOST_DATES && <button class="primary" onClick={() => { saveDate({ name: say`My birthday`, day: born, by }); setSaved(true); }}>{say`Save my birthday`}</button>)}
        <button class="quiet" onClick={onAgain}>{say`Try another age`}</button>
      </div>
    </div>
  );
}

function Questions({ by }: { by: Method }) {
  const today = useToday();
  const earliest = monthStart(0, by);
  const [typed, setTyped] = useState("");
  const [guess, setGuess] = useState("");
  const [asked, setAsked] = useState<{ born: number; guess: number } | null>(null);
  if (asked) return <Answer {...asked} by={by} onAgain={() => { setAsked(null); setTyped(""); setGuess(""); }} />;
  return (
    <form onSubmit={(event) => { event.preventDefault(); setAsked({ born: Date.parse(typed), guess: Number(guess) }); }}>
      <label>{say`Your date of birth`}<input type="date" required min={field(earliest)} max={field(today)} value={typed} onInput={(event) => setTyped(event.currentTarget.value)} /></label>
      <label>{daily.age.guess}<input type="number" inputMode="numeric" required min={0} max={OLDEST} value={guess} onInput={(event) => setGuess(event.currentTarget.value)} /></label>
      <div class="actions"><button class="primary">{say`Show my age`}</button></div>
      <p class="meta">{say`Your date of birth stays on this device. We never see it.`}</p>
    </form>
  );
}

/** Asks people how old they think they are, then shows their age counted in Hijri years. */
export function AgeQuiz({ by }: { by: Method }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <button class="age-card" aria-haspopup="dialog" onClick={() => { setOpen(true); sheet.current!.showModal(); }}><Icon name="moon" size={28} /><span><strong>{daily.age.name}</strong><small>{daily.age.about}</small></span></button>
      <dialog class="sheet" ref={sheet} aria-label={daily.age.name} onClose={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <header class="sheet-top"><h2>{daily.age.name}</h2><button class="round" aria-label={say`Close`} onClick={() => sheet.current!.close()}><Icon name="close" /></button></header>
        {isOpen && <Questions by={by} />}
      </dialog>
    </>
  );
}
