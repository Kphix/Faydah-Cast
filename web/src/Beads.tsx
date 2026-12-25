import { useEffect, useRef } from "preact/hooks";
import { moves } from "./scene";

/** However long the round, the heap holds at most this many beads, and refills. */
const HEAP = 100;
const FLIGHT_MS = 430;

/** Loose places inside an oval, filled from the middle outwards, so no two beads sit in a neat line. */
function spot(i: number, howMany: number, [x, y]: [number, number], width: number, height: number): [number, number] {
  const out = Math.sqrt((i + 0.5) / howMany);
  const turn = i * 2.39996 + 0.6;
  const nudge = (((i * 73) % 17) / 17 - 0.5) * 0.05;
  return [x + width * (out + nudge) * Math.cos(turn), y + height * (out - nudge) * Math.sin(turn)];
}

function drawBead(radius: number): HTMLCanvasElement {
  const bead = document.createElement("canvas");
  bead.width = bead.height = Math.ceil(radius * 2.6);
  const pen = bead.getContext("2d")!;
  const middle = bead.width / 2;
  const circle = (x: number, y: number, r: number, fill: string | CanvasGradient) => { pen.fillStyle = fill; pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill(); };
  circle(middle + radius * 0.12, middle + radius * 0.2, radius * 1.02, "rgb(0 0 0 / 0.28)");
  const wood = pen.createRadialGradient(middle - radius * 0.35, middle - radius * 0.4, radius * 0.08, middle, middle, radius);
  for (const [at, colour] of [[0, "#fff3cf"], [0.22, "#dcbc72"], [0.7, "#a87c34"], [1, "#5b3f12"]] as const) wood.addColorStop(at, colour);
  circle(middle, middle, radius, wood);
  circle(middle, middle, radius * 0.17, "rgb(50 32 6 / 0.75)");
  return bead;
}

/** Each tap carries one bead from the heap above into the bowl. The bowl's rim shows how far they are. */
export function Beads({ counted, target }: { counted: number; target: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const before = useRef(counted);
  const flying = useRef<{ bead: number; since: number }[]>([]);

  useEffect(() => {
    const board = canvas.current!;
    const heaps = counted >= target ? Math.ceil(target / HEAP) - 1 : Math.floor(counted / HEAP);
    const inHeap = Math.min(HEAP, target - heaps * HEAP);
    const moved = counted - heaps * HEAP;
    if (counted === before.current + 1 && moved > 0 && moves()) flying.current.push({ bead: moved - 1, since: performance.now() });
    before.current = counted;
    let waiting = 0;
    let picture: HTMLCanvasElement | null = null;

    const draw = () => {
      waiting = 0;
      const { width, height } = board.getBoundingClientRect();
      if (!width || !height) return;
      const sharp = Math.min(2, devicePixelRatio || 1);
      board.width = Math.round(width * sharp);
      board.height = Math.round(height * sharp);
      const pen = board.getContext("2d")!;
      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      const style = getComputedStyle(board);
      const bowl = Math.min(width * 0.31, height * 0.31);
      const centre: [number, number] = [width / 2, height - bowl - 12];
      const circle = (fill: string | CanvasGradient) => { pen.fillStyle = fill; pen.beginPath(); pen.arc(...centre, bowl, 0, 7); pen.fill(); };
      circle(style.getPropertyValue("--bowl"));
      const shade = pen.createRadialGradient(centre[0], centre[1] - bowl * 0.2, bowl * 0.2, ...centre, bowl);
      shade.addColorStop(0, "rgb(0 0 0 / 0)");
      shade.addColorStop(1, "rgb(0 0 0 / 0.34)");
      circle(shade);
      pen.lineWidth = 9;
      pen.lineCap = "round";
      pen.strokeStyle = style.getPropertyValue("--rim");
      pen.beginPath();
      pen.arc(...centre, bowl + 3, 0, 7);
      pen.stroke();
      if (counted > 0) {
        pen.strokeStyle = style.getPropertyValue("--fill");
        pen.beginPath();
        pen.arc(...centre, bowl + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (counted / target));
        pen.stroke();
      }
      const radius = Math.min(17, (bowl - 12) * Math.sqrt(0.74 / inHeap));
      picture ??= drawBead(radius * sharp);
      const put = ([x, y]: [number, number], size = 1) => { const wide = (picture!.width / sharp) * size; pen.drawImage(picture!, x - wide / 2, y - wide / 2, wide, wide); };
      const half = (height - 2 * bowl - 34) / 2;
      const heap = (i: number) => spot(i, inHeap, [width / 2, half + 8], Math.min(width * 0.4, half * 2.6) - radius, Math.max(8, half - radius));
      const rest = (i: number) => spot(i, inHeap, centre, bowl - radius - 6, bowl - radius - 6);
      const now = performance.now();
      flying.current = flying.current.filter(({ bead, since }) => now - since < FLIGHT_MS && bead < moved);
      for (let i = 0; i < inHeap - moved; i++) put(heap(i));
      const inAir = new Set(flying.current.map(({ bead }) => bead));
      for (let i = 0; i < moved; i++) if (!inAir.has(i)) put(rest(i));
      for (const { bead, since } of flying.current) {
        const time = (now - since) / FLIGHT_MS;
        const part = time * time * (3 - 2 * time);
        const [from, to] = [heap(inHeap - 1 - bead), rest(bead)];
        put([from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part], 1 + 0.4 * Math.sin(Math.PI * time));
      }
      if (flying.current.length) waiting = requestAnimationFrame(draw);
    };
    draw();
    const resized = new ResizeObserver(() => { picture = null; if (!waiting) waiting = requestAnimationFrame(draw); });
    resized.observe(board);
    const look = new MutationObserver(() => { if (!waiting) waiting = requestAnimationFrame(draw); });
    look.observe(document.documentElement, { attributeFilter: ["data-mode"] });
    return () => { cancelAnimationFrame(waiting); resized.disconnect(); look.disconnect(); };
  }, [counted, target]);
  return <canvas class="beads" ref={canvas} aria-hidden="true" />;
}
