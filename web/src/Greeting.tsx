import { useEffect, useState } from "preact/hooks";
import { greetings, hello, specialDay, type TimeOfDay } from "../../brand/greetings";
import { timeOfDay } from "./dawn";

async function place(): Promise<[number, number] | null> {
  const { default: zones } = await import("./zones.json");
  return (zones as unknown as Record<string, [number, number]>)[Intl.DateTimeFormat().resolvedOptions().timeZone] ?? null;
}

export function Greeting({ name }: { name: string | null }) {
  const [now] = useState(() => new Date());
  const [time, setTime] = useState<TimeOfDay | null>(null);
  useEffect(() => { place().catch(() => null).then((where) => setTime(timeOfDay(now, where))); }, [now]);
  if (!time) return <header class="greeting"><p>&nbsp;</p><h1>&nbsp;</h1><p>&nbsp;</p></header>;
  const special = specialDay?.weekday === now.getDay() && (time === "morning" || time === "afternoon");
  const { question } = greetings[time];
  const compliments = special ? specialDay!.compliments : greetings[time].compliments;
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
  // A special day comes once a week, so its lines take turns by the week.
  const turn = special ? Math.floor(day / 7) : day;
  return (
    <header class="greeting">
      <p>{hello}{name && `, ${name}`}</p>
      <h1>{compliments[turn % compliments.length]}</h1>
      <p>{question}</p>
    </header>
  );
}
