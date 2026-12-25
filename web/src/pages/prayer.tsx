import { useEffect, useState } from "preact/hooks";
import { daily } from "../../../brand/daily";
import { type Choice, keepChoice, type Method, readChoice, timesFor } from "../prayer";
import { Link } from "../router";
import { useTitle } from "../ui";
import { where } from "../where";
import { WherePicker } from "../WherePicker";

export const clockTime = (at: Date) => at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
export function until(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && `${hours} hr`, (rest || !hours) && `${rest} min`].filter(Boolean).join(" ");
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
  };
  const { names, methods } = daily.prayer;
  return (
    <div class="narrow">
      <p><Link to="/daily">{daily.title}</Link></p>
      <h1>{daily.prayer.name}</h1>
      <p class="meta">{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
      <WherePicker />
      {here && today.length === 0 && <p>The sun doesn't rise and set there today, so the times can't be worked out. Follow your local mosque.</p>}
      {next && <p class="next-prayer"><strong>{names[next.name]}</strong> in {until(next.at.getTime() - now.getTime())}</p>}
      {today.length > 0 && <dl class="facts prayers">{today.map(({ name, at }) => <div key={name} aria-current={next?.at.getTime() === at.getTime() ? "true" : undefined}><dt>{names[name]}</dt><dd>{clockTime(at)}</dd></div>)}</dl>}
      {here && (
        <>
          <label>How it's worked out<select value={choice.method} onChange={(event) => change({ method: event.currentTarget.value as Method })}>{Object.entries(methods).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label class="check"><input type="checkbox" checked={choice.laterAsr} onChange={(event) => change({ laterAsr: event.currentTarget.checked })} />Later Asr (Hanafi)</label>
          <p class="meta">These times are calculated and shown in your device's time zone. Your mosque's timetable may differ by a few minutes, so follow it where you can.</p>
        </>
      )}
    </div>
  );
}
