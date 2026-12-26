import { useEffect, useRef, useState } from "preact/hooks";
import type { Episode, Reminder } from "../../shared/types";
import { api } from "./api";
import { clockTime, dayAndTime, fieldTime } from "./format";
import { library, refreshLibrary } from "./library";
import { allowNotifications, needsInstalling, prepareNotifications } from "./notify";
import { goSignIn, Link } from "./router";
import { me } from "./state";
import { Icon, Problem } from "./ui";
import { say } from "./say";

const HOUR_MS = 3_600_000;
const when = (time: number | Date) => dayAndTime(Number(time));

function at(now: Date, daysAhead: number, hour: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead, hour);
}

function choices(now: Date): [string, Date][] {
  const tonight = at(now, 0, 20);
  return [
    [say`In an hour`, new Date(now.getTime() + HOUR_MS)],
    ...(tonight.getTime() - now.getTime() > HOUR_MS ? [[say`This evening`, tonight] as [string, Date]] : []),
    [say`Tomorrow morning`, at(now, 1, 8)],
    [say`Tomorrow evening`, at(now, 1, 20)],
  ];
}

async function remove(id: string) {
  await api(`/reminders/${id}`, { method: "DELETE" });
  await refreshLibrary();
}

export function RemindMe({ episode }: { episode: Episode }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(() => new Date());
  const [custom, setCustom] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = library.use().reminders.find((item) => item.id === episode.id && item.remindAt > Date.now());
  useEffect(() => { prepareNotifications().catch((problem) => console.warn("Notifications not ready:", problem)); }, []);

  const open = () => {
    if (!me.get()?.ready) return goSignIn();
    setNow(new Date());
    setDone(null);
    setError(null);
    sheet.current?.showModal();
  };
  const run = async (work: () => Promise<void>) => {
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError((problem as Error).message);
    }
  };
  const set = (time: Date) => run(async () => {
    const notified = await allowNotifications(); // First, while the tap still counts.
    await api(`/reminders/${episode.id}`, { method: "PUT", body: { at: time.getTime() } });
    await refreshLibrary();
    setDone(`${when(time)}. ${notified ? say`We'll send a notification to this device.` : needsInstalling() ? say`We'll email you. To get a notification instead, see Notifications on your You page.` : say`We'll email you.`}`);
  });

  return (
    <>
      <button class="mark quiet" aria-pressed={current !== undefined} onClick={open}><Icon name="bell" size={20} />{current ? say`Reminder set` : say`Remind me`}</button>
      <dialog class="sheet" ref={sheet} aria-label={say`Remind me`}>
        <h2>{done ? say`Reminder set` : say`Remind me`}</h2>
        {done ? <p role="status">{done}</p> : (
          <div class="choices">
            {current && <p class="meta">{say`Set for ${when(current.remindAt)}. Pick another time to change it.`}</p>}
            {choices(now).map(([label, time]) => <button key={label} class="quiet" onClick={() => set(time)}>{label}<span>{clockTime(time)}</span></button>)}
            <form class="inline" onSubmit={(event) => { event.preventDefault(); void set(new Date(custom)); }}>
              <label>{say`Another time`}<input type="datetime-local" required min={fieldTime(now)} value={custom} onInput={(event) => setCustom(event.currentTarget.value)} /></label>
              <button class="primary">{say`Set`}</button>
            </form>
          </div>
        )}
        {error && <Problem message={error} />}
        <hr />
        <div class="actions">
          <button class="quiet" onClick={() => sheet.current?.close()}>{done ? say`Done` : say`Close`}</button>
          {current && !done && <button class="quiet danger" onClick={() => run(async () => { await remove(episode.id); sheet.current?.close(); })}>{say`Remove reminder`}</button>}
        </div>
      </dialog>
    </>
  );
}

export function ReminderRow({ reminder }: { reminder: Reminder }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <li class="episode">
      <div class="about"><Link to={`/episode/${reminder.id}`} class="name">{reminder.title}</Link><p class="meta">{error ?? when(reminder.remindAt)}</p></div>
      <button class="quiet" aria-label={say`Remove the reminder for ${reminder.title}`} onClick={() => remove(reminder.id).catch((problem: Error) => setError(problem.message))}>{say`Remove`}</button>
    </li>
  );
}
