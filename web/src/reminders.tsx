import { useEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { listenTimes } from "../../brand/listenTimes";
import type { Episode, Reminder } from "../../shared/types";
import { api } from "./api";
import { toMinute, toTime } from "./ReminderParts";
import { clockTime, dayAndTime, fieldTime } from "./format";
import { library, refreshLibrary } from "./library";
import { allowNotifications, needsInstalling, prepareNotifications } from "./notify";
import { levelOpen } from "./levels";
import { goSignIn, Link } from "./router";
import { locale, say } from "./say";
import { me, Store } from "./state";
import { Icon, Problem } from "./ui";
import { moments } from "./wording";

const HOUR_MS = 3_600_000;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];

/** Its time has come, whether or not the list was fetched since. */
export const isDue = (item: Reminder) => item.isDue || item.remindAt <= Date.now();
const waiting = (item: Reminder) => item.remindAt > Date.now();

// 4 January 2026 was a Sunday.
const dayName = (day: number, weekday: "short" | "long") => new Date(2026, 0, 4 + day).toLocaleDateString(locale, { weekday });
const isSame = (a: number[], b: number[]) => a.join() === b.join();

/** Every day at 8:00 PM, or the one day it comes. */
function describe({ remindAt, days }: Pick<Reminder, "remindAt" | "days">): string {
  if (!days) return dayAndTime(remindAt);
  const time = clockTime(new Date(remindAt));
  if (isSame(days, EVERY_DAY)) return say`Every day at ${time}`;
  if (isSame(days, MONDAY_TO_FRIDAY)) return say`Monday to Friday at ${time}`;
  return say`${days.map((day) => dayName(day, "short")).join(say`, `)} at ${time}`;
}

/** The same in a few words, for under a picture: when it comes next. */
function shortly({ remindAt, days }: Reminder): string {
  const at = new Date(remindAt);
  const time = clockTime(at);
  if (days && isSame(days, EVERY_DAY)) return say`Daily, ${time}`;
  if (at.toDateString() === new Date().toDateString()) return say`Today, ${time}`;
  const isSoon = remindAt - Date.now() < 6 * 24 * HOUR_MS;
  return at.toLocaleDateString(locale, isSoon ? { weekday: "short" } : { day: "numeric", month: "short" }) + say`, ` + time;
}

/** The episode whose time is being chosen. One sheet serves every button. */
const choosing = new Store<Episode | null>(null);

/** On every episode. It says when they'll be reminded, or offers to set a time. */
export function TimeButton({ episode, large = false }: { episode: Episode; large?: boolean }) {
  const current = library.use().reminders.find((item) => item.id === episode.id && waiting(item));
  if (!brand.features.reminders) return null;
  const label = current ? shortly(current) : say`Set a time`;
  return (
    <button class={large ? "mark quiet" : "mark when"} aria-pressed={current !== undefined} aria-label={large ? undefined : `${label}: ${episode.title}`} onClick={() => (me.get()?.ready ? choosing.set(episode) : goSignIn())}>
      <Icon name="bell" size={large ? 20 : 16} />{label}
    </button>
  );
}

export function TimeSheet() {
  const episode = choosing.use();
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (episode) sheet.current?.showModal(); }, [episode]);
  return (
    <dialog class="sheet" ref={sheet} aria-label={say`Set a time to listen`} onClose={() => choosing.set(null)}>
      {episode && <Choose key={episode.id} episode={episode} close={() => sheet.current?.close()} />}
    </dialog>
  );
}

type Often = "once" | "daily" | "weekdays" | "days";

/** Where the choices start: what they set before, or this evening. */
function startWith(episode: Episode, current: Reminder | undefined) {
  const evening = new Date();
  evening.setHours(20, 0, 0, 0);
  if (evening.getTime() < Date.now()) evening.setDate(evening.getDate() + 1);
  const [date, time] = fieldTime(current ? new Date(current.remindAt) : evening).split("T") as [string, string];
  const days = current ? current.days : episode.isInvocation ? EVERY_DAY : null; // Dhikr is for every day.
  const often: Often = !days ? "once" : isSame(days, EVERY_DAY) ? "daily" : isSame(days, MONDAY_TO_FRIDAY) ? "weekdays" : "days";
  return { date, time, often, days: days ?? [], moment: current ? current.moment : null };
}

function Choose({ episode, close }: { episode: Episode; close: () => void }) {
  const who = me.use();
  const { reminders } = library.use();
  const current = reminders.find((item) => item.id === episode.id && waiting(item));
  const [choice, setChoice] = useState(() => startWith(episode, current));
  const [done, setDone] = useState<{ when: string; how: string; canTurnOn: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { prepareNotifications().catch((problem) => console.warn("Notifications not ready:", problem)); }, []);
  const change = (part: Partial<typeof choice>) => { setError(null); setChoice({ ...choice, ...part }); };
  const { date, time, often, days, moment } = choice;

  /** Today if that time is still to come, or else tomorrow. */
  const dayFor = (wanted: string) => {
    const now = new Date();
    if (toMinute(wanted) <= now.getHours() * 60 + now.getMinutes()) now.setDate(now.getDate() + 1);
    return fieldTime(now).split("T")[0]!;
  };
  const pick = ({ id, usually }: (typeof moments)[number]) => {
    // The time they gave this part of the day before is a better guess than ours.
    const before = reminders.find((item) => item.moment === id);
    const at = before ? fieldTime(new Date(before.remindAt)).split("T")[1]! : usually;
    change({ moment: id, time: at, date: dayFor(at) });
  };
  const inAnHour = () => {
    const [day, at] = fieldTime(new Date(Date.now() + HOUR_MS)).split("T") as [string, string];
    change({ moment: null, often: "once", date: day, time: at });
  };
  const run = async (work: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await work();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = () => run(async () => {
    const chosen = { once: null, daily: EVERY_DAY, weekdays: MONDAY_TO_FRIDAY, days }[often];
    const notified = (await allowNotifications()) && !who?.muted; // First, while the tap still counts.
    await api(`/reminders/${episode.id}`, {
      method: "PUT",
      body: chosen
        ? { days: chosen, minute: toMinute(time), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, moment }
        : { at: new Date(`${date}T${time}`).getTime(), moment },
    });
    await refreshLibrary();
    const set = library.get().reminders.find((item) => item.id === episode.id);
    setDone({
      when: set ? describe(set) : "",
      how: notified ? say`We'll send a notification to this device.` : chosen ? say`It will be waiting at the top of your home page.` : needsInstalling() ? say`We'll email you. To get a notification instead, see Notifications on your You page.` : say`We'll email you.`,
      canTurnOn: !notified && chosen !== null,
    });
  });
  const remove = () => run(async () => {
    await api(`/reminders/${episode.id}`, { method: "DELETE" });
    await refreshLibrary();
    close();
  });

  if (done) return (
    <>
      <h2>{say`Your time is set`}</h2>
      <p role="status"><strong>{done.when}</strong><br />{done.how}</p>
      {done.canTurnOn && <p class="meta">{who?.muted ? <>{say`Your notifications are muted, so these won't come.`} <Link to="/account" onClickCapture={close}>{say`Change it on your You page`}</Link></> : <>{say`These come as notifications, which are off on this device.`} <Link to="/notifications" onClickCapture={close}>{say`Turn on notifications`}</Link></>}</p>}
      <div class="actions"><button class="primary" onClick={close}>{say`Done`}</button></div>
    </>
  );
  const isLocked = listenTimes.tier !== "free" && !levelOpen(who, listenTimes.tier);
  const chip = (label: string, isOn: boolean, onClick: () => void) => <button key={label} type="button" class="chip" aria-pressed={isOn} onClick={onClick}>{label}</button>;
  return (
    <>
      <h2>{say`When would you like to listen?`}</h2>
      <p class="meta">{episode.title}</p>
      {isLocked ? <p>{say`This is for members.`} {who?.canBuy && <Link to="/upgrade" onClickCapture={close}>{say`Membership`}</Link>}</p> : (
        <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <div class="chips" role="group" aria-label={say`Part of the day`}>
            {chip(say`In an hour`, false, inAnHour)}
            {moments.map((one) => chip(one.name, moment === one.id, () => pick(one)))}
          </div>
          <div class="day-time">
            {often === "once" && <label>{say`Date`}<input type="date" required min={fieldTime(new Date()).split("T")[0]} value={date} onInput={(event) => change({ date: event.currentTarget.value })} /></label>}
            <label>{say`Time`}<input type="time" required value={time} onInput={(event) => change({ time: event.currentTarget.value })} /></label>
          </div>
          <div class="chips" role="group" aria-label={say`How often`}>
            {chip(say`Just once`, often === "once", () => change({ often: "once", date: dayFor(time || "20:00") }))}
            {chip(say`Every day`, often === "daily", () => change({ often: "daily" }))}
            {chip(say`Monday to Friday`, often === "weekdays", () => change({ often: "weekdays" }))}
            {chip(say`Choose days`, often === "days", () => change({ often: "days" }))}
          </div>
          {often === "days" && (
            <div class="week" role="group" aria-label={say`Choose days`}>
              {EVERY_DAY.map((day) => <button key={day} type="button" class="chip" aria-pressed={days.includes(day)} aria-label={dayName(day, "long")} onClick={() => change({ days: EVERY_DAY.filter((one) => (one === day) !== days.includes(one)) })}>{new Date(2026, 0, 4 + day).toLocaleDateString(locale, { weekday: "narrow" })}</button>)}
            </div>
          )}
          <button class="primary" disabled={busy || (often === "days" && days.length === 0)}>{say`Set this time`}</button>
        </form>
      )}
      {error && <Problem message={error} />}
      <div class="actions">
        <button class="quiet" onClick={close}>{say`Close`}</button>
        {current && <button class="quiet danger" disabled={busy} onClick={remove}>{say`Remove reminder`}</button>}
      </div>
    </>
  );
}

/** One line of their listening plan. */
export const ReminderRow = ({ reminder }: { reminder: Reminder }) => {
  const moment = moments.find(({ id }) => id === reminder.moment);
  return (
    <li class="episode">
      <div class="about"><Link to={`/episode/${reminder.id}`} class="name">{reminder.title}</Link><p class="meta">{moment && `${moment.name} · `}{describe(reminder)}</p></div>
      <button class="quiet" aria-label={say`Change the time for ${reminder.title}`} onClick={() => choosing.set(reminder)}>{say`Change`}</button>
    </li>
  );
};
