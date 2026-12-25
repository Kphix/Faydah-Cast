import { useEffect, useRef, useState } from "preact/hooks";
import type { Episode, Reminder } from "../../shared/types";
import { api } from "./api";
import { library, refreshLibrary } from "./library";
import { allowNotifications, needsInstalling, prepareNotifications } from "./notify";
import { goSignIn, Link } from "./router";
import { me } from "./state";
import { Icon, Problem } from "./ui";

const HOUR_MS = 3_600_000;
const when = (time: number | Date) => new Date(time).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function at(now: Date, daysAhead: number, hour: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead, hour);
}

function choices(now: Date): [string, Date][] {
  const tonight = at(now, 0, 20);
  return [
    ["In an hour", new Date(now.getTime() + HOUR_MS)],
    ...(tonight.getTime() - now.getTime() > HOUR_MS ? [["This evening", tonight] as [string, Date]] : []),
    ["Tomorrow morning", at(now, 1, 8)],
    ["Tomorrow evening", at(now, 1, 20)],
  ];
}

/** The value a date and time field expects, in the listener's own time. */
const fieldValue = (time: Date) => new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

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
    setDone(`${when(time)}. ${notified ? "We'll send a notification to this device." : `We'll email you.${needsInstalling() ? " To get a notification instead, add the app to your Home Screen from your Account page, then set reminders there." : ""}`}`);
  });

  return (
    <>
      <button class="mark quiet" aria-pressed={current !== undefined} onClick={open}><Icon name="bell" size={20} />{current ? "Reminder set" : "Remind me"}</button>
      <dialog class="sheet" ref={sheet} aria-label="Remind me">
        <h2>{done ? "Reminder set" : "Remind me"}</h2>
        {done ? <p role="status">{done}</p> : (
          <div class="choices">
            {current && <p class="meta">Set for {when(current.remindAt)}. Pick another time to change it.</p>}
            {choices(now).map(([label, time]) => <button key={label} class="quiet" onClick={() => set(time)}>{label}<span>{time.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span></button>)}
            <form class="inline" onSubmit={(event) => { event.preventDefault(); void set(new Date(custom)); }}>
              <label>Another time<input type="datetime-local" required min={fieldValue(now)} value={custom} onInput={(event) => setCustom(event.currentTarget.value)} /></label>
              <button class="primary">Set</button>
            </form>
          </div>
        )}
        {error && <Problem message={error} />}
        <hr />
        <div class="actions">
          <button class="quiet" onClick={() => sheet.current?.close()}>{done ? "Done" : "Close"}</button>
          {current && !done && <button class="quiet danger" onClick={() => run(async () => { await remove(episode.id); sheet.current?.close(); })}>Remove reminder</button>}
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
      <button class="quiet" aria-label={`Remove the reminder for ${reminder.title}`} onClick={() => remove(reminder.id).catch((problem: Error) => setError(problem.message))}>Remove</button>
    </li>
  );
}
