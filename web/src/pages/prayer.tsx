import { useEffect, useState } from "preact/hooks";
import { daily } from "../wording";
import { clockTime, fullDay } from "../format";
import { type Choice, keepChoice, type Method, readChoice, timesFor } from "../prayer";
import { useTitle } from "../ui";
import { where } from "../where";
import { alerts } from "../alerts";
import { AlertsDrawer, AlertsPlaceNote, followPlace } from "../PrayerAlerts";
import { CalendarLink } from "./calendar";
import { WherePicker } from "../WherePicker";
import { rich, say } from "../say";

export function until(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && say`${hours} hr`, (rest || !hours) && say`${rest} min`].filter(Boolean).join(" ");
}

/** Today's times and the next prayer, kept up to date while it is on screen. */
export function usePrayers(choice: Choice) {
  const here = where.use();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const today = here ? timesFor(here, now, choice) : [];
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const next = here && [...today, ...timesFor(here, tomorrow, choice)].find(({ name, at }) => name !== "sunrise" && at > now);
  return { here, now, today, next };
}

export function PrayerPage() {
  useTitle(daily.prayer.name);
  const [choice, setChoice] = useState<Choice>(readChoice);
  const { here, now, today, next } = usePrayers(choice);
  const change = (part: Partial<Choice>) => {
    const next = { ...choice, ...part };
    keepChoice(next);
    setChoice(next);
    followPlace();
  };
  const { names, methods } = daily.prayer;
  return (
    <div class="narrow">
      <h1>{daily.prayer.name}</h1>
      <p class="meta">{fullDay(now)}</p>
      <WherePicker note={alerts.use() ? AlertsPlaceNote() : undefined} onPick={followPlace} />
      {here && today.length === 0 && <p>{say`The sun doesn't rise and set there today, so the times can't be worked out. Follow your local mosque.`}</p>}
      {next && <p class="next-prayer">{rich`${<strong>{names[next.name]}</strong>} in ${until(next.at.getTime() - now.getTime())}`}</p>}
      {today.length > 0 && <dl class="facts prayers">{today.map(({ name, at }) => <div key={name} aria-current={next?.at.getTime() === at.getTime() ? "true" : undefined}><dt>{names[name]}</dt><dd>{clockTime(at)}</dd></div>)}</dl>}
      <AlertsDrawer />
      <CalendarLink />
      {here && (
        <>
          <label>{say`How it's worked out`}<select value={choice.method} onChange={(event) => change({ method: event.currentTarget.value as Method })}>{Object.entries(methods).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label class="check"><input type="checkbox" checked={choice.laterAsr} onChange={(event) => change({ laterAsr: event.currentTarget.checked })} />{say`Later Asr (Hanafi)`}</label>
          <p class="meta">{say`These times are calculated and shown in your device's time zone. Your mosque's timetable may differ by a few minutes, so follow it where you can.`}</p>
        </>
      )}
    </div>
  );
}
