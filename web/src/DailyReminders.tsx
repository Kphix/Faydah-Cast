import { useState } from "preact/hooks";
import type { DailyReminder } from "../../shared/types";
import { api } from "./api";
import { allowNotifications, phoneState } from "./notify";
import { Bell, ReminderHelp, ReminderRow, toMinute } from "./ReminderParts";
import { Link } from "./router";
import { say } from "./say";
import { SharedList } from "./sharedList";
import { me } from "./state";
import { Loading, Problem } from "./ui";
import { daily } from "./wording";

export const reminders = new SharedList<DailyReminder[]>("/daily-reminders");

/** Each one is off until the listener switches it on, and comes at the time they pick. `only` shows some of them, on the page they are about. */
export function DailyReminders({ only }: { only?: string[] }) {
  const who = me.use();
  const { data, error, reload } = reminders.use();
  const [problem, setProblem] = useState<string | null>(null);
  if (!who) return <p class="meta">{say`Sign in to get reminders.`} <Link to="/sign-in">{say`Sign in`}</Link></p>;
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const set = (kind: string, minute: number | null) => {
    setProblem(null);
    if (minute !== null && phoneState.get() === "off") void allowNotifications(); // Phones only ask straight after a tap.
    api<DailyReminder[]>(`/daily-reminders/${kind}`, { method: "PUT", body: { minute, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } })
      .then((all) => reminders.set(all), (failure: Error) => { setProblem(failure.message); reload(); });
  };
  const shown = daily.reminders.filter(({ id }) => !only || only.includes(id));
  return (
    <>
      {shown.map(({ id, name, usually }) => {
        const on = data.find(({ kind }) => kind === id);
        return <ReminderRow key={id} name={name} on={on !== undefined} minute={on?.minute ?? toMinute(usually)} onChange={(wanted, minute) => set(id, wanted ? minute : null)} />;
      })}
      {problem && <Problem message={problem} />}
      {data.some(({ kind }) => shown.some(({ id }) => id === kind)) && <ReminderHelp />}
    </>
  );
}

/** The same reminders in a few words, for a row that leads to them. */
export function DailyBell({ only }: { only: string[] }) {
  const { data } = reminders.use();
  return <Bell minutes={(data ?? []).filter(({ kind }) => only.includes(kind)).map(({ minute }) => minute)} />;
}
