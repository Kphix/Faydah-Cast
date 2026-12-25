import { useEffect, useRef, useState } from "preact/hooks";
import { Cheer } from "./Cheer";
import { clock } from "./format";
import { MarkButton } from "./library";
import { BACK_SECONDS, FORWARD_SECONDS, player, seek, setSpeed, skip, SPEEDS, stop, toggle } from "./player";
import { PlayerReflections } from "./reflections";
import { RepeatPanel } from "./RepeatPanel";
import { Link } from "./router";
import { Cover, Icon } from "./ui";

export function PlayerBar() {
  const { episode, playing, waiting, position, duration, speed, error, ended } = player.use();
  const sheet = useRef<HTMLDialogElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    document.body.classList.toggle("has-player", episode !== null);
    if (!episode) sheet.current?.close();
  }, [episode]);
  if (!episode) return null;

  const at = dragging ?? position;
  const mainButton = (size: number) => (
    <button class={`round solid ${waiting ? "waiting" : ""}`} aria-label={playing ? "Pause" : ended ? "Play again" : "Play"} onClick={toggle}>
      <Icon name={playing ? "pause" : ended ? "repeat" : "play"} size={size} />
    </button>
  );
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;

  return (
    <>
      <section class="player-bar" aria-label="Player">
        <div class="bar"><span style={{ width: `${duration ? (position / duration) * 100 : 0}%` }} /></div>
        <button class="open" aria-label={`Open player: ${episode.title}`} onClick={() => sheet.current?.showModal()}>
          <Cover src={episode.coverUrl} title={episode.showTitle} />
          <span class="about"><span class="name">{episode.title}</span><span class="meta">{error ?? episode.showTitle}</span></span>
        </button>
        {mainButton(22)}
      </section>

      <dialog class="player-sheet" ref={sheet} aria-label="Now playing">
        <Cheer />
        <header>
          <button class="round" aria-label="Close player" onClick={() => sheet.current?.close()}><Icon name="down" /></button>
          <button class="quiet" onClick={stop}>Stop</button>
        </header>
        <Cover src={episode.coverUrl} title={episode.showTitle} class="large" />
        <h2><Link to={`/episode/${episode.id}`} onClickCapture={() => sheet.current?.close()}>{episode.title}</Link></h2>
        <p class="meta">{episode.showTitle}</p>
        <input
          type="range" min={0} max={Math.floor(duration)} step={1} value={at} aria-label="Position" aria-valuetext={`${clock(at)} of ${clock(duration)}`}
          style={{ "--done": `${duration ? (at / duration) * 100 : 0}%` }}
          onInput={(event) => setDragging(Number(event.currentTarget.value))}
          onChange={(event) => { seek(Number(event.currentTarget.value)); setDragging(null); }}
        />
        <div class="times"><span>{clock(at)}</span><span>-{clock(duration - at)}</span></div>
        <div class="controls">
          <button class="speed" aria-label={`Speed ${speed} times. Change to ${nextSpeed} times`} onClick={() => setSpeed(nextSpeed)}>{speed}×</button>
          <button class="skip" aria-label={`Back ${BACK_SECONDS} seconds`} onClick={() => skip(-BACK_SECONDS)}>−{BACK_SECONDS}</button>
          {mainButton(34)}
          <button class="skip" aria-label={`Forward ${FORWARD_SECONDS} seconds`} onClick={() => skip(FORWARD_SECONDS)}>+{FORWARD_SECONDS}</button>
          <MarkButton list="favourites" episode={episode} iconOnly />
        </div>
        <RepeatPanel />
        <PlayerReflections key={episode.id} episode={episode} />
        {error && <p class="problem" role="alert">{error}</p>}
      </dialog>
    </>
  );
}
