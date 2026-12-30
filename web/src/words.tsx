import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { fold } from "../../shared/fold";
import type { Episode } from "../../shared/types";
import { isArabic, type Line, lineText, reached } from "../../shared/words";
import { clock } from "./format";
import { heardUntil, player, seek } from "./player";
import { Store, useApi } from "./state";
import { Icon, Problem } from "./ui";
import { say } from "./say";

const showing = new Store(localStorage.getItem("captions") !== "off");
const startOf = (line: Line) => line[0]![1];
const NONE: Line[] = [];

/** The approved words of an episode, or none. */
export function useLines(episode: Pick<Episode, "id" | "hasWords" | "audioVersion"> | null): Line[] {
  const { data } = useApi<{ lines: Line[] }>(episode?.hasWords ? `/episodes/${episode.id}/words?v=${episode.audioVersion}` : null);
  return data?.lines ?? NONE;
}

/** The line and word being spoken. It follows the sound itself, because the player's own clock is too slow for single words. */
export function useSpoken(lines: Line[], { playing, position, heard }: { playing: boolean; position: number; heard: () => number }): { line: number; word: number } {
  const [at, setAt] = useState({ line: -1, word: -1 });
  const look = () => {
    const now = heard() * 1000;
    const line = reached(lines, startOf, now);
    const word = line < 0 ? -1 : reached(lines[line]!, (one) => one[1], now);
    setAt((old) => (old.line === line && old.word === word ? old : { line, word }));
  };
  useEffect(() => {
    look();
    if (!playing) return;
    let frame = requestAnimationFrame(function next() {
      look();
      frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, lines, playing ? 0 : position]);
  return at;
}

export function CaptionsButton() {
  const on = showing.use();
  return (
    <button class="quiet" aria-pressed={on} onClick={() => { showing.set(!on); localStorage.setItem("captions", on ? "off" : "on"); }}><Icon name="captions" size={20} />{say`Captions`}</button>
  );
}

/** Always as tall as two lines, so the buttons under it never move. */
export function Captions({ lines }: { lines: Line[] }) {
  const on = showing.use();
  const at = useSpoken(lines, { ...player.use(), heard: heardUntil });
  if (!on) return null;
  const line = lines[at.line];
  return <p class={`captions ${line && isArabic(line) ? "arabic" : ""}`} dir="auto" aria-hidden="true">{line?.map(([word], i) => <span key={i} class={i === at.word ? "now" : i < at.word ? "said" : undefined}>{word} </span>)}</p>;
}

/** Everything that is said. Tap a line to hear it, or search it. It follows along until the listener scrolls away. */
export function Transcript({ lines }: { lines: Line[] }) {
  const at = useSpoken(lines, { ...player.use(), heard: heardUntil });
  const [search, setSearch] = useState("");
  const [follows, setFollows] = useState(true);
  const list = useRef<HTMLOListElement>(null);
  const plain = useMemo(() => lines.map((line) => fold(lineText(line))), [lines]);
  const wanted = fold(search);
  const found = lines.map((line, i) => ({ line, i })).filter(({ i }) => !wanted || plain[i]!.includes(wanted));
  useEffect(() => {
    if (!follows || wanted) return;
    const now = list.current?.querySelector<HTMLElement>("[aria-current]");
    // Only the list moves, never the page around it.
    if (now) list.current!.scrollTo({ top: now.offsetTop - list.current!.clientHeight / 3, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [at.line, follows, wanted]);
  return (
    <section class="transcript">
      <label>{say`Search the words`}<input type="search" value={search} onInput={(event) => setSearch(event.currentTarget.value)} /></label>
      {wanted && <p class="meta" role="status">{found.length === 0 ? say`Nobody says that in this episode.` : found.length === 1 ? say`1 line` : say`${found.length} lines`}</p>}
      <ol ref={list} onWheel={() => setFollows(false)} onTouchMove={() => setFollows(false)}>
        {found.map(({ line, i }) => (
          <li key={i} aria-current={i === at.line ? "true" : undefined}>
            <button dir="auto" onClick={() => { seek(startOf(line) / 1000); setFollows(true); }}><span class="meta">{clock(startOf(line) / 1000)}</span><span class={isArabic(line) ? "arabic" : undefined}>{lineText(line)}</span></button>
          </li>
        ))}
      </ol>
      {!follows && !wanted && <button class="quiet" onClick={() => setFollows(true)}>{say`Follow along`}</button>}
    </section>
  );
}

/** The transcript on the episode's page, for reading before listening. */
export function ReadWords({ episode, onPlay }: { episode: Episode; onPlay: (seconds: number) => void }) {
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi<{ lines: Line[] }>(open ? `/episodes/${episode.id}/words?v=${episode.audioVersion}` : null);
  return (
    <details class="drawer" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><span class="about"><strong>{say`Transcript`}</strong><span class="meta">{say`Read the words, or tap a line to hear it`}</span></span></summary>
      <div class="inside transcript whole">
        {error && <Problem message={error} retry={reload} />}
        <ol>{data?.lines.map((line, i) => <li key={i}><button dir="auto" onClick={() => onPlay(startOf(line) / 1000)}><span class="meta">{clock(startOf(line) / 1000)}</span><span class={isArabic(line) ? "arabic" : undefined}>{lineText(line)}</span></button></li>)}</ol>
      </div>
    </details>
  );
}
