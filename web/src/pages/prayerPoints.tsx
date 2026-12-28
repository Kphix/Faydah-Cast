import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { OwnReminder, PrayerPoint } from "../../../shared/types";
import { api } from "../api";
import { Remove } from "../OwnComments";
import { askPhone, ownReminders, ReminderButton, ReminderFields, saveReminder, wantedFrom } from "../ownReminders";
import { Link } from "../router";
import { say } from "../say";
import { me, useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";
import { daily } from "../wording";

type Run = (work: () => Promise<unknown>) => Promise<boolean>;
const LONGEST = 1000;

/** Brings the one a notification was about into view. */
export function useArrived(ready: boolean): string | null {
  const at = new URLSearchParams(location.search).get("at");
  useEffect(() => { if (ready && at) document.getElementById(at)?.scrollIntoView({ block: "center" }); }, [ready, at]);
  return at;
}

/** Who a page is for, when it isn't open to them. */
export function ForMembers() {
  const who = me.use();
  return <p>{say`This is for members.`} {who?.canBuy && <Link to="/upgrade">{say`See membership`}</Link>}</p>;
}

function NewPoint({ run, onDone }: { run: Run; onDone: () => void }) {
  const [message, setMessage] = useState("");
  const [wanted, setWanted] = useState(() => wantedFrom(undefined));
  const [busy, setBusy] = useState(false);
  /** Set once the words are saved, so trying again after a problem with the reminder doesn't add them twice. */
  const [saved, setSaved] = useState<string | null>(null);
  const save = async (event: Event) => {
    event.preventDefault();
    askPhone(wanted);
    setBusy(true);
    const done = await run(async () => {
      let id = saved;
      if (id) await api(`/prayer-points/${id}`, { method: "PUT", body: { message } });
      else setSaved(id = (await api<{ id: string }>("/prayer-points", { method: "POST", body: { message } })).id);
      if (wanted.on) await saveReminder("point", id, "", wanted);
    });
    if (done) onDone();
    else setBusy(false);
  };
  return (
    <form class="own-form" onSubmit={save}>
      <label>{say`What would you like to ask for?`}<textarea rows={3} required maxLength={LONGEST} dir="auto" placeholder={say`Such as good health for my parents`} value={message} onInput={(event) => setMessage(event.currentTarget.value)} /></label>
      <ReminderFields value={wanted} onChange={setWanted} />
      <div class="actions"><button class="primary" disabled={busy || (wanted.on && wanted.days.length === 0)}>{say`Save`}</button><button type="button" class="quiet" onClick={onDone}>{say`Cancel`}</button></div>
    </form>
  );
}

function Point({ point, reminder, open, arrived, run }: { point: PrayerPoint; reminder: OwnReminder | undefined; open: boolean; arrived: boolean; run: Run }) {
  const [draft, setDraft] = useState<string | null>(null);
  const path = `/prayer-points/${point.id}`;
  const name = point.message.length > 40 ? `${point.message.slice(0, 40)}…` : point.message;
  if (draft !== null) {
    return (
      <li class="own-note" id={point.id}>
        <form onSubmit={async (event) => { event.preventDefault(); if (await run(() => api(path, { method: "PUT", body: { message: draft } }))) setDraft(null); }}>
          <label>{say`Your prayer point`}<textarea rows={3} required maxLength={LONGEST} dir="auto" value={draft} onInput={(event) => setDraft(event.currentTarget.value)} /></label>
          <div class="actions"><button class="primary">{say`Save`}</button><button type="button" class="quiet" onClick={() => setDraft(null)}>{say`Cancel`}</button></div>
        </form>
      </li>
    );
  }
  return (
    <li class="own-note" id={point.id} aria-current={arrived ? "true" : undefined}>
      <p class="prose" dir="auto">{point.message}</p>
      <div class="actions">
        {(open || reminder) && <ReminderButton kind="point" id={point.id} name={name} reminder={reminder} />}
        {open && <button class="quiet" aria-label={say`Edit: ${name}`} onClick={() => setDraft(point.message)}>{say`Edit`}</button>}
        <Remove label={say`Delete: ${name}`} onRemove={() => run(async () => { await api(path, { method: "DELETE" }); })} />
      </div>
    </li>
  );
}

export function PrayerPointsPage() {
  const { name } = daily.prayerPoints;
  useTitle(name);
  const { data: points, error, reload } = useApi<PrayerPoint[]>("/prayer-points");
  const mine = ownReminders.use();
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const arrived = useArrived(points !== null && mine.data !== null);
  if (error ?? mine.error) return <Problem message={(error ?? mine.error)!} retry={() => { reload(); mine.reload(); }} />;
  if (!points || !mine.data) return <Loading />;
  const open = mine.data.open.point;
  const run: Run = (work) => work().then(() => { setProblem(null); reload(); mine.reload(); return true; }, (failure: Error) => { setProblem(failure.message); reload(); return false; });
  return (
    <div class="narrow">
      <h1>{name}</h1>
      {!open && <ForMembers />}
      <p class="meta">{say`Only you see these in ${brand.name}. They aren't shown to the publisher, and a reminder never shows the words.`}</p>
      {problem && <Problem message={problem} />}
      {open && (adding ? <NewPoint run={run} onDone={() => setAdding(false)} /> : <div class="actions"><button class="primary" onClick={() => setAdding(true)}>{say`Add a prayer point`}</button></div>)}
      {points.length === 0 && open && !adding && <Empty title={say`No prayer points yet`}>{say`Write what you want to ask Allah for, and choose when to be reminded.`}</Empty>}
      <ul>{points.map((point) => <Point key={point.id} point={point} open={open} arrived={point.id === arrived} run={run} reminder={mine.data!.reminders.find(({ kind, itemId }) => kind === "point" && itemId === point.id)} />)}</ul>
    </div>
  );
}
