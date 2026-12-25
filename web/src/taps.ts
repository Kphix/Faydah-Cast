import { drop, isStorm, moves } from "./scene";

/**
 * What a tap looks like: a drop falling in water, or, on members' episodes, the button blowing away as sand and
 * settling again. It is drawn on its own layer above everything, so buttons always act at once.
 */
interface Effect { start: number; ms: number; draw: (part: number) => void; end?: () => void }

const layer = document.createElement("canvas");
layer.className = "taps";
layer.setAttribute("aria-hidden", "true");
layer.setAttribute("popover", "manual"); // So it can sit above an open player, which is above everything else.
const pen = layer.getContext("2d")!;
let effects: Effect[] = [];
let waiting = 0;
let sharp = 1;

function frame(now: number) {
  waiting = 0;
  pen.setTransform(sharp, 0, 0, sharp, 0, 0);
  pen.clearRect(0, 0, innerWidth, innerHeight);
  effects = effects.filter((effect) => {
    const part = (now - effect.start) / effect.ms;
    if (part >= 1) effect.end?.();
    else effect.draw(Math.max(0, part));
    return part < 1;
  });
  pen.globalAlpha = 1;
  if (effects.length) return void (waiting = requestAnimationFrame(frame));
  layer.width = layer.height = 1;
  if (layer.matches(":popover-open")) layer.hidePopover();
}

function show(effect: Omit<Effect, "start">) {
  if (!effects.length) {
    sharp = Math.min(2, devicePixelRatio || 1);
    layer.width = innerWidth * sharp;
    layer.height = innerHeight * sharp;
  }
  if ("showPopover" in layer) {
    // Shown again each time, because a player opened since then would cover it.
    if (layer.matches(":popover-open")) layer.hidePopover();
    layer.showPopover();
  }
  effects.push({ ...effect, start: performance.now() });
  if (!waiting) waiting = requestAnimationFrame(frame);
}

function droplet(x: number, y: number) {
  drop(x, y);
  const splash = Array.from({ length: 7 }, (_, i) => ({ across: (i - 3) * 17 + Math.random() * 12 - 6, up: 95 + Math.random() * 75, size: 1.8 + Math.random() * 2.6 }));
  const white = document.documentElement.dataset.mode === "day" ? "#0f6296" : "#fff";
  show({
    ms: 950,
    draw(part) {
      for (let i = 0; i < 3; i++) {
        const ring = (part - i * 0.13) / (1 - i * 0.13);
        if (ring <= 0) continue;
        pen.globalAlpha = (1 - ring) ** 1.6 * 0.85;
        pen.lineWidth = 2.6 * (1 - ring) + 0.5;
        pen.strokeStyle = i % 2 ? "#cdb166" : white;
        pen.beginPath();
        pen.arc(x, y, 6 + (1 - (1 - ring) ** 3) * (74 - i * 16), 0, 7);
        pen.stroke();
      }
      const time = part * 0.95;
      pen.fillStyle = "#fff";
      for (const { across, up, size } of splash) {
        const at = y - up * time + 230 * time * time;
        if (at > y + 8) continue;
        pen.globalAlpha = Math.min(1, (1 - part) * 1.6);
        pen.beginPath();
        pen.ellipse(x + across * time * 1.6, at, size, size * 1.25, 0, 0, 7);
        pen.fill();
      }
    },
  });
}

interface Grain { x: number; y: number; colour: string; strength: number; delay: number; far: number; sway: number }

/** Paints a copy of the button, then reads it back as coloured grains. */
function grains(button: Element): { all: Grain[]; size: number } | null {
  const box = button.getBoundingClientRect();
  const [width, height] = [Math.ceil(box.width), Math.ceil(box.height)];
  if (!width || !height) return null;
  const copy = document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  const ink = copy.getContext("2d", { willReadFrequently: true })!;
  const paint = (part: Element) => {
    const at = part.getBoundingClientRect();
    const style = getComputedStyle(part);
    const [left, top] = [at.x - box.x, at.y - box.y];
    if (part instanceof SVGSVGElement) {
      ink.save();
      ink.translate(left, top);
      ink.scale(at.width / (part.viewBox.baseVal.width || 24), at.height / (part.viewBox.baseVal.height || 24));
      for (const path of part.querySelectorAll("path")) {
        const { fill, stroke, strokeWidth } = getComputedStyle(path);
        const shape = new Path2D(path.getAttribute("d") ?? "");
        if (fill !== "none") { ink.fillStyle = fill; ink.fill(shape); }
        if (stroke !== "none") { ink.strokeStyle = stroke; ink.lineWidth = parseFloat(strokeWidth); ink.stroke(shape); }
      }
      return ink.restore();
    }
    ink.fillStyle = style.backgroundColor;
    ink.beginPath();
    ink.roundRect(left, top, at.width, at.height, Math.min(parseFloat(style.borderTopLeftRadius) * (style.borderTopLeftRadius.endsWith("%") ? at.width / 100 : 1) || 0, at.width / 2, at.height / 2));
    ink.fill();
    for (const inside of part.childNodes) {
      if (inside instanceof Element) paint(inside);
      if (!(inside instanceof Text)) continue;
      ink.fillStyle = style.color;
      ink.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      ink.textBaseline = "middle";
      for (const word of inside.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(inside, word.index);
        range.setEnd(inside, word.index + word[0].length);
        const place = range.getBoundingClientRect();
        ink.fillText(word[0], place.x - box.x, place.y - box.y + place.height / 2);
      }
    }
  };
  paint(button);
  const size = Math.max(2.5, Math.sqrt((width * height) / 2200));
  const { data } = ink.getImageData(0, 0, width, height);
  const all: Grain[] = [];
  for (let y = size / 2; y < height; y += size) {
    for (let x = size / 2; x < width; x += size) {
      const [red, green, blue, alpha] = data.subarray((Math.floor(y) * width + Math.floor(x)) * 4) as unknown as [number, number, number, number];
      if (alpha >= 40) all.push({ x: box.x + x, y: box.y + y, colour: `rgb(${red},${green},${blue})`, strength: alpha / 255, delay: (x / width) * 0.24, far: Math.random(), sway: Math.random() * 6.3 });
    }
  }
  return { all, size };
}

const latest = new WeakMap<Element, number>();

function dust(button: HTMLElement, { all, size }: { all: Grain[]; size: number }) {
  const stays = button.isConnected && button.getClientRects().length > 0;
  const turn = (latest.get(button) ?? 0) + 1;
  latest.set(button, turn);
  const fade = (opacity: string) => { if (stays && latest.get(button) === turn) button.style.opacity = opacity; };
  fade("0");
  show({
    ms: 1350,
    draw(part) {
      fade(part < 0.78 ? "0" : String((part - 0.78) / 0.22));
      for (const { x, y, colour, strength, delay, far, sway } of all) {
        const time = Math.max(0, part - delay * 0.5);
        let away = time < 0.5 ? 1 - (1 - time / 0.5) ** 2 : 1;
        if (stays && part > 0.55) {
          const back = Math.min(1, (part - 0.55) / 0.38);
          away *= 1 - back * back * (3 - 2 * back);
        }
        pen.globalAlpha = strength * (stays ? (1 - away * 0.55) * (part > 0.85 ? (1 - part) / 0.15 : 1) : (1 - away * 0.4) * (1 - part) ** 1.2);
        pen.fillStyle = colour;
        const grain = size * (1 - away * 0.45) + 0.4;
        pen.fillRect(x + away * (34 + far * 110) + Math.sin(sway + part * 5) * away * 14 - grain / 2, y - away * (10 + far * 46) + Math.cos(sway * 2 + part * 6) * away * 16 - grain / 2, grain, grain);
      }
    },
    end: () => fade(""),
  });
}

export function startTaps() {
  document.body.append(layer);
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("button, a, summary");
    if (!button || !moves()) return;
    const box = button.getBoundingClientRect();
    // Enter and Space also count as a click, but with no place on the screen.
    const [x, y] = event.clientX || event.clientY ? [event.clientX, event.clientY] : [box.x + box.width / 2, box.y + box.height / 2];
    // The picture is taken first and shown after the button has done its job.
    const sand = isStorm() || button.closest("[data-fx=dust]") ? grains(button) : null;
    setTimeout(() => (sand ? dust(button, sand) : droplet(x, y)));
  }, true);
}
