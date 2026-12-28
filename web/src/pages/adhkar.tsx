import { useEffect, useState } from "preact/hooks";
import type { OwnReminder } from "../../../shared/types";
import { type Dhikr, type Files, listAdhkar, type Part, readFile, removeDhikr, saveDhikr } from "../adhkar";
import { needsInstalling } from "../notify";
import { Remove } from "../OwnComments";
import { askPhone, ownReminders, ReminderButton, ReminderFields, saveReminder, wantedFrom } from "../ownReminders";
import { pause } from "../player";
import { Recorder } from "../Recorder";
import { say } from "../say";
import { me } from "../state";
import { Empty, Icon, Loading, Problem, useTitle } from "../ui";
import { daily } from "../wording";
import { ForMembers, useArrived } from "./prayerPoints";

type Run = (work: () => Promise<unknown>) => Promise<boolean>;
const [LONGEST_NAME, LONGEST_WORDS] = [80, 5000];
const [LONGEST_SOUND_MINUTES, LARGEST_SOUND_MB] = [10, 20];
/** The longer side of a saved picture. Small words in a photo of a page can still be read. */
const PICTURE_SIDE = 1800;

/** Gives a file an address for as long as it is on screen. */
function useUrl(file: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url;
}

/** Reads a kept file from this device. */
function useKept(id: string | undefined, part: Part, has: boolean): Blob | null {
  const [file, setFile] = useState<Blob | null>(null);
  useEffect(() => {
    if (!id || !has) return setFile(null);
    let current = true;
    readFile(id, part).then((found) => { if (current) setFile(found); }, (failure) => console.warn("Not read:", failure));
    return () => { current = false; };
  }, [id, part, has]);
  return file;
}

/** Copied, because some browsers keep only a pointer to a chosen file, which stops working when it is moved. */
const copy = async (file: Blob) => new Blob([await file.arrayBuffer()], { type: file.type });

async function readSound(file: File): Promise<Blob> {
  if (file.size > LARGEST_SOUND_MB * 1_000_000) throw new Error(say`That sound is too large. Choose one under ${LARGEST_SOUND_MB} MB.`);
  const url = URL.createObjectURL(file);
  try {
    const seconds = await new Promise<number>((resolve, reject) => {
      const trial = new Audio();
      trial.preload = "metadata";
      trial.onloadedmetadata = () => resolve(trial.duration);
      trial.onerror = () => reject(new Error(say`This device can't play that file. Try an MP3 or M4A.`));
      trial.src = url;
    });
    // Some recordings don't say how long they are. Their size is limited all the same.
    if (Number.isFinite(seconds) && seconds > LONGEST_SOUND_MINUTES * 60) throw new Error(say`That sound is too long. Choose one under ${LONGEST_SOUND_MINUTES} minutes.`);
  } finally {
    URL.revokeObjectURL(url);
  }
  return copy(file);
}

async function readPicture(file: File): Promise<Blob> {
  const refused = () => new Error(say`This picture couldn't be opened. Try a JPG, PNG or WebP.`);
  const picture = await createImageBitmap(file).catch(() => { throw refused(); });
  const scale = Math.min(1, PICTURE_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff"; // Behind a see-through picture, which is usually dark words.
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(refused())), "image/jpeg", 0.88));
}

/** An episode, or another of these, stops when one of these plays. */
function Sound({ file, label }: { file: Blob; label: string }) {
  const url = useUrl(file);
  return url && <audio controls src={url} aria-label={label} onPlay={(event) => { pause(); document.querySelectorAll("audio").forEach((other) => { if (other !== event.currentTarget) other.pause(); }); }} />;
}
function Picture({ file, label }: { file: Blob; label: string }) {
  const url = useUrl(file);
  return url && <img class="own-picture" src={url} alt={label} />;
}

function DhikrForm({ dhikr, reminder, run, onDone }: { dhikr?: Dhikr; reminder?: OwnReminder; run: Run; onDone: () => void }) {
  const [id] = useState(() => dhikr?.id ?? crypto.randomUUID());
  const [name, setName] = useState(dhikr?.name ?? "");
  const [words, setWords] = useState(dhikr?.words ?? "");
  const [files, setFiles] = useState<Files>({});
  const [wanted, setWanted] = useState(() => wantedFrom(reminder));
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const kept = { sound: useKept(dhikr?.id, "sound", dhikr?.hasSound ?? false), picture: useKept(dhikr?.id, "picture", dhikr?.hasPicture ?? false) };
  const [sound, picture] = [files.sound === undefined ? kept.sound : files.sound, files.picture === undefined ? kept.picture : files.picture];

  const add = (part: Part, read: (file: File) => Promise<Blob>) => async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setProblem(null);
    setBusy(true);
    try {
      const ready = await read(file);
      setFiles((now) => ({ ...now, [part]: ready }));
    } catch (failure) {
      setProblem((failure as Error).message);
    }
    input.value = "";
    setBusy(false);
  };
  const save = async (event: Event) => {
    event.preventDefault();
    askPhone(wanted);
    setBusy(true);
    const done = await run(async () => {
      await saveDhikr({ id, owner: me.get()!.email, name: name.trim(), words: words.trim(), createdAt: dhikr?.createdAt ?? Date.now() }, files);
      if (wanted.on || reminder) await saveReminder("dhikr", id, name.trim(), wanted);
    });
    if (done) onDone();
    else setBusy(false);
  };
  return (
    <form class="own-form" onSubmit={save}>
      <label>{say`Name`}<input required pattern=".*\S.*" maxLength={LONGEST_NAME} dir="auto" placeholder={say`Such as Ayat al-Kursi`} value={name} onInput={(event) => setName(event.currentTarget.value)} /></label>
      <label>{say`Words (optional)`}<textarea rows={4} maxLength={LONGEST_WORDS} dir="auto" value={words} onInput={(event) => setWords(event.currentTarget.value)} /></label>
      {recording ? (
        <>
          <Recorder heading={say`Listen back`} hint={say`Tap to record, up to 5 minutes. It stays on this device.`} useLabel={say`Use this recording`} busyLabel={say`Saving`} onUse={async ({ file }) => { setFiles((now) => ({ ...now, sound: file })); setRecording(false); }} />
          <button type="button" class="quiet" onClick={() => setRecording(false)}>{say`Cancel recording`}</button>
        </>
      ) : (
        <div class="add-parts" role="group" aria-label={say`Add your voice, a sound or a picture`}>
          <button type="button" class="quiet" onClick={() => setRecording(true)}><Icon name="mic" size={20} />{say`Record`}</button>
          <label class="quiet"><Icon name="sound" size={20} />{say`Sound file`}<input type="file" accept="audio/*" disabled={busy} onChange={add("sound", readSound)} /></label>
          <label class="quiet"><Icon name="picture" size={20} />{say`Picture`}<input type="file" accept="image/*" disabled={busy} onChange={add("picture", readPicture)} /></label>
        </div>
      )}
      {sound && <div class="own-part"><Sound file={sound} label={say`Your recording`} /><button type="button" class="quiet" onClick={() => setFiles((now) => ({ ...now, sound: null }))}>{say`Remove the sound`}</button></div>}
      {picture && <div class="own-part"><Picture file={picture} label={say`Your picture`} /><button type="button" class="quiet" onClick={() => setFiles((now) => ({ ...now, picture: null }))}>{say`Remove the picture`}</button></div>}
      <ReminderFields value={wanted} onChange={setWanted} />
      {problem && <Problem message={problem} />}
      <div class="actions"><button class="primary" disabled={busy || recording || (wanted.on && wanted.days.length === 0)}>{say`Save`}</button><button type="button" class="quiet" onClick={onDone}>{say`Cancel`}</button></div>
    </form>
  );
}

function Card({ dhikr, reminder, open, arrived, run }: { dhikr: Dhikr; reminder: OwnReminder | undefined; open: boolean; arrived: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  const sound = useKept(dhikr.id, "sound", dhikr.hasSound);
  const picture = useKept(dhikr.id, "picture", dhikr.hasPicture);
  const { id, name, words } = dhikr;
  if (editing) return <li class="own-note" id={id}><DhikrForm dhikr={dhikr} reminder={reminder} run={run} onDone={() => setEditing(false)} /></li>;
  return (
    <li class="own-note" id={id} aria-current={arrived ? "true" : undefined}>
      <h2 dir="auto">{name}</h2>
      {words && <p class="prose" dir="auto">{words}</p>}
      {picture && <Picture file={picture} label={name} />}
      {sound && <Sound file={sound} label={name} />}
      <div class="actions">
        {(open || reminder) && <ReminderButton kind="dhikr" id={id} name={name} reminder={reminder} />}
        {open && <button class="quiet" aria-label={say`Edit: ${name}`} onClick={() => setEditing(true)}>{say`Edit`}</button>}
        <Remove label={say`Delete: ${name}`} onRemove={() => run(async () => { await removeDhikr(id); if (reminder) await saveReminder("dhikr", id, name, { ...wantedFrom(reminder), on: false }); })} />
      </div>
    </li>
  );
}

/** Reminders for adhkar kept on another device, or cleared from this one. Without this nobody could switch them off here. */
function Elsewhere({ reminders }: { reminders: OwnReminder[] }) {
  return (
    <section>
      <h2>{say`Not on this device`}</h2>
      <p class="meta">{say`You set these reminders for adhkar on another device, or they were cleared from this one.`}</p>
      <ul>{reminders.map((one) => <li key={one.itemId} class="own-note"><strong dir="auto">{one.name}</strong><div class="actions"><ReminderButton kind="dhikr" id={one.itemId} name={one.name} reminder={one} /></div></li>)}</ul>
    </section>
  );
}

export function AdhkarPage() {
  const { name } = daily.adhkar;
  useTitle(name);
  const mine = ownReminders.use();
  const [items, setItems] = useState<Dhikr[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const load = () => listAdhkar().then(setItems, (failure) => { console.warn("Storage not opened:", failure); setItems([]); setProblem(say`This browser won't let the app keep anything. Leave private browsing, then try again.`); });
  useEffect(() => void load(), []);
  const arrived = useArrived(items !== null && mine.data !== null);
  if (mine.error) return <Problem message={mine.error} retry={mine.reload} />;
  if (!items || !mine.data) return <Loading />;
  const open = mine.data.open.dhikr;
  const reminders = mine.data.reminders.filter(({ kind }) => kind === "dhikr");
  const run: Run = async (work) => {
    try {
      await work();
      setProblem(null);
      return true;
    } catch (failure) {
      const isFull = failure instanceof DOMException && failure.name === "QuotaExceededError";
      setProblem(isFull ? say`There isn't enough room on this device. Delete something, then try again.` : (failure as Error).message);
      return false;
    } finally {
      await load();
    }
  };
  const elsewhere = reminders.filter(({ itemId }) => !items.some(({ id }) => id === itemId));
  return (
    <div class="narrow">
      <h1>{name}</h1>
      {!open && <ForMembers />}
      <p class="meta">{say`The words, sounds and pictures you add stay on this device and are never sent to us. If you clear your browser's data or lose the device, they are gone. When you set a reminder, we keep its name and time.`}{needsInstalling() && <> {say`On iPhone, add the app to your Home Screen, or Safari may clear them after a week without a visit.`}</>}</p>
      {problem && <Problem message={problem} />}
      {open && (adding ? <DhikrForm run={run} onDone={() => setAdding(false)} /> : <div class="actions"><button class="primary" onClick={() => setAdding(true)}>{say`Add a dhikr`}</button></div>)}
      {open && items.length === 0 && !adding && elsewhere.length === 0 && <Empty title={say`Nothing here yet`}>{say`Type a dhikr, say it in your own voice, or add a sound or a picture.`}</Empty>}
      <ul>{items.map((dhikr) => <Card key={dhikr.id} dhikr={dhikr} open={open} arrived={dhikr.id === arrived} run={run} reminder={reminders.find(({ itemId }) => itemId === dhikr.id)} />)}</ul>
      {elsewhere.length > 0 && <Elsewhere reminders={elsewhere} />}
    </div>
  );
}
