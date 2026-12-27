import { useEffect, useState } from "preact/hooks";
import { daily } from "./wording";
import type { DailyReminder } from "../../shared/types";
import { api } from "./api";
import { phoneState, prepareNotifications } from "./notify";
import { Link } from "./router";
import { me, useApi } from "./state";
import { Loading, Problem } from "./ui";
import { say } from "./say";

export const toMinute = (time: string) => { const [h, m] = time.split(":").map(Number); return h! * 60 + m!; };
export const toTime = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Each one is off until the listener switches it on, and comes at the time they pick. */
export function DailyReminders() {
  const who = me.use();
  const phone = phoneState.use();
  const { data, error, reload } = useApi<DailyReminder[]>(who?.ready ? "/daily-reminders" : null);
  const [mine, setMine] = useState<DailyReminder[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { prepareNotifications().catch((failure) => console.warn("Notifications not ready:", failure)); }, []);
  useEffect(() => { if (data) setMine(data); }, [data]);
  if (!who) return <p class="meta">{say`Sign in to get reminders.`} <Link to="/sign-in">{say`Sign in`}</Link></p>;
  if (error) return <Problem message={error} retry={reload} />;
  if (!mine) return <Loading />;
  const set = (kind: string, minute: number | null) => {
    setProblem(null);
    api<DailyReminder[]>(`/daily-reminders/${kind}`, { method: "PUT", body: { minute, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } }).then(setMine, (failure: Error) => { setProblem(failure.message); reload(); });
  };
  return (
    <>
      {daily.reminders.map(({ id, name, usually }) => {
        const on = mine.find(({ kind }) => kind === id);
        return (
          <div class="daily-reminder" key={id}>
            <label class="check"><input type="checkbox" checked={on !== undefined} onChange={(event) => set(id, event.currentTarget.checked ? toMinute(usually) : null)} />{name}</label>
            {on && <input type="time" required aria-label={say`Time for ${name}`} value={toTime(on.minute)} onChange={(event) => { if (event.currentTarget.value) set(id, toMinute(event.currentTarget.value)); }} />}
          </div>
        );
      })}
      {problem && <Problem message={problem} />}
      {mine.length > 0 && who.muted && <p class="meta">{say`Your notifications are muted, so these won't come.`} <Link to="/account">{say`Change it on your You page`}</Link></p>}
      {mine.length > 0 && phone !== "on" && phone !== "checking" && <p class="meta">{say`These come as notifications, which are off on this device.`} <Link to="/notifications">{say`Turn on notifications`}</Link></p>}
    </>
  );
}
