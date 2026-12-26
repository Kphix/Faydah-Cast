import { useEffect, useRef, useState } from "preact/hooks";
import type { AdminEpisode, Chapter, ChaptersState } from "../../../shared/types";
import { type Line, linesFrom, lineText, type Token, wordsFrom } from "../../../shared/words";
import { api } from "../api";
import { chapterAt } from "../chapters";
import { clock, readClock } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Icon, Loading, Problem, useTitle } from "../ui";

const LOOK_AGAIN_MS = 10_000;
/** The owner's listening page suggests chapters from this length. Manage always offers them. */
const LONG_MS = 10 * 60_000;

function useChaptersState(id: string) {
  const path = `/admin/episodes/${id}/chapters`;
  const loaded = useApi<ChaptersState>(path);
  const [newer, setNewer] = useState<ChaptersState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const state = newer ?? loaded.data;
  useEffect(() => {
    if (state?.status !== "working") return;
    const timer = setInterval(() => void api<ChaptersState>(path).then(setNewer, () => {}), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [state?.status]);
  const start = async () => {
    setProblem(null);
    setAsking(true);
    try {
      const said = await api<{ lines?: Line[]; tokens?: Token[] }>(`/admin/episodes/${id}/transcript/draft`);
      const lines = (said.lines ?? linesFrom(wordsFrom(said.tokens ?? []))).map((line) => [line[0]![1], lineText(line)]);
      setNewer(await api<ChaptersState>(path, { method: "POST", body: { lines } }));
    } catch (failed) {
      setProblem((failed as Error).message);
    } finally {
      setAsking(false);
    }
  };
  return { path, state, setState: setNewer, start, asking, problem, error: loaded.error, reload: loaded.reload };
}

function where(state: ChaptersState): string {
  if (state.status === "working") return "The AI is reading the words and finding the chapters. This usually takes a minute or two, and you can leave this page.";
  if (state.isLive) return state.hasChanges ? "Listeners see the chapters you approved before. Your newer copy waits for you." : "Listeners can see the chapters.";
  if (state.chapters) return "The chapters are ready for you to check. Listeners don't see them until you approve them.";
  if (!state.hasWords) return "Once the words of this recording are written down, Cloudflare's AI can find its chapters. You can also add them yourself.";
  return "Chapters let listeners jump to a part by name. Cloudflare's AI can draft them from the words, for you to check.";
}

/** Goes on the episode's page in Manage. As a nudge, it goes on the page listeners see, where only the owner gets it, for a long episode without chapters. */
export function ChaptersCard({ id, nudge = false }: { id: string; nudge?: boolean }) {
  const { state, start, asking, problem, error, reload } = useChaptersState(id);
  // A new episode has no audio to divide yet.
  if (error) return nudge ? null : <Problem message={error} retry={reload} />;
  if (!state || (nudge && (state.isLive || !state.hasWords || state.durationMs < LONG_MS))) return null;
  return (
    <section class="offer">
      <h2>Chapters</h2>
      <p role="status">{where(state)}</p>
      {state.status === "failed" && state.problem && <Problem message={state.problem} />}
      {problem && <Problem message={problem} />}
      {state.status !== "working" && (
        <div class="actions">
          {state.chapters && <Link to={`/admin/chapters/${id}`} class="primary">{state.isLive && !state.hasChanges ? "Edit the chapters" : "Check the chapters"}</Link>}
          {!state.chapters && state.hasWords && <button class="primary" disabled={asking} onClick={start}>{state.status === "failed" ? "Try again" : "Draft the chapters"}</button>}
          {!state.chapters && !nudge && <Link to={`/admin/chapters/${id}`} class="quiet">Add them myself</Link>}
        </div>
      )}
    </section>
  );
}

interface Row { key: number; time: string; title: string }
let lastKey = 0;
const toRow = ({ start, title }: Chapter): Row => ({ key: ++lastKey, time: clock(start / 1000), title });
const secondsOf = (row: Row) => readClock(row.time) ?? 0;

export function ChaptersPage({ id }: { id: string }) {
  useTitle("Chapters");
  const episode = useApi<AdminEpisode>(`/admin/episodes/${id}`).data;
  const { path, state, setState, start, asking, problem, error, reload } = useChaptersState(id);
  const [rows, setRows] = useState<Row[]>([]);
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [now, setNow] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  /** The chapters as they were loaded, so a time nobody touched keeps its exact place. */
  const exact = useRef(new Map<string, number>());

  useEffect(() => {
    if (!state) return;
    exact.current = new Map(state.chapters?.map(({ start }) => [clock(start / 1000), start]));
    setRows((state.chapters ?? []).map(toRow));
    setUnsaved(false);
  }, [state?.version]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!state) return <Loading />;

  const change = (next: Row[]) => {
    setRows(next);
    setUnsaved(true);
    setMessage(null);
  };
  const edit = (key: number, part: Partial<Row>) => change(rows.map((row) => (row.key === key ? { ...row, ...part } : row)));
  const add = () => {
    const at = audio.current!.currentTime;
    const row = { key: ++lastKey, time: clock(at), title: "" };
    const place = rows.findIndex((one) => secondsOf(one) > at);
    change(place < 0 ? [...rows, row] : [...rows.slice(0, place), row, ...rows.slice(place)]);
    requestAnimationFrame(() => document.getElementById(`chapter-${row.key}`)?.focus());
  };
  const hear = (row: Row) => {
    audio.current!.currentTime = secondsOf(row);
    void audio.current!.play();
  };
  const save = async (publish: boolean) => {
    const wrong = rows.find((row) => readClock(row.time) === null);
    if (wrong) return setMessage({ text: `"${wrong.time}" isn't a time. Write it like 4:30 or 1:04:30.`, bad: true });
    if (rows.some((row) => !row.title.trim())) return setMessage({ text: "Every chapter needs a name.", bad: true });
    setBusy(true);
    setMessage(null);
    try {
      const chapters = rows.map((row) => ({ start: exact.current.get(row.time) ?? secondsOf(row) * 1000, title: row.title }));
      setState(await api<ChaptersState>(path, { method: "PUT", body: { version: state.version, chapters, publish } }));
      setMessage({ text: publish ? "Listeners can now see these chapters." : "Saved. Listeners don't see these changes yet.", bad: false });
    } catch (failed) {
      setMessage({ text: (failed as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const hide = () => api<ChaptersState>(path, { method: "DELETE" }).then((next) => { setState(next); setMessage({ text: "Listeners no longer see the chapters. Your copy is kept.", bad: false }); }, (failed: Error) => setMessage({ text: failed.message, bad: true }));
  const current = chapterAt(rows.map((row) => ({ start: secondsOf(row) * 1000, title: "" })), now);
  return (
    <>
      <h1>Chapters</h1>
      <p class="meta">{episode?.title}</p>
      <p role="status">{where(state)}</p>
      {state.status === "failed" && state.problem && <Problem message={state.problem} />}
      {problem && <Problem message={problem} />}
      {!state.chapters && state.hasWords && state.status !== "working" && <div class="actions"><button class="primary" disabled={asking} onClick={start}>{state.status === "failed" ? "Try again" : "Draft the chapters"}</button></div>}
      {state.status !== "working" && (
        <>
          <p class="meta">Tap play to hear where a chapter starts. You can change its time or its name.</p>
          <div class="checker">
            <audio ref={audio} controls preload="metadata" src={`/api/audio/${id}`} onTimeUpdate={(event) => setNow(event.currentTarget.currentTime)} />
            <div class="actions">
              <button class="primary" disabled={busy || rows.length === 0 || (state.isLive && !state.hasChanges && !unsaved)} onClick={() => save(true)}>Approve and show</button>
              <button class="quiet" disabled={busy || !unsaved} onClick={() => save(false)}>Save for later</button>
            </div>
            {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
          </div>
          <ol class="chapter-edit">
            {rows.map((row, i) => (
              <li key={row.key} aria-current={i === current ? "true" : undefined}>
                <div>
                  <button class="round" aria-label={`Play from ${row.time}`} onClick={() => hear(row)}><Icon name="play" size={20} /></button>
                  <input class="time" aria-label={`Start of chapter ${i + 1}`} value={row.time} onInput={(event) => edit(row.key, { time: event.currentTarget.value })} />
                  <button class="quiet remove" aria-label={`Remove chapter ${i + 1}`} onClick={() => change(rows.filter((one) => one !== row))}>Remove</button>
                </div>
                <input id={`chapter-${row.key}`} class="title" dir="auto" maxLength={120} aria-label={`Name of chapter ${i + 1}`} placeholder="Name this chapter" value={row.title} onInput={(event) => edit(row.key, { title: event.currentTarget.value })} />
              </li>
            ))}
          </ol>
          <div class="actions"><button class="quiet" onClick={add}>Add a chapter at {clock(now)}</button></div>
          <div class="actions">
            {state.isLive && <button class="quiet" disabled={unsaved} onClick={hide}>Hide from listeners</button>}
            {state.chapters && state.hasWords && (again
              ? <><button class="quiet danger" disabled={asking} onClick={() => { setAgain(false); void start(); }}>Yes, replace my chapters</button><button class="quiet" onClick={() => setAgain(false)}>Keep them</button></>
              : <button class="quiet" onClick={() => setAgain(true)}>Draft them again</button>)}
          </div>
        </>
      )}
    </>
  );
}
