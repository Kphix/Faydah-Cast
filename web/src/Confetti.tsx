import { useEffect, useState } from "preact/hooks";

const COLOURS = ["#cdb166", "#16b2ff", "#c4e6ff", "#f0dca4", "#ffffff"];
const PIECES = 70;
const LASTS_MS = 4500;

/** Paper falling over everything for a few seconds. Someone who asked their phone for less motion doesn't get it. */
export function Confetti() {
  const [pieces, setPieces] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches ? [] : Array.from({ length: PIECES }, (_, i) => ({
    left: `${Math.random() * 100}%`,
    background: COLOURS[i % COLOURS.length]!,
    animationDelay: `${Math.random() * 0.9}s`,
    animationDuration: `${2 + Math.random() * 1.5}s`,
    "--drift": `${Math.random() * 160 - 80}px`,
    "--turns": `${360 + Math.random() * 900}deg`,
  })));
  useEffect(() => {
    const timer = setTimeout(() => setPieces([]), LASTS_MS);
    return () => clearTimeout(timer);
  }, []);
  return pieces.length > 0 ? <div class="confetti" aria-hidden="true">{pieces.map((style, i) => <i key={i} style={style} />)}</div> : null;
}
