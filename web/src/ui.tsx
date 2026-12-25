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
  down: "M12 15.5 5 8.5l1.4-1.4 5.6 5.6 5.6-5.6L19 8.5z",
  home: "M12 3.5 3.5 10.6V20.5H9.5V14.5h5v6h6V10.6z",
  library: "M4 4h3v16H4zM9 4h3v16H9zM14.2 4.6l2.9-.8 4 15.4-2.9.8z",
  person: "M12 12a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4zm0 2c-4.4 0-8 2.3-8 5.2v1.3h16v-1.3c0-2.9-3.6-5.2-8-5.2z",
  sliders: "M4 6h9v2H4zM17 6h3v2h-3zM13.5 4h2v6h-2zM4 16h3v2H4zM11 16h9v2h-9zM7.5 14h2v6h-2z",
  heart: "M12 20.6 10.6 19.3C5.6 14.8 2.5 12 2.5 8.5 2.5 5.7 4.7 3.5 7.5 3.5c1.6 0 3.2.8 4.5 2.2 1.3-1.4 2.9-2.2 4.5-2.2 2.8 0 5 2.2 5 5 0 3.5-3.1 6.3-8.1 10.8z",
  bookmark: "M6 3.5h12v17l-6-4.5-6 4.5z",
  bell: "M12 2.5a6 6 0 0 0-6 6v4.8L4 16v1.5h16V16l-2-2.7V8.5a6 6 0 0 0-6-6zM9.8 19a2.2 2.2 0 0 0 4.4 0z",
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
  return <div class={`cover blank ${extra}`} style={{ "--hue": hue }} aria-hidden="true">{title.trim()[0]?.toUpperCase()}</div>;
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

export function PlayButton({ episode, large = false }: { episode: Episode; large?: boolean }) {
  const state = player.use();
  const current = state.episode?.id === episode.id;
  const playing = current && state.playing;
  const label = playing ? "Pause" : "Play";
  return (
    <button class={large ? "primary" : "round"} aria-label={large ? undefined : `${label} ${episode.title}`} onClick={() => (current ? toggle() : void play(episode))}>
      <Icon name={playing ? "pause" : "play"} />
      {large && label}
    </button>
  );
}

function place(episode: Episode, at: Progress | undefined): string {
  if (at?.finished) return "Played";
  if (at && at.positionMs > 5000) return `${length(episode.durationMs - at.positionMs)} left`;
  return length(episode.durationMs);
}

export function EpisodeRow({ episode, showName = true }: { episode: Episode; showName?: boolean }) {
  const at = progress.use()[episode.id];
  const part = at && !at.finished ? at.positionMs / episode.durationMs : 0;
  return (
    <li class="episode">
      {showName && <Cover src={episode.coverUrl} title={episode.showTitle} />}
      <div class="about">
        <Link to={`/episode/${episode.id}`} class="name">{episode.title}</Link>
        <p class="meta">{showName ? episode.showTitle : date(episode.publishAt)} · {place(episode, at)}</p>
        {part > 0.01 && <div class="bar"><span style={{ width: `${part * 100}%` }} /></div>}
      </div>
      <PlayButton episode={episode} />
    </li>
  );
}

/** Decorative: the app's name is always written beside it. */
export const Logo = () => (
  <span class="logo" aria-hidden="true" style={{ maskImage: `url("${logo}")`, background: `light-dark(${brand.logo.light}, ${brand.logo.dark})` }} />
);
