import type { Repeat } from "./repeat";
import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import logo from "../../brand/logo.svg";
import { brand } from "../../brand/brand";
import type { Episode, Progress } from "../../shared/types";
import { date, length } from "./format";
import { play, player, progress, toggle } from "./player";
import { Link } from "./router";

const ICONS = {
  play: "M7 4.5v15l12.5-7.5z",
  pause: "M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z",
  close: "M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z",
  search: "M10 3a7 7 0 1 0 4.2 12.6l5.1 5.1 1.4-1.4-5.1-5.1A7 7 0 0 0 10 3zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10z",
  tag: "M3 4v7.5l9.5 9.5 8-8L11 3.5H3.5A.5.5 0 0 0 3 4zm4.5 5.2a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4z",
  down: "M12 15.5 5 8.5l1.4-1.4 5.6 5.6 5.6-5.6L19 8.5z",
  home: "M12 3.5 3.5 10.6V20.5H9.5V14.5h5v6h6V10.6z",
  library: "M4 4h3v16H4zM9 4h3v16H9zM14.2 4.6l2.9-.8 4 15.4-2.9.8z",
  person: "M12 12a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4zm0 2c-4.4 0-8 2.3-8 5.2v1.3h16v-1.3c0-2.9-3.6-5.2-8-5.2z",
  sliders: "M4 6h9v2H4zM17 6h3v2h-3zM13.5 4h2v6h-2zM4 16h3v2H4zM11 16h9v2h-9zM7.5 14h2v6h-2z",
  heart: "M12 20.6 10.6 19.3C5.6 14.8 2.5 12 2.5 8.5 2.5 5.7 4.7 3.5 7.5 3.5c1.6 0 3.2.8 4.5 2.2 1.3-1.4 2.9-2.2 4.5-2.2 2.8 0 5 2.2 5 5 0 3.5-3.1 6.3-8.1 10.8z",
  bookmark: "M6 3.5h12v17l-6-4.5-6 4.5z",
  bell: "M12 2.5a6 6 0 0 0-6 6v4.8L4 16v1.5h16V16l-2-2.7V8.5a6 6 0 0 0-6-6zM9.8 19a2.2 2.2 0 0 0 4.4 0z",
  repeat: "M7 6.5h9.2l-2-2L15.6 3 20 7.5 15.6 12l-1.4-1.5 2-2H7a1 1 0 0 0-1 1V12H4V9.5a3 3 0 0 1 3-3zM17 17.5H7.8l2 2L8.4 21 4 16.5 8.4 12l1.4 1.5-2 2H17a1 1 0 0 0 1-1V12h2v2.5a3 3 0 0 1-3 3z",
  look: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2v14a7 7 0 0 1 0-14z",
  lock: "M7 10V8a5 5 0 0 1 10 0v2h1.5v10.500h-13V10zm2 0h6V8a3 3 0 0 0-6 0z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm-1 2v5.5l4 2.4 1-1.7-3-1.8V7z",
  compass: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm4 3-5.6 2.4L8 16l5.6-2.4z",
  beads: "M12 2.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6 5.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM18 5.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM4.500 11.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM19.500 11.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM9 16a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM15 16a2 2 0 1 1 0 4 2 2 0 0 1 0-4z",
  share: "M17 2.500a3.200 3.200 0 0 0-3.100 4L8.700 9.600a3.200 3.200 0 1 0 0 4.800l5.200 3.100a3.200 3.200 0 1 0 1-1.700l-5.200-3.100a3.200 3.200 0 0 0 0-1.400l5.200-3.100A3.200 3.200 0 1 0 17 2.500z",
  check: "M9.5 17.6 4 12.1l1.5-1.5 4 4 9-9L20 7.1z",
};

export function Icon({ name, size = 24 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

export function useTitle(title?: string) {
  useEffect(() => { document.title = title ? `${title} · ${brand.name}` : brand.name; }, [title]);
}

/** A show's cover, or its first letter on a colour of its own when it has no picture. */
export function Cover({ src, title, class: extra = "" }: { src: string | null; title: string; class?: string }) {
  if (src) return <img class={`cover ${extra}`} src={src} alt="" loading="lazy" />;
  const hue = [...title].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 7);
  return <div class={`cover blank ${extra}`} style={{ "--hue": hue }} aria-hidden="true"><span>{title.trim()[0]?.toUpperCase()}</span></div>;
}

export function Problem({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div class="problem" role="alert">
      <p>{message}</p>
      {retry && <button class="quiet" onClick={retry}>Try again</button>}
    </div>
  );
}

export const Loading = () => <div class="loading" role="status"><span>Loading</span></div>;

export function Empty({ title, children }: { title: string; children: ComponentChildren }) {
  return <div class="empty"><h2>{title}</h2><p>{children}</p></div>;
}

export function PlayButton({ episode, large = false, repeat }: { episode: Episode; large?: boolean; repeat?: Repeat | null }) {
  const state = player.use();
  const current = state.episode?.id === episode.id;
  const playing = current && state.playing;
  const label = playing ? "Pause" : "Play";
  return (
    <button class={large ? "primary" : "round"} aria-label={large ? undefined : `${label} ${episode.title}`} onClick={() => (current && (playing || repeat === undefined) ? toggle() : void play(episode, { repeat }))}>
      <Icon name={playing ? "pause" : "play"} />
      {large && label}
    </button>
  );
}

function place(episode: Episode, at: Progress | undefined): string {
  if (episode.isInvocation) return length(episode.durationMs) + (episode.usualTimes ? ` · ${episode.usualTimes} times` : "");
  if (at?.finished) return "Played";
  if (at && at.positionMs > 5000) return `${length(episode.durationMs - at.positionMs)} left`;
  return length(episode.durationMs);
}

export function EpisodeRow({ episode, showName = true, picture = showName, repeat }: { episode: Episode; showName?: boolean; picture?: boolean; repeat?: Repeat | null }) {
  const at = progress.use()[episode.id];
  const part = at && !at.finished && !episode.isInvocation ? at.positionMs / episode.durationMs : 0;
  return (
    <li class="episode">
      {picture && <Cover src={episode.coverUrl} title={episode.showTitle} />}
      <div class="about">
        <Link to={`/episode/${episode.id}`} class="name">{episode.title}</Link>
        <p class="meta">{showName ? `${episode.showTitle} · ` : episode.isInvocation ? "" : `${date(episode.publishAt)} · `}{place(episode, at)}{!episode.isFree && " · Members"}</p>
        {part > 0.01 && <div class="bar"><span style={{ width: `${part * 100}%` }} /></div>}
      </div>
      <PlayButton episode={episode} repeat={repeat} />
    </li>
  );
}

/** Decorative: the app's name is always written beside it. */
export const Logo = () => (
  <span class="logo" aria-hidden="true" style={{ maskImage: `url("${logo}")`, background: `light-dark(${brand.logo.light}, ${brand.logo.dark})` }} />
);
