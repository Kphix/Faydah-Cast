import type { Repeat } from "./repeat";
import { type ComponentChildren, toChildArray } from "preact";
import { useEffect, useRef } from "preact/hooks";
import logo from "../../brand/logo.svg";
import { brand } from "../../brand/brand";
import { covers } from "../../brand/scene";
import { tabIcons } from "../../brand/tabIcons";
import type { Episode, Progress } from "../../shared/types";
import { date, length } from "./format";
import { play, player, progress, toggle } from "./player";
import { Moon } from "./Moon";
import { Link } from "./router";
import { TimeButton } from "./reminders";
import { say } from "./say";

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
  captions: "M4 5h16a1.500 1.500 0 0 1 1.500 1.500v11A1.500 1.500 0 0 1 20 19H4a1.500 1.500 0 0 1-1.500-1.500v-11A1.500 1.500 0 0 1 4 5zm1.500 5.200v2h7v-2zm9 0v2h4v-2zm-9 4v2h3.500v-2zm5.500 0v2h7.500v-2z",
  seedling: "M11 21v-6.500C6 14.500 3 11.500 3 6.500c4.500 0 7.500 2 8.700 5.200C12.800 7 16 4 21 3.500c0 6.500-3 10.500-8 11V21z",
  message: "M4 4h16a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 20 17h-8l-5 4v-4H4a1.5 1.5 0 0 1-1.5-1.5v-10A1.5 1.5 0 0 1 4 4z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11h2v1a4.5 4.5 0 0 0 9 0v-1h2v1a6.5 6.5 0 0 1-5.5 6.4V21h-2v-2.6A6.5 6.5 0 0 1 5.5 12z",
  card: "M3.500 5h17A1.500 1.500 0 0 1 22 6.500V9H2V6.500A1.500 1.500 0 0 1 3.500 5zM2 11.500h20v6a1.500 1.500 0 0 1-1.500 1.500h-17A1.500 1.500 0 0 1 2 17.500z",
  sound: "M9 4v10.600A3.500 3.500 0 1 0 11 17.700V8h7V4z",
  picture: "M4.500 4h15A1.500 1.500 0 0 1 21 5.500v13a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500v-13A1.500 1.500 0 0 1 4.500 4zM5 17.500h14l-4.500-6.500-3.500 4.500-2-2.500zM8 7a1.800 1.800 0 1 0 0 3.600A1.800 1.800 0 0 0 8 7z",
  book: "M3 5c3.500-.8 6.500-.3 8.200 1.200v13C9.500 17.700 6.500 17.200 3 18zM21 5c-3.500-.8-6.500-.3-8.200 1.200v13c1.700-1.500 4.700-2 8.200-1.200z",
  hands: "M11.200 20.500V12.500L9.300 4.700c-.3-1.300-2.200-1-2.100.4l.5 6.400-2.500-2.200c-1-.8-2.300.4-1.600 1.500L7 16.200v4.300zM12.800 20.500V12.500l1.900-7.800c.3-1.300 2.200-1 2.100.4l-.5 6.400 2.500-2.200c1-.8 2.300.4 1.600 1.500L17 16.200v4.300z",
  chart: "M4 13h4v7H4zM10 8h4v12h-4zM16 4h4v16h-4z",
  quiz: "M12 2.500a9.500 9.500 0 1 0 0 19 9.500 9.500 0 0 0 0-19zm0 2a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15zM11 15.500h2v2h-2zM12 6.500a3.500 3.500 0 0 0-3.500 3.500h2a1.500 1.500 0 1 1 2.300 1.300c-.900.600-1.800 1.300-1.800 2.700h2c0-.500.400-.800 1-1.200A3.500 3.500 0 0 0 12 6.500z",
  moon: "M14.500 3.500a8.700 8.700 0 1 0 6 11.800A7.500 7.500 0 0 1 14.500 3.500z",
  apple: "M12.300 7.600C12.300 5 13.600 3 16.300 2.500c.200 2.500-1.300 4.600-4 5.100zM12 9c1.200-.900 2.400-1.300 3.700-1.200 2.700.2 4.300 2.400 4.300 5.300 0 4.200-2.800 8.400-5.600 8.400-.900 0-1.500-.4-2.400-.4s-1.500.4-2.400.4C6.800 21.500 4 17.300 4 13.100c0-2.900 1.600-5.100 4.300-5.300 1.300-.1 2.500.3 3.700 1.200z",
  calendar: "M7 2.500h2V4h6V2.500h2V4h2.500A1.500 1.500 0 0 1 21 5.500v14a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 19.500v-14A1.500 1.500 0 0 1 4.500 4H7zM5 9.500V19h14V9.500zM13.200 11a3.500 3.500 0 1 0 2.600 5.200 3.300 3.300 0 0 1-2.600-5.200z",
  convert: "M16 3.500 21 8l-5 4.500V9.200H4V6.800h12zM8 11.500v3.300h12v2.400H8v3.300L3 16z",
  star: "M12 1.800 15 5h4v4l3.200 3L19 15v4h-4l-3 3.200L9 19H5v-4l-3.200-3L5 9V5h4z",
  work: "M9 4.500A1.500 1.500 0 0 1 10.500 3h3A1.500 1.500 0 0 1 15 4.500V7h4.500A1.500 1.500 0 0 1 21 8.500v10a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500v-10A1.500 1.500 0 0 1 4.500 7H9zM11 5v2h2V5z",
  award: "M12 2.600l2.800 6 6.500.800-4.800 4.500 1.300 6.500L12 17.200l-5.800 3.200 1.300-6.500L2.700 9.400l6.500-.800z",
  shield: "M12 2.500 4.500 5.300v6c0 4.700 3.100 8.400 7.500 10.200 4.400-1.800 7.500-5.500 7.500-10.200v-6z",
  check: "M9.5 17.6 4 12.1l1.5-1.5 4 4 9-9L20 7.1z",
};

export function Icon({ name, size = 24 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

export function useTitle(title?: string) {
  useEffect(() => { document.title = title ? `${title} · ${brand.name}` : brand.name; }, [title]);
}

/** The brand's own drawings. */
export function TabIcon({ name, size = 28 }: { name: keyof typeof tabIcons; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: tabIcons[name] }} />;
}

/** A small scene of its own for each show without a picture: sea, or dunes for members. */
function Landscape({ title, isDunes }: { title: string; isDunes: boolean }) {
  const pick = [...title].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 997, 7);
  const set = isDunes ? covers.dunes : covers.sea;
  const [sky, ...waves] = set[pick % set.length]!;
  const shift = (pick * 13) % 26;
  const wave = (y: number, tall: number, x: number) => isDunes
    ? `M0 ${y + 8}C${20 + x} ${y + 4} ${30 + x} ${y - tall * 2} ${48 + x} ${y - tall * 2}C${62 + x} ${y - tall} 84 ${y + 4} 100 ${y}V100H0z`
    : `M${-x} ${y}q12.5 ${-tall} 25 0t25 0t25 0t25 0t25 0t25 0V100H0z`;
  return (
    <svg viewBox="0 0 100 100">
      <path fill={sky} d="M0 0H100V100H0z" />
      <circle fill={covers.moon} cx={28 + (pick % 5) * 6} cy={28 + (pick % 4) * 3} r={12 + (pick % 4) * 2} />
      {([[56, 9, shift], [70, 8, 26 - shift], [85, 7, shift / 2]] as const).map(([y, tall, x], i) => <path key={y} fill={waves[i]} d={wave(y, tall, x)} />)}
    </svg>
  );
}

/** A show's cover, or a scene drawn for it when it has no picture. */
export function Cover({ src, title, class: extra = "", isDunes = false }: { src: string | null; title: string; class?: string; isDunes?: boolean }) {
  if (src) return <img class={`cover ${extra}`} src={src} alt="" loading="lazy" />;
  return <div class={`cover ${extra}`} aria-hidden="true"><Landscape title={title} isDunes={isDunes} /></div>;
}

export function Problem({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div class="problem" role="alert">
      <p>{message}</p>
      {retry && <button class="quiet" onClick={retry}>{say`Try again`}</button>}
    </div>
  );
}

export const Loading = () => <div class="loading" role="status"><span>{say`Loading`}</span></div>;

export function Empty({ title, children }: { title: string; children: ComponentChildren }) {
  return <div class="empty"><h2>{title}</h2><p>{children}</p></div>;
}

export function PlayButton({ episode, large = false, repeat }: { episode: Episode; large?: boolean; repeat?: Repeat | null }) {
  const state = player.use();
  const current = state.episode?.id === episode.id;
  const playing = current && state.playing;
  const label = playing ? say`Pause` : say`Play`;
  return (
    <button class={large ? "primary" : "round"} aria-label={large ? undefined : `${label} ${episode.title}`} onClick={() => (current && (playing || repeat === undefined) ? toggle() : void play(episode, { repeat }))}>
      <Icon name={playing ? "pause" : "play"} />
      {large && label}
    </button>
  );
}

function place(episode: Episode, at: Progress | undefined): string {
  if (episode.isInvocation) return length(episode.durationMs) + (episode.usualTimes ? say` · ${episode.usualTimes} times` : "");
  if (at?.finished) return say`Played`;
  if (at && at.positionMs > 5000) return say`${length(episode.durationMs - at.positionMs)} left`;
  return length(episode.durationMs);
}

/** Choices in one line that slides sideways, starting where the chosen one can be seen. */
export function Slide({ class: kind, label, role = "group", children }: { class: string; label?: string; role?: "group" | "navigation"; children: ComponentChildren }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = row.current!.querySelector("[aria-pressed=true], [aria-current]");
    if (!chosen) return;
    const [outer, inner] = [row.current!.getBoundingClientRect(), chosen.getBoundingClientRect()];
    row.current!.scrollLeft += inner.x + inner.width / 2 - outer.x - outer.width / 2;
  }, [toChildArray(children).length]);
  return <div class={`${kind} slide`} role={role} aria-label={label} ref={row}>{children}</div>;
}

/** One line that opens to show more, so a page isn't full of settings nobody is using. Opening one closes the others in its group. */
export function Drawer({ title, about, group, picture, open, children }: { title: string; about?: string; group?: string; picture?: ComponentChildren; open?: boolean; children: ComponentChildren }) {
  return (
    <details class="drawer" name={group} open={open}>
      <summary>{picture}<span class="about"><strong>{title}</strong>{about && <span class="meta">{about}</span>}</span></summary>
      <div class="inside">{children}</div>
    </details>
  );
}

/** One of a row of pictures that slides sideways. */
export function EpisodeCard({ episode }: { episode: Episode }) {
  const at = progress.use()[episode.id];
  return (
    <li class="card" data-fx={episode.isFree ? undefined : "dust"}>
      <div class="picture"><Cover src={episode.coverUrl} title={episode.showTitle} isDunes={!episode.isFree} /><PlayButton episode={episode} /></div>
      <Link to={`/episode/${episode.id}`} class="name">{episode.title}</Link>
      <p class="meta">{place(episode, at)}{!episode.isFree && say` · Members`}</p>
      <TimeButton episode={episode} />
    </li>
  );
}

/** What they were last listening to, with a moon as full as the part they have heard. */
export function LastListened({ episode }: { episode: Episode }) {
  const at = progress.use()[episode.id];
  return (
    <div class="last" data-fx={episode.isFree ? undefined : "dust"}>
      <Moon part={at ? at.positionMs / episode.durationMs : 0} />
      <div class="about"><Link to={`/episode/${episode.id}`} class="name">{episode.title}</Link><p class="meta">{place(episode, at)}</p><TimeButton episode={episode} /></div>
      <PlayButton episode={episode} />
    </div>
  );
}

export function EpisodeRow({ episode, showName = true, picture = showName, rank, repeat }: { episode: Episode; showName?: boolean; picture?: boolean; rank?: number; repeat?: Repeat | null }) {
  const at = progress.use()[episode.id];
  const part = at && !at.finished && !episode.isInvocation ? at.positionMs / episode.durationMs : 0;
  return (
    <li class="episode" data-fx={episode.isFree ? undefined : "dust"}>
      {rank && <span class="rank">{rank}</span>}
      {picture && <Cover src={episode.coverUrl} title={episode.showTitle} isDunes={!episode.isFree} />}
      <div class="about">
        <Link to={`/episode/${episode.id}`} class="name">{episode.title}</Link>
        <p class="meta">{showName ? `${episode.showTitle} · ` : episode.isInvocation ? "" : `${date(episode.publishAt)} · `}{place(episode, at)}{!episode.isFree && say` · Members`}</p>
        {part > 0.01 && <div class="bar"><span style={{ width: `${part * 100}%` }} /></div>}
        <TimeButton episode={episode} />
      </div>
      <PlayButton episode={episode} repeat={repeat} />
    </li>
  );
}

/** Decorative: the app's name is always written beside it. */
export const Logo = () => (
  <span class="logo" aria-hidden="true" style={{ maskImage: `url("${logo}")`, background: `light-dark(${brand.logo.light}, ${brand.logo.dark})` }} />
);
