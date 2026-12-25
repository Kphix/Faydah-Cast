import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AdminEpisode, TranscriptState } from "../../../shared/types";
import { isArabic, type Line, linesFrom, lineText, reached, retime, type Token, wordsFrom } from "../../../shared/words";
import { api } from "../api";
import { clock } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Loading, Problem, useTitle } from "../ui";

const LOOK_AGAIN_MS = 15_000;

/** Asks again by itself while Soniox is working. */
function useTranscript(id: string) {
  const loaded = useApi<TranscriptState>(`/admin/episodes/${id}/transcript`);
  const [newer, setNewer] = useState<TranscriptState | null>(null);
  const state = newer ?? loaded.data;
  useEffect(() => {
    if (state?.status !== "working") return;
    const timer = setInterval(() => void api<TranscriptState>(`/admin/episodes/${id}/transcript`).then(setNewer, () => {}), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [state?.status]);
  return { state, setState: setNewer, error: loaded.error, reload: loaded.reload };
}

function where(state: TranscriptState): string {
  if (state.status === "working") return "Soniox is writing down the words. A one-hour recording usually takes a few minutes. You can leave this page.";
  if (state.isLive) return state.hasChanges ? "Listeners see the words you approved before. Your newer copy waits for you." : "Listeners can see the captions.";
  if (state.status === "done") return "The words are ready for you to check. Nobody else can see this, and captions start once you approve them.";
  if (!state.canStart) return "To make captions, save your Soniox key in Cloudflare as SONIOX_API_KEY.";
  return "This recording has no captions yet.";
}

/** Goes on the episode's page in Manage, and on its listening page for the owner alone until the words are approved. The key changes with the audio, so a new recording is asked about afresh. */
export function TranscriptCard({ id }: { id: string }) {
  const { state, setState, error, reload } = useTranscript(id);
  const [problem, setProblem] = useState<string | null>(null);
  if (error) return <Problem message={error} retry={reload} />;
  if (!state) return null;
  const start = () => {
    setProblem(null);
    api<TranscriptState>(`/admin/episodes/${id}/transcript`, { method: "POST" }).then(setState, (failed: Error) => setProblem(failed.message));
  };
  return (
    <section class="offer">
      <h2>Captions and transcript</h2>
      <p role="status">{where(state)}</p>
      {state.status === "failed" && state.problem && <Problem message={state.problem} />}
      {problem && <Problem message={problem} />}
      <div class="actions">
        {state.version && <Link to={`/admin/transcript/${id}`} class="primary">{state.isLive && !state.hasChanges ? "Edit the words" : "Check the words"}</Link>}
        {state.canStart && !state.version && state.status !== "working" && <button class="primary" onClick={start}>{state.status === "failed" ? "Try again" : "Make captions"}</button>}
      </div>
    </section>
  );
}

export function TranscriptPage({ id }: { id: string }) {
  useTitle("Check the words");
  const episode = useApi<AdminEpisode>(`/admin/episodes/${id}`).data;
  const { state, setState, error, reload } = useTranscript(id);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [now, setNow] = useState(-1);
  /** Goes up when lines are removed, so every box is drawn again with its own words. */
  const [round, setRound] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const saved = useRef<string | null>(null);
  /** The words as they were loaded or saved, whose timing every correction starts from. */
  const timed = useRef<Line[]>([]);

  useEffect(() => {
    // Nothing to fetch after our own save, because these are the words that were saved.
    if (state?.status !== "done" || !state.version || saved.current === state.version) return;
    saved.current = state.version;
    api<{ lines?: Line[]; tokens?: Token[] }>(`/admin/episodes/${id}/transcript/draft`)
      .then((draft) => setLines((timed.current = draft.lines ?? linesFrom(wordsFrom(draft.tokens ?? [])))), (failed: Error) => setMessage({ text: failed.message, bad: true }));
  }, [state?.version, state?.status]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const change = (i: number, text: string) => {
    setLines((old) => old!.map((line, at) => (at === i ? (lineText(timed.current[i]!) === text.trim() ? timed.current[i]! : retime(timed.current[i]!, text)) : line)));
    setUnsaved(true);
  };
  const save = async (publish: boolean) => {
    setBusy(true);
    setMessage(null);
    // An emptied line stays on the page until now, so nothing moves under the owner's finger.
    const kept = lines!.filter((line) => line.length > 0);
    try {
      const next = await api<TranscriptState>(`/admin/episodes/${id}/transcript`, { method: "PUT", body: { version: state!.version, lines: kept, publish } });
      if (kept.length < lines!.length) setRound((n) => n + 1);
      setLines((timed.current = kept));
      saved.current = next.version;
      setState(next);
      setUnsaved(false);
      setMessage({ text: publish ? "Listeners can now see these words." : "Saved. Listeners don't see these changes yet.", bad: false });
    } catch (failed) {
      setMessage({ text: (failed as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const ask = (work: Promise<TranscriptState>, text: string) => work.then((next) => { setState(next); setAgain(false); setMessage({ text, bad: false }); }, (failed: Error) => setMessage({ text: failed.message, bad: true }));
  const starts = useMemo(() => timed.current.map((line) => line[0]![1]), [lines]);
  const hear = (start: number) => {
    audio.current!.currentTime = start / 1000;
    void audio.current!.play();
  };
  // Only a changed line is drawn again, because an hour of speech has hundreds.
  const rows = useMemo(() => lines?.map((line, i) => (
    <li key={`${round}-${i}`} aria-current={i === now ? "true" : undefined}>
      <button class="moment" aria-label={`Play from ${clock(starts[i]! / 1000)}`} onClick={() => hear(starts[i]!)}>{clock(starts[i]! / 1000)}</button>
      <textarea dir="auto" class={isArabic(line) ? "arabic" : undefined} rows={Math.max(1, Math.ceil(lineText(line).length / 38))} aria-label={`Words at ${clock(starts[i]! / 1000)}`} defaultValue={lineText(line)} onChange={(event) => change(i, event.currentTarget.value)} />
    </li>
  )), [lines, now]);

  if (error) return <Problem message={error} retry={reload} />;
  if (!state) return <Loading />;
  return (
    <>
      <h1>Check the words</h1>
      <p class="meta">{episode?.title}</p>
      <p>{where(state)}</p>
      {state.status === "failed" && state.problem && <Problem message={state.problem} />}
      {state.status === "done" && lines && (
        <>
          <p class="meta">Tap a time to hear that line, and type over anything that's wrong. Clear a line to remove it. Please check verses of the Qur'an and hadith with extra care.</p>
          <div class="checker">
            <audio ref={audio} controls preload="metadata" src={`/api/audio/${id}`} onTimeUpdate={(event) => setNow(reached(starts, (start) => start, event.currentTarget.currentTime * 1000))} />
            <div class="actions">
              <button class="primary" disabled={busy || (state.isLive && !state.hasChanges && !unsaved)} onClick={() => save(true)}>Approve and show</button>
              <button class="quiet" disabled={busy || !unsaved} onClick={() => save(false)}>Save for later</button>
            </div>
            {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
          </div>
          {state.isLive && !unsaved && <p><Link to={`/admin/draft/${id}`}>Next: write the title, summary and post</Link></p>}
          <ol class="fix">{rows}</ol>
          <div class="actions">
            {state.isLive && <button class="quiet" onClick={() => ask(api(`/admin/episodes/${id}/transcript/live`, { method: "DELETE" }), "Listeners no longer see the words. Your copy is kept.")}>Hide from listeners</button>}
            {state.canStart && (again
              ? <><button class="quiet danger" onClick={() => ask(api(`/admin/episodes/${id}/transcript`, { method: "POST" }), "Starting again.")}>Yes, replace my corrections</button><button class="quiet" onClick={() => setAgain(false)}>Keep them</button></>
              : <button class="quiet" onClick={() => setAgain(true)}>Start again with Soniox</button>)}
          </div>
        </>
      )}
    </>
  );
}
