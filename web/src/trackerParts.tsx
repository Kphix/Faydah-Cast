import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { isEmpty, type Kind, NOTE_LENGTH, PRAYERS, type Prayer, readTracker, type Spell, spellProblem, type Tracker, windowsFor } from "../../shared/tracker";
import { dayAndTime, fieldTime } from "./format";
import { readChoice } from "./prayer";
import { Link } from "./router";
import { say } from "./say";
import { localDay } from "./tasbih";
import { forgetTracker, saveTracker, tracker, useTrackerAccess } from "./tracker";
import { Drawer, Icon, Problem } from "./ui";
import { where } from "./where";
import { daily } from "./wording";

export const hasMenses = brand.features.menstruationMode;
/** The middle of that day, which is only for showing its date. */
export const noon = (day: string) => new Date(`${day}T12:00`);

/** On the Daily page, for members and anyone who could become one. Menstruation mode isn't mentioned there, as others may see the screen. */
export function TrackerTiles() {
  const { isShown } = useTrackerAccess();
  if (!isShown) return null;
  const { solatTracker, fastingTracker } = brand.features;
  return (
    <>
      {solatTracker && <li><Icon name="check" size={28} /><Link to="/daily/solat" class="name">{daily.solat.name}</Link><p class="meta">{daily.solat.about}</p></li>}
      {fastingTracker && <li><Icon name="moon" size={28} /><Link to="/daily/fasting" class="name">{daily.fasting.name}</Link><p class="meta">{daily.fasting.about}</p></li>}
    </>
  );
}

/** The page's name, and what someone who isn't a member sees. Their old records stay readable underneath. */
export function TrackerPage({ name, about, children }: { name: string; about: string; children: ComponentChildren }) {
  const { canMark, canBuy } = useTrackerAccess();
  const isNew = isEmpty(tracker.use());
  return (
    <div class="narrow tracker">
      <h1>{name}</h1>
      {!canMark && <><p>{about}</p><p>{say`This is for members.`} {canBuy && <Link to="/upgrade">{say`See membership`}</Link>}</p></>}
      {!canMark && !isNew && <p>{say`You can still see what you marked, save a copy or delete it.`}</p>}
      {(canMark || !isNew) && <>{children}<CopyDrawer /></>}
    </div>
  );
}
/** Anything that changes the records. It stays readable, but can't be used, once someone stops being a member. */
export function Marking({ children }: { children: ComponentChildren }) {
  return <fieldset class="marking" disabled={!useTrackerAccess().canMark}>{children}</fieldset>;
}

export const Heart = () => <span class="heart"><Icon name="heart" size={14} /></span>;
export const Apple = () => <span class="apple"><Icon name="apple" size={14} /></span>;

/** A line about one day, saved as it is typed. */
export function DayNote({ notes, day, hint, save }: { notes: Record<string, string>; day: string; hint: string; save: (notes: Record<string, string>) => void }) {
  const write = (text: string) => {
    const { [day]: _, ...others } = notes;
    save(text.trim() ? { ...others, [day]: text } : others);
  };
  return <label>{say`Note for this day`}<textarea rows={2} dir="auto" maxLength={NOTE_LENGTH} placeholder={hint} value={notes[day] ?? ""} onInput={(event) => write(event.currentTarget.value)} /></label>;
}

const kindName = (kind: Kind) => (kind === "menses" ? say`Menses` : say`Istihadah`);

function SpellForm({ spell, isNew, ending, onDone }: { spell: Spell; isNew: boolean; ending: boolean; onDone: () => void }) {
  const state = tracker.use();
  const [kind, setKind] = useState(spell.kind);
  const [start, setStart] = useState(() => fieldTime(new Date(spell.start)));
  const [end, setEnd] = useState(() => (spell.end !== null || ending ? fieldTime(new Date(spell.end ?? Date.now())) : ""));
  const [note, setNote] = useState(spell.note);
  const [before, setBefore] = useState<Prayer[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const day = start.slice(0, 10);
  const began = new Date(start).getTime();
  const times = isNew && day ? windowsFor(day, where.get(), readChoice()) : null;
  const open = times ? PRAYERS.filter((prayer) => !state.solat[day]?.[prayer] && times[prayer].opens < began) : [];
  const save = (event: Event) => {
    event.preventDefault();
    const next: Spell = { ...spell, kind, start: began, end: end ? new Date(end).getTime() : null, note };
    const wrong = spellProblem(state, next, Date.now() + 60_000);
    if (wrong) return setProblem(wrong === "future" ? say`That time hasn't come yet.` : wrong === "backwards" ? say`It has to end after it started.` : say`That overlaps another one you recorded. Change that one first.`);
    const prayed = Object.fromEntries(open.filter((prayer) => before.includes(prayer)).map((prayer) => [prayer, "prayed" as const]));
    saveTracker({
      spells: [...state.spells.filter(({ id }) => id !== next.id), next].sort((a, b) => a.start - b.start),
      ...(Object.keys(prayed).length ? { solat: { ...state.solat, [day]: { ...state.solat[day], ...prayed } } } : {}),
    });
    onDone();
  };
  return (
    <form class="offer" onSubmit={save}>
      {!ending && (
        <div class="chips" role="group" aria-label={say`Which it is`}>
          {(["menses", "istihadah"] as const).map((one) => <button key={one} type="button" class="chip" aria-pressed={kind === one} onClick={() => setKind(one)}>{kindName(one)}</button>)}
        </div>
      )}
      {!ending && kind === "istihadah" && <p class="meta">{say`Istihadah is recorded, but your solat and fasting aren't paused.`}</p>}
      {!ending && <label>{say`When it started`}<input type="datetime-local" required value={start} onInput={(event) => { setStart(event.currentTarget.value); setProblem(null); }} /></label>}
      {(ending || !isNew) && <label>{say`When it ended`}<input type="datetime-local" required={ending} value={end} onInput={(event) => { setEnd(event.currentTarget.value); setProblem(null); }} /></label>}
      {isNew && open.length > 0 && (
        <fieldset class="reasons">
          <legend>{say`Solat you had already prayed that day`}</legend>
          {open.map((prayer) => <label key={prayer} class="check"><input type="checkbox" checked={before.includes(prayer)} onChange={(event) => setBefore(event.currentTarget.checked ? [...before, prayer] : before.filter((one) => one !== prayer))} />{daily.prayer.names[prayer]}</label>)}
        </fieldset>
      )}
      <label>{say`Note (optional)`}<textarea rows={2} dir="auto" maxLength={NOTE_LENGTH} value={note} onInput={(event) => setNote(event.currentTarget.value)} /></label>
      {problem && <Problem message={problem} />}
      <div class="actions"><button class="primary">{say`Save`}</button><button type="button" class="quiet" onClick={onDone}>{say`Cancel`}</button></div>
    </form>
  );
}

function SpellRow({ spell }: { spell: Spell }) {
  const [doing, setDoing] = useState<"edit" | "delete" | null>(null);
  const remove = () => saveTracker({ spells: tracker.get().spells.filter(({ id }) => id !== spell.id) });
  if (doing === "edit") return <li><SpellForm spell={spell} isNew={false} ending={false} onDone={() => setDoing(null)} /></li>;
  return (
    <li class="spell">
      <strong>{kindName(spell.kind)}</strong>
      <p><Heart /> {say`Started ${dayAndTime(spell.start)}`}</p>
      <p>{spell.end === null ? say`Not ended yet` : <><Apple /> {say`Ended ${dayAndTime(spell.end)}`}</>}</p>
      {spell.note && <p class="prose" dir="auto">{spell.note}</p>}
      <div class="actions">
        {doing === "delete"
          ? <><button class="quiet danger" onClick={remove}>{say`Delete for good`}</button><button class="quiet" onClick={() => setDoing(null)}>{say`Cancel`}</button></>
          : <><button class="quiet" onClick={() => setDoing("edit")}>{say`Edit`}</button><button class="quiet" onClick={() => setDoing("delete")}>{say`Delete`}</button></>}
      </div>
    </li>
  );
}

/** Menstruation mode: when it starts and ends. Each sister turns it on for herself, on either tracker. */
export function MensesPart() {
  const { spells, menses } = tracker.use();
  const [form, setForm] = useState<{ spell: Spell; ending: boolean } | null>(null);
  if (!hasMenses) return null;
  if (!menses) {
    return (
      <Drawer title={say`For sisters`} about={say`Menstruation mode`}>
        <p>{say`Record when your menses start and end. Solat and fasting pause in between, and your streak is kept. It stays on this device, and nobody else is told.`}</p>
        <div class="actions"><button class="quiet" onClick={() => saveTracker({ menses: true })}>{say`Turn on menstruation mode`}</button></div>
      </Drawer>
    );
  }
  const current = spells.findLast(({ end }) => end === null);
  const begin = () => setForm({ spell: { id: crypto.randomUUID(), kind: "menses", start: Date.now(), end: null, note: "" }, ending: false });
  return (
    <section class="menses">
      <h2>{say`Menstruation mode`}</h2>
      {form ? <SpellForm key={form.spell.id} spell={form.spell} isNew={!form.ending} ending={form.ending} onDone={() => setForm(null)} /> : (
        <>
          {current && <p>{current.kind === "menses" ? say`Menses since ${dayAndTime(current.start)}. Solat and fasting are paused.` : say`Istihadah since ${dayAndTime(current.start)}. Solat and fasting aren't paused.`}</p>}
          <div class="actions">
            {current
              ? <button class="quiet" onClick={() => setForm({ spell: current, ending: true })}><Apple />{say`It ended`}</button>
              : <button class="quiet" onClick={begin}><Heart />{say`It started`}</button>}
          </div>
        </>
      )}
      <p class="meta">{say`If it stops and starts again, record each time. The app doesn't count the days or decide which solat and fasts to make up. Ask someone of knowledge, then mark them here.`}</p>
      <Drawer title={say`What you recorded`} about={spells.length ? say`${spells.length} recorded` : say`Nothing yet`}>
        {spells.length > 0 && <ul>{[...spells].reverse().map((spell) => <SpellRow key={spell.id} spell={spell} />)}</ul>}
        <div class="actions"><button class="quiet" onClick={() => saveTracker({ menses: false })}>{say`Turn off menstruation mode`}</button></div>
        <p class="meta">{say`Turning it off keeps what you recorded, but hides it.`}</p>
      </Drawer>
    </section>
  );
}

/** Because the records are only on this device, people need a way to move them and to keep them safe. */
function CopyDrawer() {
  const state = tracker.use();
  const { canMark } = useTrackerAccess();
  const [found, setFound] = useState<Tracker | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const download = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: "application/json" }));
    link.download = `trackers-${localDay(new Date())}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  const bring = (copy: Tracker) => { saveTracker(copy); setFound(null); setNote(say`Your copy is back.`); };
  const choose = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    setNote(null);
    const copy = await file.text().then((text) => readTracker(JSON.parse(text))).catch(() => null);
    input.value = "";
    setProblem(copy ? null : say`That file isn't a copy of your trackers.`);
    if (copy && isEmpty(state)) bring(copy);
    else setFound(copy);
  };
  return (
    <Drawer title={say`Keep it safe`} about={say`Only on this device. Save a copy.`}>
      <p>{say`Both trackers, your notes and menstruation mode stay on this device. We never see them, so we can't bring them back if you lose the device or clear the browser. Save a copy now and then.`}</p>
      <p class="meta">{say`Anyone who opens the copy can read it, so keep it somewhere private.`}</p>
      <div class="actions"><button class="quiet" disabled={isEmpty(state)} onClick={download}>{say`Save a copy`}</button></div>
      {canMark && <label>{say`Bring back a copy`}<input type="file" accept="application/json,.json" onChange={(event) => void choose(event.currentTarget)} /></label>}
      {found && <div class="offer"><p>{say`This replaces everything in both trackers on this device.`}</p><div class="actions"><button class="primary" onClick={() => bring(found)}>{say`Replace it`}</button><button class="quiet" onClick={() => setFound(null)}>{say`Cancel`}</button></div></div>}
      {problem && <Problem message={problem} />}
      {note && <p role="status">{note}</p>}
      {!isEmpty(state) && (deleting
        ? <div class="problem"><p>{say`This deletes both trackers, your notes and everything in menstruation mode from this device.`}</p><div class="actions"><button class="primary danger" onClick={() => { forgetTracker(); setDeleting(false); setNote(null); }}>{say`Delete for good`}</button><button class="quiet" onClick={() => setDeleting(false)}>{say`Cancel`}</button></div></div>
        : <div class="actions"><button class="quiet danger" onClick={() => setDeleting(true)}>{say`Delete everything here`}</button></div>)}
    </Drawer>
  );
}
