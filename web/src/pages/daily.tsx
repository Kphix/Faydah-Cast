import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { fallsOn } from "../../../shared/deeds";
import { DAY } from "../../../shared/hijri";
import { DailyReminders, reminders } from "../DailyReminders";
import { ClockNote } from "../ClockNote";
import { prayerTime } from "../clock";
import { fullDay, hijri } from "../format";
import { dateOf, method, shift, useToday } from "../hijri";
import { ownReminders } from "../ownReminders";
import { readChoice } from "../prayer";
import { minuteText } from "../ReminderParts";
import { Link } from "../router";
import { say } from "../say";
import { me } from "../state";
import { localDay } from "../tasbih";
import { ToolSearch } from "../FindTools";
import { opened, pinnedOf, pins, sectionsFor, type ShownTool } from "../tools";
import { PreviewSheet, Star } from "../ToolPreview";
import { Icon, useTitle } from "../ui";
import { daily, tools as words } from "../wording";
import { isReminding, myDeeds } from "./deeds";
import { until, usePrayers } from "./prayer";

const OPEN_AT_FIRST = ["next", "pinned"];

/** A part of the page that folds away. This device remembers how it was left. */
function Fold({ id, class: kind = "", head, children }: { id: string; class?: string; head: ComponentChildren; children: ComponentChildren }) {
  const list = opened.use() ?? OPEN_AT_FIRST;
  const isOpen = list.includes(id);
  return (
    <details class={`drawer part ${kind}`} open={isOpen} onToggle={({ currentTarget }) => {
      // Reads it again, as two can change before the page is redrawn.
      const now = opened.get() ?? OPEN_AT_FIRST;
      if (currentTarget.open !== now.includes(id)) opened.keep(currentTarget.open ? [...now, id] : now.filter((one) => one !== id));
    }}>
      <summary>{head}</summary>
      {isOpen && <div class="inside">{children}</div>}
    </details>
  );
}
/** What a section is called and, while it is shut, what is in it. */
const Head = ({ name, brief }: { name: string; brief: string }) => <span class="about"><strong>{name}</strong><span class="meta brief">{brief}</span></span>;
const namesOf = (tools: ShownTool[]) => tools.map(({ name }) => name).join(say`, `);

function NextPrayer() {
  const { now, today, next } = usePrayers(readChoice());
  const { names, about, name } = daily.prayer;
  if (!next) return <Link to="/daily/prayer" class="drawer onward next-prayer-part"><span class="about"><strong>{name}</strong><span class="meta">{about}</span></span></Link>;
  return (
    <Fold id="next" class="next-prayer-part" head={<span class="about"><span class="meta">{say`Next prayer, in ${until(next.at.getTime() - now)}`}</span><strong>{names[next.name]} {prayerTime(next.at.getTime())}</strong></span>}>
      <div class="strip">{today.map(({ name, at }) => <span key={name} aria-current={at.getTime() === next.at.getTime() ? "true" : undefined}>{names[name]}<b>{prayerTime(at.getTime()).replace(/\s?[AP]M$/i, "")}</b></span>)}</div>
      <ClockNote />
    </Fold>
  );
}

function Pinned({ tools }: { tools: ShownTool[] }) {
  pins.use();
  const sheet = useRef<HTMLDialogElement>(null);
  const open = tools.filter(({ isLocked }) => !isLocked);
  const ids = pinnedOf(tools);
  const shown = open.filter(({ id }) => ids.includes(id));
  const toggle = (id: string) => {
    const ids: string[] = shown.map((tool) => tool.id);
    pins.keep(ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]);
  };
  return (
    <Fold id="pinned" head={<Head name={say`Pinned`} brief={shown.length > 0 ? namesOf(shown) : say`Nothing pinned yet`} />}>
      {shown.length > 0 && <ul class="pins">{shown.map(({ id, name, to, icon }) => <li key={id}><Link to={to}>{icon}{name}</Link></li>)}</ul>}
      <button class="fold" onClick={() => sheet.current!.showModal()}>{say`Change what is pinned`}</button>
      <dialog class="sheet" ref={sheet} aria-label={say`Pinned`}>
        <h2>{say`Pinned`}</h2>
        <p>{say`Choose up to ${words.mostPinned}.`}</p>
        {open.map(({ id, name }) => {
          const on = shown.some((tool) => tool.id === id);
          return <label key={id} class="check"><input type="checkbox" checked={on} disabled={!on && shown.length >= words.mostPinned} onChange={() => toggle(id)} />{name}</label>;
        })}
        <div class="actions"><button class="primary" onClick={() => sheet.current!.close()}>{say`Done`}</button></div>
      </dialog>
    </Fold>
  );
}

function TodaysReminders() {
  const who = me.use();
  const { data } = reminders.use();
  // Neither setting changes while the app runs, so the same hooks run every time.
  const ownList = brand.features.adhkar || brand.features.prayerPoints ? ownReminders.use().data : null;
  const deedList = brand.features.deeds ? myDeeds.use().data : null;
  // Reminders on a members' tool stop once a membership ends.
  const own = (ownList?.reminders ?? []).filter(({ kind }) => ownList!.open[kind]);
  const planned = deedList?.open ? deedList.deeds.filter(isReminding) : [];
  const now = new Date();
  const day = localDay(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const mine = [
    ...(data ?? []).flatMap(({ kind, minute }) => { const about = daily.reminders.find(({ id }) => id === kind); return about ? [{ key: kind, minute, name: about.name }] : []; }),
    // A prayer point's words stay on its own page.
    ...own.filter(({ days }) => days.includes(now.getDay())).map(({ kind, itemId, minute, name }) => ({ key: itemId, minute, name: kind === "dhikr" ? name : daily.prayerPoints.name })),
    ...planned.filter(({ schedule, done }) => fallsOn(schedule, day) && !done.includes(day)).map(({ id, minute, message }) => ({ key: id, minute: minute!, name: message })),
  ].sort((a, b) => a.minute - b.minute);
  const next = mine.find((one) => one.minute >= minute);
  const brief = who === null ? say`Sign in to get reminders.` : !data ? "" : next ? say`${next.name} at ${minuteText(next.minute)}` : mine.length + own.length + planned.length > 0 ? say`No more today` : say`None set yet. Tap to set one.`;
  return (
    <Fold id="reminders" head={<Head name={say`Today's reminders`} brief={brief} />}>
      <ul class="rows">{mine.map(({ key, name, minute }) => <li key={key} class="row"><Icon name="bell" size={20} /><span class="about name">{name}</span><span class="meta">{minuteText(minute)}</span></li>)}</ul>
      <Link to="/daily/reminders" class="fold">{mine.length > 0 ? say`See all reminders` : say`Set a reminder`}</Link>
    </Fold>
  );
}

function ToolRow({ tool, onLocked }: { tool: ShownTool; onLocked: (tool: ShownTool) => void }) {
  const { id, name, to, icon, isLocked, Now, Reminds } = tool;
  const { line } = words.about[id];
  const inside = <>{icon}<span class="about"><span class="name">{name}</span><span class="meta">{Now && !isLocked ? <Now usual={line} /> : line}</span>{Reminds && !isLocked && <Reminds />}</span></>;
  return <li>{isLocked ? <button class="row" onClick={() => onLocked(tool)}>{inside}<Star /></button> : <Link to={to} class="row">{inside}</Link>}</li>;
}

export function DailyPage() {
  useTitle(daily.title);
  const { prayerTimes, dailyReminders, hijri: hasHijri } = brand.features;
  const [today, ahead, by] = [useToday(), shift.use(), method.use()];
  const [locked, setLocked] = useState<ShownTool | null>(null);
  const sections = sectionsFor(me.use());
  const all = sections.flatMap(({ tools }) => tools);
  const page = (
    <>
      <p class="meta">
        {fullDay(dateOf(today))}
        {hasHijri && ` · ${hijri(today + ahead * DAY, by)}`}
      </p>
      <div class="parts">
        {prayerTimes && <NextPrayer />}
        {all.length > 0 && <Pinned tools={all} />}
        {dailyReminders && <TodaysReminders />}
        {sections.map(({ id, name, tools }) => (
          <Fold key={id} id={id} head={<Head name={name} brief={namesOf(tools)} />}>
            <ul class="rows">{tools.map((tool) => <ToolRow key={tool.id} tool={tool} onLocked={setLocked} />)}</ul>
          </Fold>
        ))}
      </div>
      {all.some(({ isLocked }) => isLocked) && <p class="meta for-members"><Icon name="star" size={18} />{say`This star means a tool is for members.`}</p>}
      {locked && <PreviewSheet tool={locked} onClose={() => setLocked(null)} />}
    </>
  );
  return <><h1>{daily.title}</h1>{brand.features.toolSearch && all.length > 0 ? <ToolSearch>{page}</ToolSearch> : page}</>;
}

export function RemindersPage() {
  useTitle(say`Daily reminders`);
  return <div class="narrow"><h1>{say`Daily reminders`}</h1><p class="meta">{say`Tick one to switch it on, and tap its time to change it.`}</p><DailyReminders /></div>;
}
