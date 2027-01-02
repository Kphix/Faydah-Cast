import { useMemo, useState } from "preact/hooks";
import { addDays } from "../../../shared/prayer";
import { dayTotals, type Mark, PRAYERS, type Prayer, solatOwed, solatStatus, type Status, spellsOn, streaks, type Tracker, windowsFor } from "../../../shared/tracker";
import { cheer } from "../cheer";
import { ClockNote } from "../ClockNote";
import { prayerTime, rightNow } from "../clock";
import { date, fullDay } from "../format";
import { Moon } from "../Moon";
import { readChoice } from "../prayer";
import { locale, say, translate } from "../say";
import { localDay } from "../tasbih";
import { saveTracker, tracker, useNow } from "../tracker";
import { Apple, DayNote, Heart, Marking, MensesPart, noon, TrackerPage } from "../trackerParts";
import { Drawer, Icon, useTitle } from "../ui";
import { where } from "../where";
import { WherePicker } from "../WherePicker";
import { daily } from "../wording";

const statusText = (status: Status): string => ({
  prayed: say`Prayed on time`, late: say`Prayed late`, missed: say`To make up`, madeUp: say`Made up`,
  paused: say`Paused`, partly: say`Part of its time was in your menses`, soon: say`Not yet`, open: say`Not marked`,
})[status];
const isDone = (status: Status) => status === "prayed" || status === "late" || status === "madeUp";

function mark(day: string, prayer: Prayer, value: Mark | null) {
  const { solat } = tracker.get();
  const { [prayer]: _, ...others } = solat[day] ?? {};
  const marks = value ? { ...others, [prayer]: value } : others;
  const { [day]: __, ...rest } = solat;
  saveTracker({ solat: Object.keys(marks).length ? { ...rest, [day]: marks } : rest });
}

function PrayerRow({ day, prayer, status, time, onMark }: { day: string; prayer: Prayer; status: Status; time: string | null; onMark: (value: Mark | null) => void }) {
  const name = daily.prayer.names[prayer];
  const done = isDone(status);
  const choices: [Mark, string][] = [["prayed", say`Prayed on time`], ["late", say`Prayed late`], ["missed", say`To make up`], ["madeUp", say`Made up`]];
  return (
    <li class="solat" data-status={status}>
      <details name="solat" key={day}>
        <summary aria-label={say`${name}: ${statusText(status)}. More choices`}><span class="about"><strong>{name}</strong><span class="meta">{time && status !== "paused" ? `${time} · ` : ""}{statusText(status)}</span></span></summary>
        <div class="chips" role="group" aria-label={name}>
          {choices.map(([value, label]) => <button key={value} class="chip" aria-pressed={status === value} disabled={status === "soon"} onClick={() => onMark(status === value ? null : value)}>{label}</button>)}
        </div>
      </details>
      <button class="tick" aria-pressed={done} aria-label={say`I prayed ${name}`} disabled={status === "soon"} onClick={() => onMark(done ? null : status === "missed" ? "madeUp" : "prayed")}>{done && <Icon name="check" />}</button>
    </li>
  );
}

type Windows = (day: string) => ReturnType<typeof windowsFor>;

function DayButton({ state, day, today, chosen, windows, label, choose }: { state: Tracker; day: string; today: string; chosen: string; windows: Windows; label: string; choose: (day: string) => void }) {
  const { kind, starts, ends } = spellsOn(state, day, Date.now());
  const { prayed, asked } = dayTotals(state, day, () => windows(day));
  const isPaused = asked === 0;
  const about = [fullDay(noon(day)), isPaused ? say`Paused` : say`${prayed} of ${asked} prayed`, starts && say`Started`, ends && say`Ended`].filter(Boolean).join(". ");
  return (
    <button class="tracked" data-kind={kind ?? undefined} aria-pressed={day === chosen} aria-label={about} disabled={day > today} onClick={() => choose(day)}>
      <span>{label}</span><Moon part={asked ? Math.min(1, prayed / asked) : 0} /><span class="signs">{starts && <Heart />}{ends && <Apple />}</span>
    </button>
  );
}

function Month({ state, chosen, today, windows, choose }: { state: Tracker; chosen: string; today: string; windows: Windows; choose: (day: string) => void }) {
  const [month, setMonth] = useState(chosen.slice(0, 7));
  const first = `${month}-01`;
  const [year, number] = month.split("-").map(Number) as [number, number];
  const count = new Date(year, number, 0).getDate();
  const move = (by: number) => setMonth(localDay(new Date(year, number - 1 + by, 1)).slice(0, 7));
  return (
    <>
      <div class="between">
        <button class="quiet" aria-label={say`Month before`} onClick={() => move(-1)}><span class="chevron back-one"><Icon name="down" /></span></button>
        <strong>{noon(first).toLocaleDateString(locale, { month: "long", year: "numeric" })}</strong>
        <button class="quiet" aria-label={say`Month after`} disabled={month >= today.slice(0, 7)} onClick={() => move(1)}><span class="chevron"><Icon name="down" /></span></button>
      </div>
      <div class="tracked-month">
        {Array.from({ length: count }, (_, i) => {
          const day = addDays(first, i);
          return <div key={day} style={i === 0 ? { gridColumnStart: noon(day).getDay() + 1 } : undefined}><DayButton state={state} day={day} today={today} chosen={chosen} windows={windows} label={String(i + 1)} choose={choose} /></div>;
        })}
      </div>
    </>
  );
}

export function SolatPage() {
  const { name, about, milestones } = daily.solat;
  useTitle(name);
  const state = tracker.use();
  const here = where.use();
  const now = useNow();
  const today = localDay(now);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const windows = useMemo(() => {
    const choice = readChoice();
    const known = new Map<string, ReturnType<typeof windowsFor>>();
    return (one: string) => {
      let found = known.get(one);
      if (!found) known.set(one, found = windowsFor(one, here, choice));
      return found;
    };
  }, [here]);
  const streak = useMemo(() => streaks(state, today, windows), [state.solat, state.spells, state.menses, today, windows]);
  const owed = solatOwed(state);
  const next = milestones.find((days) => days > streak.now);
  const isPausedNow = state.menses && state.spells.some(({ kind, end }) => kind === "menses" && end === null);
  const isFinished = (one: string) => { const { prayed, asked } = dayTotals(tracker.get(), one, () => windows(one)); return asked > 0 && prayed >= asked; };
  const change = (prayer: Prayer, value: Mark | null) => {
    const before = isFinished(day);
    mark(day, prayer, value);
    if (!before && isFinished(day)) cheer("done");
  };
  const choose = (one: string) => setPicked(one === today ? null : one);

  return (
    <TrackerPage name={name} about={about}>
      <section class="streak" aria-label={say`Your streak`}>
        <Moon part={next ? streak.now / next : 1} />
        <div>
          <strong>{streak.now === 1 ? say`One day in a row` : say`${streak.now} days in a row`}</strong>
          <p class="meta">{isPausedNow ? say`Paused, and kept safe for you.` : next ? say`${next - streak.now} more to reach ${next}` : say`You passed every mark.`}{streak.best > streak.now && ` · ${say`Best: ${streak.best}`}`}</p>
        </div>
      </section>
      <div class="week">{Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((one) => <DayButton key={one} state={state} day={one} today={today} chosen={day} windows={windows} label={noon(one).toLocaleDateString(locale, { weekday: "short" })} choose={choose} />)}</div>
      <Marking>
        <section>
          <h2>{day === today ? say`Today` : fullDay(noon(day))}</h2>
          <ClockNote />
          <ul class="solats">
            {PRAYERS.map((prayer) => {
              const window = windows(day)[prayer];
              return <PrayerRow key={prayer} day={day} prayer={prayer} status={solatStatus(state, day, prayer, window, rightNow())} time={here ? prayerTime(window.opens) : null} onMark={(value) => change(prayer, value)} />;
            })}
          </ul>
          <DayNote notes={state.solatNotes} day={day} hint={say`Such as when you prayed, or what held you back`} save={(solatNotes) => saveTracker({ solatNotes })} />
        </section>
      </Marking>
      <Drawer title={say`Calendar`} about={say`Any day, back as far as you like`}>
        <Month state={state} chosen={day} today={today} windows={windows} choose={choose} />
        <p class="meta">{say`The moon fills as you mark your five solat.`}</p>
        {state.menses && <p class="meta legend"><span><Heart /> {say`Started`}</span><span><Apple /> {say`Ended`}</span><span data-kind="menses">{say`Menses`}</span><span data-kind="istihadah">{say`Istihadah`}</span></p>}
      </Drawer>
      <Drawer title={say`Solat to make up`} about={owed.length ? say`${owed.length} to make up` : say`None marked`}>
        <p class="meta">{say`Solat you mark as "To make up" wait here until you've prayed them.`}</p>
        <Marking><ul>{owed.map((one) => <li key={`${one.day}.${one.prayer}`} class="between"><span>{daily.prayer.names[one.prayer]}<span class="meta"> · {date(noon(one.day).getTime())}</span></span><button class="quiet" aria-label={say`I made up ${daily.prayer.names[one.prayer]}, ${date(noon(one.day).getTime())}`} onClick={() => mark(one.day, one.prayer, "madeUp")}>{say`I made it up`}</button></li>)}</ul></Marking>
      </Drawer>
      <Drawer title={say`Your place`} about={here ? translate(here.name) : say`Choose it to see each solat's time`}><WherePicker /></Drawer>
      <Marking><MensesPart /></Marking>
    </TrackerPage>
  );
}
