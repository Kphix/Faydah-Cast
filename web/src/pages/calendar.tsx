import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { type Block, dayOf, isFriday, LENGTHS, minuteOf, outsideInYear, type Plan, type Slot, SLOTS, startsBetween, usualPrayers, type Wanted } from "../../../shared/prayer";
import type { CalendarProvider, PrayerCalendar } from "../../../shared/types";
import { api } from "../api";
import { clockTime, date, fullDay } from "../format";
import { type Method, readChoice } from "../prayer";
import { Link } from "../router";
import { say, translate } from "../say";
import { me, useApi } from "../state";
import { Drawer, Icon, Loading, Problem, useTitle } from "../ui";
import { where } from "../where";
import { WherePicker } from "../WherePicker";
import { daily } from "../wording";

export const hasCalendar = brand.features.prayerCalendar && brand.features.prayerTimes;
const OLD_MS = 2 * 60_000;
const SERVICES: Record<CalendarProvider, string> = { google: "Google Calendar", microsoft: "Outlook" };
const nameOf = (slot: Slot) => (slot === "jumuah" ? daily.calendar.jumuah : daily.prayer.names[slot]);
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const toTime = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
/** The middle of that day on this device, which is only for showing its date. */
const noon = (day: string) => new Date(`${day}T12:00`);
/** A time on the clock, whatever day it is. */
const minuteText = (minute: number) => clockTime(new Date(Date.UTC(2000, 0, 1, 0, minute)), "UTC");

/** On the prayer times page, for members and anyone who could become one. */
export function CalendarLink() {
  const who = me.use();
  if (!hasCalendar || !(who?.paying || who?.canBuy)) return null;
  return <Link to="/daily/prayer/calendar" class="drawer onward"><span class="about"><strong>{daily.calendar.name}</strong><span class="meta">{daily.calendar.about}</span></span></Link>;
}

const placeNow = () => {
  const { name, latitude, longitude } = where.get()!;
  return { where: name, latitude, longitude, timeZone: deviceZone() };
};
const PlaceNote = () => say`To keep your calendar right as the sun moves, we save your place to about 10 km, and your time zone. You can delete them here at any time.`;

/** Everything that changes the calendar goes through here. The newest answer is the one shown. */
function useCalendar() {
  const { data, error, reload } = useApi<PrayerCalendar>("/calendar");
  const [mine, setMine] = useState<PrayerCalendar | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const latest = useRef(0);
  const send = async (path: string, method: string, body?: unknown): Promise<void> => {
    const turn = ++latest.current;
    setProblem(null);
    setBusy((n) => n + 1);
    try {
      const answer = await api<PrayerCalendar>(`/calendar${path}`, { method, body });
      if (turn === latest.current) setMine(answer);
    } catch (failure) {
      if (turn === latest.current) { setProblem((failure as Error).message); reload(); }
    } finally {
      setBusy((n) => n - 1);
    }
  };
  useEffect(() => {
    if (!data) return;
    setMine(data);
    // They may have moved something in the calendar itself since the last look.
    if (data.open && data.link && data.link.problem !== "reconnect" && Date.now() - (data.link.syncedAt ?? 0) > OLD_MS) void send("/sync", "POST", {});
  }, [data]);
  const isWaiting = busy === 0 && mine?.open === true && mine.link?.isWaiting === true && !mine.link.problem;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setTimeout(() => void send("/sync", "POST", {}), 5000);
    return () => clearTimeout(timer);
  }, [isWaiting, mine]);
  return { mine, setMine, error, reload, problem, setProblem, isBusy: busy > 0, send };
}
type Send = ReturnType<typeof useCalendar>["send"];

function Connection({ mine, isBusy, onDisconnect }: { mine: PrayerCalendar; isBusy: boolean; onDisconnect: () => void }) {
  const [going, setGoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said] = useState(() => new URLSearchParams(location.search).get("connected"));
  useEffect(() => { if (said) history.replaceState(history.state, "", location.pathname); }, [said]);
  useEffect(() => {
    const back = () => setGoing(false);
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  const connect = (provider: CalendarProvider) => {
    setGoing(true);
    setError(null);
    api<{ url: string }>("/calendar/connect", { method: "POST", body: { provider } }).then(({ url }) => location.assign(url), (failure: Error) => { setError(failure.message); setGoing(false); });
  };
  const { link, providers } = mine;
  if (link) {
    return (
      <section class="offer" aria-live="polite">
        <h2>{SERVICES[link.provider]}</h2>
        <p class="meta"><bdi>{link.account}</bdi></p>
        <p>{link.problem === "reconnect" ? say`Your calendar stopped letting us in, so it isn't being updated. Connect it again to carry on.`
          : link.problem === "later" ? say`Your calendar didn't answer just now. Your changes are saved, and we'll keep trying.`
          : isBusy || link.isWaiting ? say`Updating your calendar`
          : say`Your calendar is up to date. If you move a prayer there, it changes here too, within about an hour.`}</p>
        <div class="actions">
          {link.problem === "reconnect" && <button class="primary" disabled={going} onClick={() => connect(link.provider)}>{say`Connect again`}</button>}
          <button class="quiet" disabled={isBusy} onClick={onDisconnect}>{say`Disconnect`}</button>
        </div>
        {error && <Problem message={error} />}
      </section>
    );
  }
  return (
    <section class="offer">
      <h2>{say`Your work calendar`}</h2>
      {said === "no" && <Problem message={say`Your calendar wasn't connected. If your workplace has to approve the app first, ask your IT team, or add the prayers with a file.`} />}
      {providers.length > 0 && (
        <>
          <p>{say`Connect it once, and your prayers stay in it as busy time. We only look for and change the blocks we add, never your meetings.`}</p>
          <div class="actions">{providers.map((provider) => <button key={provider} class="primary" disabled={going} onClick={() => connect(provider)}>{say`Connect ${SERVICES[provider]}`}</button>)}</div>
          {error && <Problem message={error} />}
        </>
      )}
      {providers.length === 0 && me.get()?.isAdmin && <p class="meta">Only you see this: Google and Outlook can be connected once their keys are saved. The README says how.</p>}
      <p>{providers.length > 0 ? say`If your workplace doesn't allow connected apps, add the next 4 weeks with a file instead.` : say`Add the next 4 weeks to Google, Outlook or Apple Calendar with a file.`}</p>
      <div class="actions"><a class="quiet" href="/api/calendar/file" download="prayer.ics">{say`Get the calendar file`}</a></div>
      <p class="meta">{say`A file is a copy. Later changes here don't reach it, so delete its blocks before you add a newer one.`}</p>
    </section>
  );
}

function DayBlock({ block, plan, send }: { block: Block; plan: Plan; send: Send }) {
  const { day, slot, opens, closes, startsAt, endsAt, isChanged, isSkipped, outside } = block;
  const length = Math.round((endsAt - startsAt) / 60_000);
  const { first, last } = startsBetween(block, length);
  const [at, setAt] = useState(startsAt);
  useEffect(() => setAt(startsAt), [startsAt]);
  const time = (ms: number) => clockTime(new Date(ms), plan.timeZone);
  const path = `/changes/${day}/${slot}`;
  const isOver = startsAt <= Date.now();
  return (
    <li class="block">
      <header><span>{nameOf(slot)}</span><span>{isSkipped ? say`Left out` : say`${time(at)} to ${time(at + (endsAt - startsAt))}`}</span></header>
      <p class="meta">{say`Its time is ${time(opens)} to ${time(closes)}.`}</p>
      {!isSkipped && !isOver && last - first >= 5 * 60_000 && (
        <input type="range" min={0} max={Math.floor((last - first) / 300_000)} step={1} value={Math.round((at - first) / 300_000)} aria-label={say`Move ${nameOf(slot)}`} aria-valuetext={time(at)}
          onInput={(event) => setAt(first + Number(event.currentTarget.value) * 300_000)}
          onChange={(event) => void send(path, "PUT", { startsAt: first + Number(event.currentTarget.value) * 300_000, length })} />
      )}
      {!isSkipped && !isChanged && outside && <p class="meta">{outside === "early" ? say`Your usual time is before it begins on this day, so we moved it.` : say`Your usual time is too late on this day, so we moved it.`}</p>}
      {!isOver && (
        <div class="actions">
          {isSkipped || isChanged ? <button class="quiet" onClick={() => void send(path, "DELETE")}>{isSkipped ? say`Put it back` : say`Back to my usual time`}</button> : null}
          {!isSkipped && <button class="quiet" onClick={() => void send(path, "PUT", { startsAt: null })}>{say`Leave this day out`}</button>}
        </div>
      )}
    </li>
  );
}

function Days({ blocks, plan, send }: { blocks: Block[]; plan: Plan; send: Send }) {
  const days = [...new Set(blocks.map(({ day }) => day))];
  const [chosen, setChosen] = useState<string | null>(null);
  const today = dayOf(Date.now(), plan.timeZone);
  // Late in the day there may be nothing left to move, so it opens on the next one.
  const day = chosen && days.includes(chosen) ? chosen : blocks.find(({ startsAt }) => startsAt > Date.now())?.day ?? days[0];
  if (!day) return <p>{SLOTS.some((slot) => plan.prayers[slot].on) ? say`The sun doesn't rise and set there now, so the times can't be worked out. Follow your local mosque.` : say`Choose at least one prayer below.`}</p>;
  const at = days.indexOf(day);
  return (
    <>
      <div class="day-picker">
        <button class="round" aria-label={say`Day before`} disabled={at <= 0} onClick={() => setChosen(days[at - 1]!)}><Icon name="down" /></button>
        <select aria-label={say`Choose a day`} value={day} onChange={(event) => setChosen(event.currentTarget.value)}>{days.map((one) => <option key={one} value={one}>{one === today ? say`Today` : fullDay(noon(one))}</option>)}</select>
        <button class="round" aria-label={say`Day after`} disabled={at >= days.length - 1} onClick={() => setChosen(days[at + 1]!)}><Icon name="down" /></button>
      </div>
      <ul class="blocks">{blocks.filter((block) => block.day === day).map((block) => <DayBlock key={`${block.day}${block.slot}`} block={block} plan={plan} send={send} />)}</ul>
    </>
  );
}

/** How the usual time fares as the days grow longer and shorter. */
function YearNote({ plan, slot }: { plan: Plan; slot: Slot }) {
  const spans = useMemo(() => outsideInYear(plan, slot, dayOf(Date.now(), plan.timeZone)), [plan, slot]);
  if (spans.length === 0) return <p class="meta">{say`This time works all year.`}</p>;
  const on = (day: string) => date(noon(day).getTime());
  return (
    <>
      {spans.slice(0, 4).map(({ from, to, outside }) => (
        <p class="meta" key={from}>{outside === "early" ? say`From ${on(from)} to ${on(to)}, ${nameOf(slot)} begins later than this. We'll move it to when it begins.` : say`From ${on(from)} to ${on(to)}, this is too late for ${nameOf(slot)}. We'll move it to the latest it can be.`}</p>
      ))}
    </>
  );
}

function PrayerChoice({ slot, plan, blocks, save }: { slot: Slot; plan: Plan; blocks: Block[]; save: (plan: Plan) => void }) {
  const { on, minute, length } = plan.prayers[slot];
  const change = (part: Partial<Wanted>) => save({ ...plan, prayers: { ...plan.prayers, [slot]: { ...plan.prayers[slot], ...part } } });
  const begins = blocks.find((block) => block.slot === slot);
  return (
    <Drawer group="prayers" title={nameOf(slot)} about={!on ? say`Not in your calendar` : minute === null ? say`When it begins, for ${length} min` : say`${minuteText(minute)}, for ${length} min`}>
      <label class="check"><input type="checkbox" checked={on} onChange={(event) => change({ on: event.currentTarget.checked })} />{slot === "jumuah" ? say`Put it in my calendar on Fridays, in place of ${nameOf("dhuhr")}` : say`Put it in my calendar`}</label>
      {on && (
        <>
          <label class="check"><input type="checkbox" checked={minute === null} onChange={(event) => change({ minute: event.currentTarget.checked ? null : begins ? minuteOf(begins.startsAt, plan.timeZone) : 13 * 60 })} />{say`As soon as it begins`}</label>
          {minute !== null && (
            <>
              <label>{say`Usual time`}<input type="time" required value={toTime(minute)} onChange={(event) => { const [h, m] = event.currentTarget.value.split(":").map(Number); if (event.currentTarget.value) change({ minute: h! * 60 + m! }); }} /></label>
              <YearNote plan={plan} slot={slot} />
            </>
          )}
          <label>{say`How long`}<select value={length} onChange={(event) => change({ length: Number(event.currentTarget.value) })}>{LENGTHS.map((one) => <option key={one} value={one}>{say`${one} min`}</option>)}</select></label>
        </>
      )}
    </Drawer>
  );
}

export function CalendarPage() {
  const { name, about } = daily.calendar;
  useTitle(name);
  const who = me.use()!;
  const here = where.use();
  const { mine, setMine, error, reload, problem, setProblem, isBusy, send } = useCalendar();
  const [note, setNote] = useState<string | null>(null);
  if (error && !mine) return <Problem message={error} retry={reload} />;
  if (!mine) return <Loading />;
  const { plan, blocks } = mine;

  const save = (next: Plan) => {
    setMine({ ...mine, plan: next });
    void send("/plan", "PUT", next);
  };
  const start = () => void send("/plan", "PUT", { ...placeNow(), ...readChoice(), shows: "name", prayers: usualPrayers() } satisfies Plan);
  /** Takes the blocks out of the calendar, and with `all` forgets the place and times too. */
  const leave = (all: boolean) => {
    setProblem(null);
    setNote(null);
    api<{ isClear: boolean }>(all ? "/calendar" : "/calendar/link", { method: "DELETE" }).then(({ isClear }) => {
      setMine({ ...mine, link: null, ...(all ? { plan: null, blocks: [] } : {}) });
      setNote(!isClear ? say`We couldn't reach your calendar, so the blocks to come are still in it. You can delete them there.` : all ? say`Your calendar settings are deleted.` : say`Disconnected. The blocks to come are out of your calendar.`);
    }, (failure: Error) => setProblem(failure.message));
  };
  const Notes = () => <>{problem && <Problem message={problem} />}{note && <p role="status">{note}</p>}</>;
  const forget = <div class="actions"><button class="quiet" disabled={isBusy} onClick={() => leave(true)}>{say`Stop, and delete my place and times`}</button></div>;

  if (!mine.open) {
    return (
      <div class="narrow">
        <h1>{name}</h1>
        <p>{about}</p>
        <p>{say`This is for members.`} {who.canBuy && <Link to="/upgrade">{say`See membership`}</Link>}</p>
        {plan && forget}
        <Notes />
      </div>
    );
  }
  if (!plan) {
    return (
      <div class="narrow">
        <h1>{name}</h1>
        <p>{say`Choose your prayers and when you'd like to pray them. We keep each one inside its time as the sun moves through the year, and you can move it to fit around your meetings.`}</p>
        <WherePicker note={PlaceNote()} />
        {here && <><p class="meta">{PlaceNote()}</p><div class="actions"><button class="primary" disabled={isBusy} onClick={start}>{say`Set up my calendar`}</button></div></>}
        <Notes />
      </div>
    );
  }
  // "Your location" is saved in the language it was chosen in.
  const place = translate(plan.where);
  const elsewhere = plan.timeZone !== deviceZone();
  const connection = <Connection mine={mine} isBusy={isBusy} onDisconnect={() => leave(false)} />;
  return (
    <div class="narrow">
      <h1>{name}</h1>
      <Notes />
      {!mine.link && connection}
      {mine.link?.problem === "reconnect" && connection}
      <section>
        <h2>{say`Move a prayer on one day`}</h2>
        {elsewhere && <p class="meta">{say`These times are for ${place}. If you've moved, change your place below.`}</p>}
        <Days blocks={blocks} plan={plan} send={send} />
      </section>
      <section>
        <h2>{say`Your usual times`}</h2>
        <p class="meta">{say`Used on every day you haven't changed yourself.`}</p>
        {SLOTS.map((slot) => <PrayerChoice key={slot} slot={slot} plan={plan} blocks={slot === "dhuhr" ? blocks.filter(({ day }) => !isFriday(day)) : blocks} save={save} />)}
      </section>
      <section>
        <h2>{say`Settings`}</h2>
        <Drawer title={say`What colleagues see`} about={plan.shows === "name" ? say`The name of the prayer` : say`Only that you're busy`}>
          <label class="check"><input type="radio" name="shows" checked={plan.shows === "name"} onChange={() => save({ ...plan, shows: "name" })} />{say`The name of the prayer`}</label>
          <label class="check"><input type="radio" name="shows" checked={plan.shows === "busy"} onChange={() => save({ ...plan, shows: "busy" })} />{say`Only that you're busy`}</label>
          <p class="meta">{say`Colleagues see what your calendar's own sharing allows. Many workplaces show everyone only free or busy.`}</p>
        </Drawer>
        <Drawer title={say`Place and calculation`} about={place}>
          <WherePicker using={place} note={PlaceNote()} onPick={() => save({ ...plan, ...placeNow() })} />
          <label>{say`How it's worked out`}<select value={plan.method} onChange={(event) => save({ ...plan, method: event.currentTarget.value as Method })}>{Object.entries(daily.prayer.methods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label class="check"><input type="checkbox" checked={plan.laterAsr} onChange={(event) => save({ ...plan, laterAsr: event.currentTarget.checked })} />{say`Later Asr (Hanafi)`}</label>
          <p class="meta">{say`Asr stops ${daily.calendar.asrStopsBeforeSunset} minutes before sunset, and Isha at the middle of the night, to stay clear of the end of their times. Your mosque's timetable may differ by a few minutes, so follow it where you can.`}</p>
        </Drawer>
        {mine.link && mine.link.problem !== "reconnect" && connection}
        {forget}
      </section>
    </div>
  );
}
