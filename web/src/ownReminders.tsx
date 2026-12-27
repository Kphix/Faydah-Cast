import { useRef, useState } from "preact/hooks";
import type { OwnReminder, OwnReminders } from "../../shared/types";
import { api } from "./api";
import { allowNotifications, phoneState } from "./notify";
import { Bell, DayPicker, daysText, EVERY_DAY, minuteText, ReminderHelp, ReminderRow } from "./ReminderParts";
import { say } from "./say";
import { SharedList } from "./sharedList";
import { Icon, Problem } from "./ui";

type Kind = OwnReminder["kind"];
/** What someone chose. The time stays when it is switched off, so it is still there if they change their mind. */
export interface Wanted { on: boolean; minute: number; days: number[] }

const USUAL_MINUTE = 7 * 60;
export const ownReminders = new SharedList<OwnReminders>("/own-reminders");
export const wantedFrom = (reminder: OwnReminder | undefined): Wanted => ({ on: reminder !== undefined, minute: reminder?.minute ?? USUAL_MINUTE, days: reminder?.days ?? EVERY_DAY });

export async function saveReminder(kind: Kind, id: string, name: string, { on, minute, days }: Wanted): Promise<void> {
  const path = `/own-reminders/${kind}/${id}`;
  ownReminders.set(await api<OwnReminders>(path, on ? { method: "PUT", body: { name, minute, days, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } } : { method: "DELETE" }));
}
/** Call straight from the tap that saves, because phones only ask for permission then. */
export const askPhone = (wanted: Wanted) => { if (wanted.on && phoneState.get() === "off") void allowNotifications(); };

export function ReminderFields({ value, onChange }: { value: Wanted; onChange: (value: Wanted) => void }) {
  return (
    <>
      <ReminderRow name={say`Remind me`} timeLabel={say`Time of the reminder`} on={value.on} minute={value.minute} onChange={(on, minute) => onChange({ ...value, on, minute })} />
      {value.on && <><DayPicker days={value.days} onChange={(days) => onChange({ ...value, days })} /><ReminderHelp /></>}
    </>
  );
}

/** On every one of someone's adhkar and prayer points: its reminder, or a plain invitation to set one. */
export function ReminderButton({ kind, id, name, reminder }: { kind: Kind; id: string; name: string; reminder: OwnReminder | undefined }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [wanted, setWanted] = useState<Wanted>(() => wantedFrom(reminder));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = () => {
    setWanted({ ...wantedFrom(reminder), on: true });
    setProblem(null);
    sheet.current!.showModal();
  };
  const save = async (next: Wanted) => {
    askPhone(next);
    setBusy(true);
    try {
      await saveReminder(kind, id, name, next);
      sheet.current?.close();
    } catch (failure) {
      setProblem((failure as Error).message);
    }
    setBusy(false);
  };
  const label = reminder ? say`${minuteText(reminder.minute)}, ${daysText(reminder.days)}` : say`Set a reminder`;
  return (
    <>
      <button type="button" class="quiet set-reminder" aria-pressed={reminder !== undefined} aria-label={say`${label}. Reminder for ${name}`} onClick={open}><Icon name="bell" size={20} />{label}</button>
      <dialog class="sheet" ref={sheet} aria-label={say`Remind me`}>
        <h2>{say`Remind me`}</h2>
        <form onSubmit={(event) => { event.preventDefault(); void save(wanted); }}>
          <ReminderFields value={wanted} onChange={setWanted} />
          {problem && <Problem message={problem} />}
          <div class="actions">
            <button class="primary" disabled={busy || (wanted.on && wanted.days.length === 0)}>{say`Save`}</button>
            <button type="button" class="quiet" onClick={() => sheet.current!.close()}>{say`Close`}</button>
            {reminder && <button type="button" class="quiet danger" disabled={busy} onClick={() => save({ ...wanted, on: false })}>{say`Remove reminder`}</button>}
          </div>
        </form>
      </dialog>
    </>
  );
}

export function OwnBell({ kind }: { kind: Kind }) {
  const { data } = ownReminders.use();
  return <Bell minutes={(data?.reminders ?? []).filter((one) => one.kind === kind).map(({ minute }) => minute)} />;
}
