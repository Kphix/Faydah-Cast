import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { daily } from "./wording";
import { startSight } from "./compass";
import { locale, say } from "./say";
import { moves } from "./scene";
import { along, between, ease, looking, onScreen, type Sight, toKaaba, type Vector } from "./sight";
import { Icon } from "./ui";
import type { Where } from "./where";

/** Within this many degrees counts as facing it. Phone compasses aren't more exact than this. */
export const FACING = 5;
/** Once facing it, a shaking compass has to go this far before the words change back. */
const LEFT_IT = 8;
/** Looking more steeply than this, the camera has no clear direction. */
const TOO_STEEP = 60;
const SILENT_MS = 4000;
/** Web pages can't ask a camera how wide it sees. Most phones' main cameras film about 65 degrees along the long side. The middle of the screen is right whatever this is. */
const LONG_SIDE = 2 * Math.tan((65 / 2) * (Math.PI / 180));
const EYES = 1.5; // Metres above the floor.
const GOLD = "#cdb166";

type Guide = "waiting" | "lean" | "raise" | "lower" | "there" | "right" | "left";

/** The back camera, or an error that says what to do. Nothing is recorded. */
async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(say`This browser can't show the camera. Use the compass instead.`);
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (problem) {
    console.warn("No camera:", problem);
    throw new Error((problem as Error).name === "NotAllowedError"
      ? say`The camera wasn't allowed. Allow it in your browser's settings, or use the compass instead.`
      : say`The camera didn't open. Another app may be using it. You can use the compass instead.`);
  }
}

export interface Opened { camera: MediaStream; follow: (onSight: (sight: Sight | null) => void) => void; close: () => void }

/** Call straight from a tap, because phones ask for permission then. The compass comes first: iPhones refuse to ask about it later. */
export async function openSight(): Promise<Opened> {
  let tell: ((sight: Sight | null) => void) | null = null;
  let latest: Sight | null | undefined;
  const stop = await startSight((sight) => { latest = sight; tell?.(sight); });
  try {
    const camera = await openCamera();
    return { camera, follow: (onSight) => { tell = onSight; if (latest !== undefined) onSight(latest); }, close: () => { stop(); camera.getTracks().forEach((track) => track.stop()); } };
  } catch (problem) {
    stop();
    throw problem;
  }
}

/** Draws what sits on top of the camera's picture: marks along the horizon, a golden path over the floor, and the Kaaba at the end of it. */
function paint(pen: CanvasRenderingContext2D, { width, height, zoom, sight, bearing, there, time }: { width: number; height: number; zoom: number; sight: Sight; bearing: number; there: boolean; time: number }) {
  const at = (place: Vector) => { const spot = onScreen(sight, place, zoom); return spot && ([spot[0] + width / 2, spot[1] + height / 2] as const); };
  const shape = (places: Vector[], fill: string | CanvasGradient) => {
    const spots = places.map(at);
    if (spots.some((spot) => !spot)) return;
    pen.beginPath();
    spots.forEach((spot) => pen.lineTo(spot![0], spot![1]));
    pen.closePath();
    pen.fillStyle = fill;
    pen.fill();
  };
  pen.clearRect(0, 0, width, height);
  pen.shadowColor = "rgb(0 0 0 / 0.6)";
  pen.shadowBlur = 4;

  // The horizon, with north, east, south and west.
  pen.textAlign = "center";
  pen.font = "600 17px system-ui, sans-serif";
  const names: Record<number, string> = { 0: say`N`, 90: say`E`, 180: say`S`, 270: say`W` };
  for (let mark = 0; mark < 360; mark += 10) {
    const foot = at(along(mark, 100, 0, 0));
    const top = at(along(mark, 100, 0, names[mark] ? 4 : 2));
    if (!foot || !top || Math.abs(foot[0] - width / 2) > width) continue;
    pen.strokeStyle = "rgb(255 255 255 / 0.8)";
    pen.lineWidth = names[mark] ? 3 : 1.5;
    pen.beginPath();
    pen.moveTo(...foot);
    pen.lineTo(...top);
    pen.stroke();
    const name = names[mark];
    if (name) { pen.fillStyle = "#fff"; pen.fillText(name, top[0], top[1] - 6); }
  }
  pen.shadowBlur = 0;

  // The path starts at their feet. Arrows drift along it, towards the Kaaba.
  const END = 22;
  let start = 0.6;
  while (start < END && !(at(along(bearing, start, -0.45, -EYES)) && at(along(bearing, start, 0.45, -EYES)))) start += 0.2;
  pen.globalAlpha = there ? 0.62 : 0.42;
  shape([along(bearing, start, -0.45, -EYES), along(bearing, END, -0.45, -EYES), along(bearing, END, 0.45, -EYES), along(bearing, start, 0.45, -EYES)], GOLD);
  pen.globalAlpha = 0.95;
  const drift = moves() ? (time / 1600) % 1 : 0;
  for (let far = 0.9 + drift; far < END - 1; far += 1) {
    const arrow = [[0, 0.45], [0.32, 0.05], [0.32, -0.15], [0, 0.25], [-0.32, -0.15], [-0.32, 0.05]] as const;
    shape(arrow.map(([aside, ahead]) => along(bearing, far + ahead, aside, -EYES)), "#fff8e2");
  }
  pen.globalAlpha = 1;

  // The Kaaba, seen a little from one corner, with its gold band.
  const far = END + 4;
  const corners = [45, 135, 225, 315].map((turn) => { const r = (turn + 25) * (Math.PI / 180); return [Math.cos(r) * 1.9, Math.sin(r) * 1.9] as const; });
  const wall = (a: number, b: number, low: number, high: number) => [[a, low], [b, low], [b, high], [a, high]].map(([corner, tall]) => along(bearing, far + corners[corner!]![1], corners[corner!]![0], tall));
  const [floor, roof] = [-EYES, 1.7];
  const middle = at(along(bearing, far, 0, 0));
  if (middle) {
    const size = (zoom / far) * 4.5;
    const glow = pen.createRadialGradient(...middle, 0, ...middle, size);
    glow.addColorStop(0, there ? "rgb(240 220 164 / 0.85)" : "rgb(240 220 164 / 0.4)");
    glow.addColorStop(1, "rgb(240 220 164 / 0)");
    pen.fillStyle = glow;
    pen.fillRect(middle[0] - size, middle[1] - size, size * 2, size * 2);
  }
  // Only the walls that face the viewer, which are those whose corners run left to right.
  for (let a = 0; a < 4; a++) {
    const b = (a + 1) % 4;
    if (corners[b]![0] <= corners[a]![0]) continue;
    const isLit = corners[b]![1] > corners[a]![1];
    shape(wall(a, b, floor, roof), isLit ? "#23211f" : "#0e0d0c");
    shape(wall(a, b, roof - 1.05, roof - 0.7), isLit ? GOLD : "#a88d49");
  }
}

/** The camera's picture with the Qiblah drawn over it, over the whole screen. */
export function QiblaCamera({ here, bearing, offset, opened, onClose }: { here: Where; bearing: number; offset: number; opened: Opened; onClose: (problem?: string) => void }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const [guide, setGuide] = useState<Guide>("waiting");
  const [apart, setApart] = useState(0);
  const done = useRef(onClose);
  done.current = onClose;
  // True north and magnetic north differ, so the direction is moved to match what the compass reads.
  const wanted = useRef(0);
  wanted.current = bearing - offset;

  // A layout effect, because only its clean-up runs at once. The camera has to go off as the view closes.
  useLayoutEffect(() => {
    sheet.current!.showModal();
    video.current!.srcObject = opened.camera;
    video.current!.play().catch((problem) => console.warn("The camera's picture didn't start:", problem));
    let newest: Sight | null = null;
    let shown: Sight | null = null;
    let heard = false;
    let guiding: Guide = "waiting";
    let last = 0;
    let waiting = 0;
    opened.follow((sight) => { heard = true; newest = sight; });
    const silent = setTimeout(() => { if (!heard) done.current(say`This device isn't giving a compass reading. Use the direction above with another compass.`); }, SILENT_MS);

    const frame = (time: number) => {
      waiting = requestAnimationFrame(frame);
      const canvas = layer.current!;
      const pen = canvas.getContext("2d")!;
      const [width, height, sharp] = [canvas.clientWidth, canvas.clientHeight, Math.min(2, devicePixelRatio || 1)];
      if (canvas.width !== Math.round(width * sharp) || canvas.height !== Math.round(height * sharp)) [canvas.width, canvas.height] = [Math.round(width * sharp), Math.round(height * sharp)];
      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      let next: Guide = heard ? "lean" : "waiting";
      if (newest) {
        shown = shown ? ease(shown, newest, 1 - Math.exp(-(time - last) / 120)) : newest;
        const { bearing: facing, height: tilt } = looking(shown);
        const turn = between(facing, wanted.current);
        next = tilt < -TOO_STEEP ? "raise" : tilt > TOO_STEEP ? "lower" : Math.abs(turn) <= (guiding === "there" ? LEFT_IT : FACING) ? "there" : turn > 0 ? "right" : "left";
        setApart(Math.round(Math.abs(turn)));
        const { videoWidth, videoHeight } = video.current!;
        // The picture fills the screen, so part of it is cut off.
        const zoom = (Math.max(videoWidth, videoHeight) || Math.max(width, height)) * (videoWidth ? Math.max(width / videoWidth, height / videoHeight) : 1) / LONG_SIDE;
        paint(pen, { width, height, zoom, sight: shown, bearing: wanted.current, there: next === "there", time });
      } else pen.clearRect(0, 0, width, height);
      last = time;
      if (next === guiding) return;
      guiding = next;
      setGuide(next);
      if (next === "there") navigator.vibrate?.(60);
    };
    waiting = requestAnimationFrame(frame);
    // The camera's light should never stay on behind another app.
    const hidden = () => { if (document.hidden) done.current(); };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      cancelAnimationFrame(waiting);
      clearTimeout(silent);
      document.removeEventListener("visibilitychange", hidden);
      opened.close();
    };
  }, [opened]);

  const words: Record<Guide, string> = {
    waiting: say`Finding north`, lean: say`Lean your phone back for a moment, as if reading it`, raise: say`Hold your phone up in front of you`, lower: say`Lower your phone towards the horizon`,
    there: say`You are facing the Qiblah`, right: say`Turn right`, left: say`Turn left`,
  };
  const turning = guide === "right" || guide === "left";
  return (
    <dialog class={`sight${guide === "there" ? " there" : ""}`} ref={sheet} aria-label={daily.qibla.name} onClose={() => onClose()}>
      <video ref={video} muted playsInline aria-hidden="true" />
      <canvas ref={layer} aria-hidden="true" />
      <button class="shut" aria-label={say`Close the camera`} onClick={() => onClose()}><Icon name="close" /></button>
      {turning && <svg class={`way ${guide}`} viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3l9 9-9 9" /></svg>}
      <div class="words">
        <p class="now"><strong role="status">{words[guide]}</strong>{turning && <span aria-hidden="true">{apart}°</span>}</p>
        <p class="meta">{say`${Math.round(toKaaba(here)).toLocaleString(locale)} km to the Kaaba`}</p>
        <p class="meta">{say`If it seems wrong, step away from metal and move the phone in a figure of eight.`}</p>
      </div>
    </dialog>
  );
}
