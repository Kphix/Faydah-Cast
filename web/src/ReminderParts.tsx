import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { clockTime } from "./format";
import { phoneState, prepareNotifications } from "./notify";
import { Link } from "./router";
import { locale, say } from "./say";
import { me } from "./state";
import { Icon } from "./ui";

export const toMinute = (time: string) => { const [h, m] = time.split(":").map(Number); return h! * 60 + m!; };
export const toTime = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
export const minuteText = (minute: number) => clockTime(new Date(Date.UTC(2000, 0, 1, 0, minute)), "UTC");

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
/** 2 January 2000 was a Sunday. */
export const weekday = (day: number, style: "short" | "long") => new Date(2000, 0, 2 + day).toLocaleDateString(locale, { weekday: style });
export const daysText = (days: number[]) => (days.length === 7 ? say`Every day` : new Intl.ListFormat(locale, { type: "unit" }).format(days.map((day) => weekday(day, "short"))));

/** One reminder on one line. Its time always shows, so nobody has to switch it on to find out that they can choose one. Choosing a time switches it on. */
export function ReminderRow({ name, timeLabel = say`Time for ${name}`, on, minute, onChange }: { name: string; timeLabel?: string; on: boolean; minute: number; onChange: (on: boolean, minute: number) => void }) {
  return (
    <div class="daily-reminder" data-on={on ? "" : undefined}>
      <label class="check"><input type="checkbox" checked={on} onChange={(event) => onChange(event.currentTarget.checked, minute)} /><Icon name="bell" size={20} />{name}</label>
      <input type="time" required aria-label={timeLabel} value={toTime(minute)} onChange={(event) => { if (event.currentTarget.value) onChange(true, toMinute(event.currentTarget.value)); }} />
    </div>
  );
}

export function DayPicker({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
  return (
    <div class="weekdays" role="group" aria-label={say`Days of the week`}>
      {EVERY_DAY.map((day) => {
        const on = days.includes(day);
        return <button key={day} type="button" aria-pressed={on} aria-label={weekday(day, "long")} onClick={() => onChange(on ? days.filter((one) => one !== day) : [...days, day].sort())}>{weekday(day, "short")}</button>;
      })}
    </div>
  );
}

/** Says why a reminder that is on won't be seen, and where to change that. */
export function ReminderHelp() {
  const phone = phoneState.use();
  const who = me.use();
  useEffect(() => { prepareNotifications().catch((failure) => console.warn("Notifications not ready:", failure)); }, []);
  if (who?.muted) return <p class="meta">{say`Your notifications are muted, so these won't come.`} <Link to="/account">{say`Change it on your You page`}</Link></p>;
  return phone === "on" || phone === "checking" ? null : <p class="meta">{say`These come as notifications, which are off on this device.`} <Link to="/notifications">{say`Turn on notifications`}</Link></p>;
}

/** A bell with the times that are set, or an invitation to set one. */
export const Bell = ({ minutes }: { minutes: number[] }) => (
  <BellLine on={minutes.length > 0}>{minutes.length === 0 ? say`Set a reminder` : minutes.length === 1 ? minuteText(minutes[0]!) : say`${minutes.length} reminders`}</BellLine>
);
export const BellLine = ({ on, children }: { on: boolean; children: ComponentChildren }) => <p class="meta bell" data-on={on ? "" : undefined}><Icon name="bell" size={18} />{children}</p>;
