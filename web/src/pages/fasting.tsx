import { useState } from "preact/hooks";
import { addDays } from "../../../shared/prayer";
import { type Fast, fastStatus, fastsOwed, fastWindow, MOST_OWED, ramadanOf, ramadanYear, spellsOn } from "../../../shared/tracker";
import { cheer } from "../cheer";
import { date, fullDay } from "../format";
import { method, shift } from "../hijri";
import { readChoice } from "../prayer";
import { say } from "../say";
import { localDay } from "../tasbih";
import { saveTracker, tracker, useNow } from "../tracker";
import { Apple, DayNote, Heart, Marking, MensesPart, noon, TrackerPage } from "../trackerParts";
import { Drawer, Icon, useTitle } from "../ui";
import { where } from "../where";
import { daily } from "../wording";

/** The moon can't move Ramadan further than this from the calendar's own day. */
const MOVES = 3;
type Status = ReturnType<typeof fastStatus>;
const statusText = (status: Status): string => ({
  fasted: say`Fasted`, missed: say`To make up`, madeUp: say`Made up`, paused: say`Paused`, soon: say`Not yet`, open: say`Not marked`,
})[status];

function setFast(day: string, value: Fast | null) {
  const { [day]: _, ...others } = tracker.get().fasts;
  saveTracker({ fasts: value ? { ...others, [day]: value } : others });
}

export function FastingPage() {
  const { name, about } = daily.fasting;
  useTitle(name);
  const state = tracker.use();
  const here = where.use();
  const [way, ahead] = [method.use(), shift.use()];
  const now = useNow();
  const today = localDay(now);
  const [year, setYear] = useState(() => ramadanYear(today, way));
  const [picked, setPicked] = useState<string | null>(null);
  const { first, length } = ramadanOf(state, year, way, ahead);
  const days = Array.from({ length }, (_, i) => addDays(first, i));
  const choice = readChoice();
  const statusOf = (day: string) => fastStatus(state, day, fastWindow(day, here, choice), now.getTime());
  const day = picked && days.includes(picked) ? picked : days.includes(today) ? today : null;
  const status = day && statusOf(day);
  const wait = Math.round((noon(first).getTime() - noon(today).getTime()) / 86_400_000);
  const fasted = days.filter((one) => state.fasts[one] === "fasted").length;
  const { marked, before } = fastsOwed(state);
  const owed = marked.length + before;
  const usual = ramadanOf({ ...state, ramadans: {} }, year, way, ahead).first;
  const [earliest, latest] = [addDays(usual, -MOVES), addDays(usual, MOVES)];
  const setRamadan = (part: Partial<ReturnType<typeof ramadanOf>>) => saveTracker({ ramadans: { ...state.ramadans, [year]: { first, length, ...part } } });
  const change = (value: Fast) => {
    const next = status === value ? null : value;
    setFast(day!, next);
    if (next === "fasted") cheer("done");
  };
  const repay = () => { saveTracker({ repaid: [...state.repaid, today] }); cheer("done"); };
  const move = (by: number) => { setYear(year + by); setPicked(null); };

  return (
    <TrackerPage name={name} about={about}>
      <div class="between">
        <button class="quiet" aria-label={say`Ramadan before`} onClick={() => move(-1)}><span class="chevron back-one"><Icon name="down" /></span></button>
        <h2>{say`Ramadan ${String(year)}`}</h2>
        <button class="quiet" aria-label={say`Ramadan after`} disabled={first > today} onClick={() => move(1)}><span class="chevron"><Icon name="down" /></span></button>
      </div>
      <p>{wait === 1 ? say`Expected to begin tomorrow.` : wait > 0 ? say`Expected to begin on ${fullDay(noon(first))}, in ${wait} days.` : say`${fasted} of ${length} days fasted`}</p>
      <div class="ramadan">
        {days.map((one, i) => {
          const at = statusOf(one);
          const { kind, starts, ends } = spellsOn(state, one, now.getTime());
          return (
            <button key={one} class="fast" data-status={at} data-kind={kind ?? undefined} aria-pressed={one === day} disabled={one > today} aria-label={[say`Day ${i + 1}, ${fullDay(noon(one))}`, statusText(at), starts && say`Started`, ends && say`Ended`].filter(Boolean).join(". ")} onClick={() => setPicked(one)}>
              {i + 1}<span class="signs">{starts && <Heart />}{ends && <Apple />}{at === "fasted" && <Icon name="check" size={14} />}</span>
            </button>
          );
        })}
      </div>
      {day && status && (
        <Marking>
          <section>
            <h2>{say`Day ${days.indexOf(day) + 1}, ${fullDay(noon(day))}`}</h2>
            <p class="meta">{status === "paused" ? say`Your menses were during this day. If this fast is to be made up, mark it.` : statusText(status)}</p>
            <div class="chips" role="group" aria-label={say`This fast`}>
              {([["fasted", say`Fasted`], ["missed", say`To make up`], ["madeUp", say`Made up`]] as [Fast, string][]).map(([value, label]) => <button key={value} class="chip" aria-pressed={status === value} disabled={status === "soon"} onClick={() => change(value)}>{label}</button>)}
            </div>
            <DayNote notes={state.fastNotes} day={day} hint={say`Such as how the day went, or why you didn't fast`} save={(fastNotes) => saveTracker({ fastNotes })} />
          </section>
        </Marking>
      )}
      <Drawer title={say`Fasts to make up`} about={owed ? say`${owed} to make up` : say`None marked`}>
        <Marking>
          <ul>{marked.map((one) => <li key={one} class="between"><span>{date(noon(one).getTime())}</span><button class="quiet" aria-label={say`I made up the fast of ${date(noon(one).getTime())}`} onClick={() => { setFast(one, "madeUp"); cheer("done"); }}>{say`I made it up`}</button></li>)}</ul>
          {before > 0 && <div class="between"><span>{say`${before} from before`}</span><button class="quiet" onClick={repay}>{say`I made one up`}</button></div>}
          {state.repaid.length > 0 && <div class="between"><span class="meta">{say`Last one made up on ${date(noon(state.repaid.at(-1)!).getTime())}`}</span><button class="quiet" onClick={() => saveTracker({ repaid: state.repaid.slice(0, -1) })}>{say`Undo`}</button></div>}
          <label>{say`Fasts you still owe from before`}<input type="number" inputMode="numeric" min={0} max={MOST_OWED} value={before} onChange={(event) => { const typed = Math.min(MOST_OWED, Math.max(0, Math.floor(event.currentTarget.valueAsNumber || 0))); saveTracker({ owedBefore: typed, repaid: [] }); event.currentTarget.value = String(typed); }} /></label>
        </Marking>
      </Drawer>
      <Drawer title={say`When Ramadan is where you are`} about={say`${date(noon(first).getTime())}, ${length} days`}>
        <p class="meta">{say`The moon may be seen a day earlier or later where you are. Follow your local mosque, and set it here.`}</p>
        <Marking>
          <label>{say`First day of fasting`}<input type="date" required min={earliest} max={latest} value={first} onChange={({ currentTarget }) => { if (currentTarget.value >= earliest && currentTarget.value <= latest) setRamadan({ first: currentTarget.value }); else currentTarget.value = first; }} /></label>
          <label>{say`Days in the month`}<select value={length} onChange={(event) => setRamadan({ length: Number(event.currentTarget.value) as 29 | 30 })}><option value={29}>29</option><option value={30}>30</option></select></label>
        </Marking>
      </Drawer>
      <Marking><MensesPart /></Marking>
    </TrackerPage>
  );
}
