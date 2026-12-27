import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { DAYS_BACK, fallsOn, type Schedule } from "../../../shared/deeds";
import { addDays } from "../../../shared/prayer";
import type { Deed, MyDeeds } from "../../../shared/types";
import { api } from "../api";
import { cheer } from "../cheer";
import { clockTime, date } from "../format";
import { phoneState, prepareNotifications } from "../notify";
import { Remove } from "../OwnComments";
import { Link } from "../router";
import { locale, say } from "../say";
import { me, useApi } from "../state";
import { localDay } from "../tasbih";
import { Drawer, Empty, Icon, Loading, Problem, Slide, useTitle } from "../ui";
import { daily } from "../wording";

type Run = (work: () => Promise<unknown>) => Promise<boolean>;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const USUAL_MINUTE = 17 * 60;

const toMinute = (time: string) => { const [h, m] = time.split(":").map(Number); return h! * 60 + m!; };
const toTime = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const minuteText = (minute: number) => clockTime(new Date(Date.UTC(2000, 0, 1, 0, minute)), "UTC");
const noon = (day: string) => new Date(`${day}T12:00`);
const today = () => localDay(new Date());
/** 2 January 2000 was a Sunday. */
const weekday = (day: number, style: "short" | "long") => new Date(2000, 0, 2 + day).toLocaleDateString(locale, { weekday: style });

function whenText({ schedule, done }: Deed): string {
  if (schedule.every === "once") return done.length > 0 ? say`Done on ${date(noon(done.at(-1)!).getTime())}` : date(noon(schedule.day).getTime());
  if (schedule.every === "month") return say`Every month, on day ${schedule.day}`;
  return schedule.days.length === 7 ? say`Every day` : new Intl.ListFormat(locale, { type: "unit" }).format(schedule.days.map((day) => weekday(day, "short")));
}
const about = (deed: Deed) => (deed.minute === null || isFinished(deed) ? whenText(deed) : say`${whenText(deed)}, reminder at ${minuteText(deed.minute)}`);

const isFinished = ({ schedule, done }: Deed) => schedule.every === "once" && done.length > 0;
/** One planned for a single day waits until it is done. The others come round again. */
const isForToday = ({ schedule, done }: Deed, day: string) =>
  done.includes(day) || (schedule.every === "once" ? done.length === 0 && schedule.day <= day : fallsOn(schedule, day));

function DeedForm({ deed, run, onDone }: { deed?: Deed; run: Run; onDone: () => void }) {
  const [message, setMessage] = useState(deed?.message ?? "");
  const [note, setNote] = useState(deed?.note ?? "");
  const [schedule, setSchedule] = useState<Schedule>(deed?.schedule ?? { every: "once", day: today() });
  const [minute, setMinute] = useState<number | null>(deed ? deed.minute : USUAL_MINUTE);
  const [busy, setBusy] = useState(false);
  const every = (kind: string): Schedule =>
    kind === "once" ? { every: "once", day: today() } : kind === "month" ? { every: "month", day: new Date().getDate() } : { every: "week", days: kind === "day" ? EVERY_DAY : [new Date().getDay()] };
  const [kind, setKind] = useState(schedule.every === "week" && schedule.days.length === 7 ? "day" : schedule.every);
  const isPast = schedule.every === "once" && minute !== null && new Date(`${schedule.day}T${toTime(minute)}`).getTime() <= Date.now();
  const save = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    const body = { message, note, schedule, minute, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    if (await run(() => (deed ? api(`/deeds/${deed.id}`, { method: "PUT", body }) : api("/deeds", { method: "POST", body })))) onDone();
    else setBusy(false);
  };
  return (
    <form class="deed-form" onSubmit={save}>
      <label>{say`What would you like to do?`}<input required maxLength={120} dir="auto" value={message} onInput={(event) => setMessage(event.currentTarget.value)} /></label>
      {!deed && <Slide class="topics" label={say`Ideas`}>{daily.deeds.ideas.map((idea) => <button key={idea} type="button" class="quiet" aria-pressed={message === idea} onClick={() => setMessage(idea)}>{idea}</button>)}</Slide>}
      <label>{say`How often`}
        <select value={kind} onChange={(event) => { const next = event.currentTarget.value; setKind(next); setSchedule(every(next)); }}>
          <option value="once">{say`One time`}</option><option value="day">{say`Every day`}</option><option value="week">{say`Some days of the week`}</option><option value="month">{say`Every month`}</option>
        </select>
      </label>
      {schedule.every === "once" && <label>{say`Which day`}<input type="date" required value={schedule.day} onInput={(event) => setSchedule({ every: "once", day: event.currentTarget.value })} /></label>}
      {schedule.every === "month" && <label>{say`Day of the month`}<select value={schedule.day} onChange={(event) => setSchedule({ every: "month", day: Number(event.currentTarget.value) })}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>{schedule.day > 28 && <span class="meta">{say`In a shorter month, it's the last day.`}</span>}</label>}
      {schedule.every === "week" && kind === "week" && (
        <div class="weekdays" role="group" aria-label={say`Days of the week`}>
          {EVERY_DAY.map((day) => {
            const on = schedule.days.includes(day);
            return <button key={day} type="button" aria-pressed={on} aria-label={weekday(day, "long")} onClick={() => setSchedule({ every: "week", days: on ? schedule.days.filter((one) => one !== day) : [...schedule.days, day].sort() })}>{weekday(day, "short")}</button>;
          })}
        </div>
      )}
      <div class="daily-reminder">
        <label class="check"><input type="checkbox" checked={minute !== null} onChange={(event) => setMinute(event.currentTarget.checked ? USUAL_MINUTE : null)} />{say`Remind me`}</label>
        {minute !== null && <input type="time" required aria-label={say`Time of the reminder`} value={toTime(minute)} onChange={(event) => { if (event.currentTarget.value) setMinute(toMinute(event.currentTarget.value)); }} />}
      </div>
      {isPast && <p class="meta">{say`That time has passed, so no reminder will come.`}</p>}
      <label>{say`Note (optional)`}<textarea rows={2} maxLength={1000} dir="auto" placeholder={say`Who, where, or what to bring`} value={note} onInput={(event) => setNote(event.currentTarget.value)} /></label>
      <div class="actions"><button class="primary" disabled={busy || (schedule.every === "week" && schedule.days.length === 0)}>{say`Save`}</button><button type="button" class="quiet" onClick={onDone}>{say`Cancel`}</button></div>
    </form>
  );
}

type Mark = (deed: Deed, day: string, done: boolean) => void;

/** The last week, so a day they forgot to mark can still be marked. */
function LastDays({ deed, mark }: { deed: Deed; mark: Mark }) {
  const days = Array.from({ length: DAYS_BACK }, (_, i) => addDays(today(), i + 1 - DAYS_BACK));
  return (
    <>
      <p class="meta">{say`Tap a day you did it.`}</p>
      <div class="weekdays" role="group" aria-label={say`The last 7 days`}>
        {days.map((day) => {
          const done = deed.done.includes(day);
          return <button key={day} aria-pressed={done} aria-label={noon(day).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })} onClick={() => mark(deed, day, !done)}>{weekday(noon(day).getDay(), "short")}<b>{noon(day).getDate()}</b></button>;
        })}
      </div>
    </>
  );
}

function DeedDetails({ deed, open, run, mark }: { deed: Deed; open: boolean; run: Run; mark: Mark }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <DeedForm deed={deed} run={run} onDone={() => setEditing(false)} />;
  return (
    <>
      {deed.note && <p class="prose" dir="auto">{deed.note}</p>}
      {open && deed.schedule.every !== "once" && <LastDays deed={deed} mark={mark} />}
      {deed.schedule.every !== "once" && deed.done.length > 0 && <p class="meta">{say`Times done: ${deed.done.length}. Last on ${date(noon(deed.done.at(-1)!).getTime())}.`}</p>}
      <div class="actions">
        {open && <button class="quiet" onClick={() => setEditing(true)}>{say`Edit`}</button>}
        <Remove label={say`Delete good deed: ${deed.message}`} onRemove={() => run(() => api(`/deeds/${deed.id}`, { method: "DELETE" }))} />
      </div>
    </>
  );
}

function ReminderHelp({ deeds }: { deeds: Deed[] }) {
  const phone = phoneState.use();
  const who = me.use();
  if (!deeds.some((deed) => deed.minute !== null && !isFinished(deed))) return null;
  if (who?.muted) return <p class="meta">{say`Your notifications are muted, so these won't come.`} <Link to="/account">{say`Change it on your You page`}</Link></p>;
  return phone === "on" || phone === "checking" ? null : <p class="meta">{say`These come as notifications, which are off on this device.`} <Link to="/notifications">{say`Turn on notifications`}</Link></p>;
}

/** On the Daily page, for members and anyone who could become one. */
export function DeedsTile() {
  const who = me.use();
  if (!brand.features.deeds || !(who?.paying || who?.canBuy)) return null;
  return <li><Icon name="seedling" size={28} /><Link to="/daily/deeds" class="name">{daily.deeds.name}</Link><p class="meta">{daily.deeds.about}</p></li>;
}

export function DeedsPage() {
  const { name } = daily.deeds;
  useTitle(name);
  const who = me.use()!;
  const { data, error, reload } = useApi<MyDeeds>("/deeds");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { prepareNotifications().catch((failure) => console.warn("Notifications not ready:", failure)); }, []);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const { open, deeds } = data;
  const run: Run = (work) => work().then(() => { setProblem(null); reload(); return true; }, (failure: Error) => { setProblem(failure.message); return false; });
  const mark: Mark = async (deed, day, done) => { if (await run(() => api(`/deeds/${deed.id}/done`, { method: "PUT", body: { day, done } })) && done) cheer("done"); };

  const day = today();
  const forToday = open ? deeds.filter((deed) => isForToday(deed, day)) : [];
  const [finished, planned] = [deeds.filter(isFinished), deeds.filter((deed) => !isFinished(deed))];
  const all = deeds.flatMap(({ done }) => done);
  const lately = all.filter((one) => one > addDays(day, -DAYS_BACK)).length;
  const drawers = (list: Deed[]) => list.map((deed) => <Drawer key={deed.id} title={deed.message} about={about(deed)}><DeedDetails deed={deed} open={open} run={run} mark={mark} /></Drawer>);
  return (
    <div class="narrow deeds">
      <h1>{name}</h1>
      {!open && <p>{say`This is for members.`} {who.canBuy && <Link to="/upgrade">{say`See membership`}</Link>}</p>}
      <p class="meta">{say`Only you see these in ${brand.name}. They aren't shown to the publisher.`}</p>
      {problem && <Problem message={problem} />}
      {open && (adding ? <DeedForm run={run} onDone={() => setAdding(false)} /> : <div class="actions"><button class="primary" onClick={() => setAdding(true)}>{say`Add a good deed`}</button></div>)}
      {open && deeds.length === 0 && !adding && <Empty title={say`Nothing planned yet`}>{say`Add something small, such as calling family, and choose when to be reminded.`}</Empty>}
      {open && deeds.length > 0 && (
        <section>
          <h2>{say`Today`}</h2>
          {forToday.length === 0 ? <p class="meta">{say`Nothing planned for today.`}</p> : (
            <ul class="episodes">
              {forToday.map((deed) => {
                const done = deed.done.includes(day);
                return (
                  <li key={deed.id} class="episode">
                    <button class="round tickbox" aria-pressed={done} aria-label={say`Done today: ${deed.message}`} onClick={() => mark(deed, day, !done)}><span>{done && <Icon name="check" size={18} />}</span></button>
                    <div class="about"><strong dir="auto">{deed.message}</strong>{deed.note && <p class="meta one-line" dir="auto">{deed.note}</p>}{deed.schedule.every === "once" && deed.schedule.day < day && !done && <p class="meta">{say`Planned for ${date(noon(deed.schedule.day).getTime())}`}</p>}</div>
                  </li>
                );
              })}
            </ul>
          )}
          <ReminderHelp deeds={deeds} />
        </section>
      )}
      {all.length > 0 && <dl class="figures progress"><div><dt>{say`Done in the last 7 days`}</dt><dd>{lately.toLocaleString(locale)}</dd></div><div><dt>{say`Done in all`}</dt><dd>{all.length.toLocaleString(locale)}</dd></div></dl>}
      {planned.length > 0 && <section><h2>{say`Everything you planned`}</h2>{drawers(planned)}</section>}
      {finished.length > 0 && <section><h2>{say`Completed`}</h2>{drawers(finished)}</section>}
    </div>
  );
}
