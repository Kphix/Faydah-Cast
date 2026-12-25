import { scene } from "../../brand/scene";
import { player } from "./player";
import { mode } from "./look";
import { Store } from "./state";

const still = matchMedia("(prefers-reduced-motion: reduce)");
const KEY = "motion";
/** The moving background and tap effects. Starts off for anyone whose phone asks for less movement. */
export const motion = new Store(localStorage.getItem(KEY) ? localStorage.getItem(KEY) === "on" : !still.matches);
export function setMotion(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  motion.set(on);
}

const shownMode = () => document.documentElement.dataset.mode;
export const moves = () => motion.get() && shownMode() !== "read";

/** How many things on screen want the desert behind them. */
let storms = 0;
export function startStorm(): () => void {
  storms++;
  document.documentElement.toggleAttribute("data-storm", true);
  wake();
  return () => {
    storms--;
    document.documentElement.toggleAttribute("data-storm", storms > 0);
    wake();
  };
}
export const isStorm = () => storms > 0;

const MOST_DROPS = 4;
const DROP_SECONDS = 2;
/** A slow swell looks the same at 30 frames a second, and uses half the battery of 60. */
const FRAME_SECONDS = 0.03;

const canvas = document.createElement("canvas");
canvas.className = "sea";
canvas.setAttribute("aria-hidden", "true");
const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
let places: Record<"R" | "T" | "M" | "S" | "L" | "D", WebGLUniformLocation | null> | null = null;

const state = { water: 20, sand: 20, speed: 0, storm: 0, day: 0 };
let drops: { x: number; y: number; age: number }[] = [];
let waiting = 0;
let last = 0;

function build() {
  if (!gl) return;
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}"], [gl.FRAGMENT_SHADER, scene]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "a");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return console.warn("The background can't be drawn here:", gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // One triangle that covers the screen.
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const find = (name: string) => gl.getUniformLocation(program, name);
  places = { R: find("R"), T: find("T"), M: find("M"), S: find("S"), L: find("L"), D: find("D") };
}

/** Drawn small and stretched. The water is soft, so nobody can tell, and old phones keep up. */
function resize() {
  const scale = Math.min(0.8, 620 / innerHeight);
  canvas.width = Math.max(1, Math.floor(innerWidth * scale));
  canvas.height = Math.max(1, Math.floor(innerHeight * scale));
}

function draw() {
  canvas.hidden = !places || shownMode() === "read";
  if (!gl || !places || canvas.hidden) return;
  const falling = new Float32Array(MOST_DROPS * 4);
  drops.forEach(({ x, y, age }, i) => falling.set([x / innerHeight, 1 - y / innerHeight, age, 1], i * 4));
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.uniform2f(places.R, canvas.width, canvas.height);
  gl.uniform1f(places.T, state.water);
  gl.uniform1f(places.S, state.sand);
  gl.uniform1f(places.M, state.storm);
  gl.uniform1f(places.L, state.day);
  gl.uniform4fv(places.D, falling);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

const toward = (from: number, to: number, step: number) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), step);

function frame(now: number) {
  waiting = 0;
  const seconds = Math.min(0.1, (now - last) / 1000);
  if (seconds < FRAME_SECONDS) return void (waiting = requestAnimationFrame(frame));
  last = now;
  const wanted = player.get().playing && moves() ? 1 : 0;
  const storm = isStorm() ? 1 : 0;
  const day = shownMode() === "day" ? 1 : 0;
  // It gathers pace and settles, rather than starting and stopping dead.
  state.speed += (wanted - state.speed) * (1 - Math.exp(-seconds * 2.6));
  if (Math.abs(wanted - state.speed) < 0.01) state.speed = wanted;
  state.water += seconds * state.speed;
  state.sand += seconds * state.speed;
  state.storm = motion.get() ? toward(state.storm, storm, seconds * 1.5) : storm;
  state.day = motion.get() ? toward(state.day, day, seconds * 1.6) : day;
  for (const drop of drops) drop.age += seconds;
  drops = drops.filter(({ age }) => age < DROP_SECONDS);
  draw();
  if (state.speed || state.storm !== storm || state.day !== day || drops.length) waiting = requestAnimationFrame(frame);
}

/** Draws again, and keeps drawing only while something is moving. */
export function wake() {
  if (waiting || document.hidden) return;
  last = performance.now() - FRAME_SECONDS * 1000 - 4;
  waiting = requestAnimationFrame(frame);
}

export function drop(x: number, y: number) {
  drops = [...drops, { x, y, age: 0 }].slice(-MOST_DROPS);
  wake();
}

export function startScene() {
  document.body.prepend(canvas);
  build();
  resize();
  state.day = shownMode() === "day" ? 1 : 0;
  draw();
  addEventListener("resize", () => { resize(); wake(); });
  document.addEventListener("visibilitychange", wake);
  player.watch(wake);
  motion.watch(wake);
  mode.watch(wake);
  new MutationObserver(wake).observe(document.documentElement, { attributeFilter: ["data-mode"] });
  canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); places = null; canvas.hidden = true; });
  canvas.addEventListener("webglcontextrestored", () => { build(); wake(); });
}
