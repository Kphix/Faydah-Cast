import { useState } from "preact/hooks";
import type { Chapter, Episode } from "../../shared/types";
import { reached } from "../../shared/words";
import { clock } from "./format";
import { player } from "./player";
import { useApi } from "./state";
import { Problem } from "./ui";
import { say } from "./say";

const NONE: Chapter[] = [];

const pathOf = (episode: Episode) => `/episodes/${episode.id}/chapters?v=${episode.audioVersion}`;

/** The approved chapters of the episode being played, or none. */
export function useChapters(episode: Episode | null): Chapter[] {
  const { data } = useApi<Chapter[]>(episode?.hasChapters ? pathOf(episode) : null);
  return data ?? NONE;
}

/** Which chapter a time in seconds falls in. */
export const chapterAt = (chapters: Chapter[], seconds: number) => reached(chapters, (one) => one.start, seconds * 1000);

/** The name of the part being heard. It keeps its place even before the first one, so nothing under it moves. */
export const ChapterNow = ({ chapters, at }: { chapters: Chapter[]; at: number }) => <p class="chapter-now" dir="auto">{chapters[chapterAt(chapters, at)]?.title}</p>;

export function ChapterList({ chapters, at, onPick }: { chapters: Chapter[]; at: number | null; onPick: (seconds: number) => void }) {
  const now = at === null ? -1 : chapterAt(chapters, at);
  return (
    <ol class="chapter-list">
      {chapters.map(({ start, title }, i) => (
        <li key={start} aria-current={i === now ? "true" : undefined}><button onClick={() => onPick(start / 1000)}><span class="meta">{clock(start / 1000)}</span><span dir="auto">{title}</span></button></li>
      ))}
    </ol>
  );
}

/** The chapters on the episode's page, for choosing where to begin. Loaded when opened, so someone who can't play it is told why only if they ask. */
export function ReadChapters({ episode, onPlay }: { episode: Episode; onPlay: (seconds: number) => void }) {
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi<Chapter[]>(open ? pathOf(episode) : null);
  const { episode: playing, position } = player.use();
  return (
    <details class="drawer" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><span class="about"><strong>{say`Chapters`}</strong><span class="meta">{say`Choose a part to hear`}</span></span></summary>
      <div class="inside">
        {error && <Problem message={error} retry={reload} />}
        {data && <ChapterList chapters={data} at={playing?.id === episode.id ? position : null} onPick={onPlay} />}
      </div>
    </details>
  );
}
