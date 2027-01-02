import { useEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { Cheer } from "./Cheer";
import { clock } from "./format";
import { MarkButton } from "./library";
import { BACK_SECONDS, FORWARD_SECONDS, player, seek, setSpeed, skip, SPEEDS, stop, toggle } from "./player";
import { PlayerReflections } from "./reflections";
import { RepeatPanel } from "./RepeatPanel";
import { isLiveOn } from "./live";
import { Link } from "./router";
import { Moon } from "./Moon";
import { TimeButton } from "./reminders";
import { startStorm } from "./scene";
import { Track } from "./Track";
import { Cover, Icon } from "./ui";
import { ChapterList, ChapterNow, useChapters } from "./chapters";
import { Captions, CaptionsButton, Transcript, useLines } from "./words";
import { invocationWords } from "./wording";
import { say } from "./say";

export function PlayerBar() {
  const { episode, playing, waiting, position, duration, speed, error, ended } = player.use();
  const sheet = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  /** Only one of the two lists is open at a time. */
  const [reading, setReading] = useState<"words" | "chapters" | null>(null);
  const lines = useLines(isOpen ? episode : null);
  const chapters = useChapters(isOpen ? episode : null);

  useEffect(() => {
    document.body.classList.toggle("has-player", episode !== null || isLiveOn());
    if (!episode) sheet.current?.close();
  }, [episode]);
  // Members' episodes have the desert behind them, while the player is open.
  useEffect(() => (isOpen && episode && !episode.isFree ? startStorm() : undefined), [isOpen, episode]);
  useEffect(() => { document.documentElement.toggleAttribute("data-player-open", isOpen); }, [isOpen]);
  if (!episode) return null;

  const at = dragging ?? position;
  const mainButton = (size: number) => (
    <button class={`round solid ${waiting ? "waiting" : ""}`} aria-label={playing ? say`Pause` : ended ? say`Play again` : say`Play`} onClick={toggle}>
      <Icon name={playing ? "pause" : ended ? "repeat" : "play"} size={size} />
    </button>
  );
  const fold = (list: "words" | "chapters", label: string) => (
    <button class="fold" aria-expanded={reading === list} onClick={() => setReading(reading === list ? null : list)}>{label}<Icon name="down" size={18} /></button>
  );
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;

  return (
    <>
      <section class="player-bar" aria-label={say`Player`} data-fx={episode.isFree ? undefined : "dust"}>
        <div class="bar"><span style={{ width: `${duration ? (position / duration) * 100 : 0}%` }} /></div>
        <button class="open" aria-label={say`Open player: ${episode.title}`} onClick={() => { sheet.current?.showModal(); setOpen(true); }}>
          <Cover src={episode.coverUrl} title={episode.showTitle} isDunes={!episode.isFree} />
          <span class="about"><span class="name">{episode.title}</span><span class="meta">{error ?? episode.showTitle}</span></span>
        </button>
        {mainButton(22)}
      </section>

      <dialog class="player-sheet" ref={sheet} aria-label={say`Now playing`} onClose={() => setOpen(false)}>
        <Cheer />
        <header>
          <button class="round" aria-label={say`Close player`} onClick={() => sheet.current?.close()}><Icon name="down" /></button>
          <span>{episode.isInvocation ? invocationWords.title : episode.isFree ? say`Free episode` : say`Members`}</span>
          <button class="quiet" onClick={stop}>{say`Stop`}</button>
        </header>
        <Moon part={duration ? at / duration : 0} />
        <h2><Link to={`/episode/${episode.id}`} onClickCapture={() => sheet.current?.close()}>{episode.title}</Link></h2>
        <p class="meta">{episode.showTitle}</p>
        <Cover src={episode.coverUrl} title={episode.showTitle} class="large" isDunes={!episode.isFree} />
        {lines.length > 0 && <Captions lines={lines} />}
        {chapters.length > 0 && <ChapterNow chapters={chapters} at={at} />}
        <div class="track"><Track part={duration ? at / duration : 0} isStorm={!episode.isFree} />
        <input
          type="range" min={0} max={Math.floor(duration)} step={1} value={at} aria-label={say`Position`} aria-valuetext={say`${clock(at)} of ${clock(duration)}`}
          onInput={(event) => setDragging(Number(event.currentTarget.value))}
          onChange={(event) => { seek(Number(event.currentTarget.value)); setDragging(null); }}
        /></div>
        <div class="times"><span>{clock(at)}</span><span>-{clock(duration - at)}</span></div>
        <div class="controls">
          <button class="speed" aria-label={say`Speed ${speed} times. Change to ${nextSpeed} times`} onClick={() => setSpeed(nextSpeed)}>{speed}×</button>
          <button class="skip" aria-label={say`Back ${BACK_SECONDS} seconds`} onClick={() => skip(-BACK_SECONDS)}>−{BACK_SECONDS}</button>
          {mainButton(34)}
          <button class="skip" aria-label={say`Forward ${FORWARD_SECONDS} seconds`} onClick={() => skip(FORWARD_SECONDS)}>+{FORWARD_SECONDS}</button>
          <MarkButton list="favourites" episode={episode} iconOnly />
        </div>
        {(lines.length > 0 || chapters.length > 0) && (
          <div class="words-row">
            {lines.length > 0 && <CaptionsButton />}
            {chapters.length > 0 && fold("chapters", say`Chapters`)}
            {lines.length > 0 && fold("words", say`Transcript`)}
          </div>
        )}
        {chapters.length > 0 && reading === "chapters" && <ChapterList chapters={chapters} at={at} onPick={seek} />}
        {lines.length > 0 && reading === "words" && <Transcript key={episode.id} lines={lines} />}
        <TimeButton episode={episode} />
        <RepeatPanel />
        <PlayerReflections key={episode.id} episode={episode} lines={lines} />
        {error && <p class="problem" role="alert">{error}</p>}
      </dialog>
    </>
  );
}
