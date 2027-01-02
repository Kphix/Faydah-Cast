import type { ToHost } from "../../shared/types";
import { api } from "./api";
import { quiet } from "./live";
import { type Line, openLine } from "./line";
import workletUrl from "./mic-worklet.js?url&no-inline";
import { stop as stopEpisode } from "./player";
import { refreshMe, Store } from "./state";

// The owner's side of a live class: the microphone becomes MP3 here, and goes out in small pieces.

const KBPS = 64;
const SEND_EVERY_MS = 250;
/** What is kept to send when the connection comes back. Anything older is let go, so the class doesn't fall behind. */
const KEEP_BYTES = (KBPS * 1000 / 8) * 10;
const REPLACED = 4001;

export interface Broadcast {
  id: string;
  /** "micOff" is a phone call or another app taking the microphone. "elsewhere" is the same class opened on another device. */
  step: "connecting" | "on" | "lost" | "micOff" | "elsewhere" | "ended";
  muted: boolean;
  /** From 0 to 1. */
  level: number;
  listening: number;
  /** Goes up whenever the messages have changed. */
  changes: number;
}
export const broadcast = new Store<Broadcast | null>(null);
const update = (change: Partial<Broadcast>) => { const now = broadcast.get(); if (now) broadcast.set({ ...now, ...change }); };

interface Encoder { encodeBuffer(samples: Int16Array): Uint8Array }
let line: Line | null = null;
let stream: MediaStream | null = null;
let context: AudioContext | null = null;
let awake: WakeLockSentinel | null = null;
let waiting: Uint8Array[] = [];
let sentAt = 0;

const keepAwake = async () => { awake = await navigator.wakeLock?.request("screen").catch(() => null) ?? null; };

/** Asks for the microphone first, so nobody is told about a class that can't be heard. */
export async function openMic(): Promise<void> {
  if (stream?.active && context?.state === "running") return;
  closeMic();
  stopEpisode();
  quiet();
  try {
    const [{ Mp3Encoder }, mic] = await Promise.all([
      import("@breezystack/lamejs"),
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }),
    ]);
    stream = mic;
    context = new AudioContext({ latencyHint: "playback" });
    await context.audioWorklet.addModule(workletUrl);
    await context.resume();
    const encoder: Encoder = new Mp3Encoder(1, context.sampleRate, KBPS);
    const node = new AudioWorkletNode(context, "mic", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => take(encoder, data);
    context.createMediaStreamSource(mic).connect(node);
    const stopped = () => { if (stream === mic && broadcast.get()) update({ step: "micOff", level: 0 }); };
    mic.getAudioTracks()[0]!.onended = stopped;
    const mine = context;
    mine.onstatechange = () => { if (mine === context && mine.state !== "running") stopped(); };
    void keepAwake();
  } catch (error) {
    closeMic();
    const name = error instanceof DOMException ? error.name : "";
    throw new Error(name === "NotAllowedError" ? "The microphone is blocked. Allow it for this site in your browser's settings, then try again."
      : name === "NotFoundError" ? "No microphone was found on this device." : "The microphone couldn't start. Close other apps that use it, then try again.");
  }
}

export function closeMic() {
  stream?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
  stream = null;
  const old = context;
  context = null;
  void old?.close().catch(() => {});
  void awake?.release().catch(() => {});
  awake = null;
  waiting = [];
}

function take(encoder: Encoder, heard: Float32Array) {
  const muted = broadcast.get()?.muted ?? false;
  const samples = new Int16Array(heard.length);
  let loudest = 0;
  // Muted still sends silence, so nobody's phone thinks the class has stopped.
  if (!muted) for (let i = 0; i < heard.length; i++) {
    const level = Math.max(-1, Math.min(1, heard[i]!));
    loudest = Math.max(loudest, Math.abs(level));
    samples[i] = level * 32_767;
  }
  const mp3 = encoder.encodeBuffer(samples);
  if (!line) return mic.set(loudest);
  if (mp3.length) waiting.push(new Uint8Array(mp3));
  if (Date.now() - sentAt < SEND_EVERY_MS) return;
  sentAt = Date.now();
  update({ level: loudest });
  let size = waiting.reduce((total, piece) => total + piece.length, 0);
  while (size > KEEP_BYTES) size -= waiting.shift()!.length;
  const whole = new Uint8Array(size);
  let at = 0;
  for (const piece of waiting) { whole.set(piece, at); at += piece.length; }
  if (size > 0 && line.send(whole.buffer)) waiting = [];
}
/** How loud the microphone is before the class starts, to check it. */
export const mic = new Store(0);

/** Goes on air in a class that has been made. Also brings it back after the page was closed, or from another device. */
export function goOnAir(id: string) {
  line?.close();
  waiting = [];
  broadcast.set({ id, step: "connecting", muted: false, level: 0, listening: 0, changes: 0 });
  line = openLine<ToHost>(`/admin/live/${id}/line`, {
    onOpen() {
      line!.send(broadcast.get()!.muted ? "muted" : "speaking");
      update({ step: stream?.active ? "on" : "micOff", changes: broadcast.get()!.changes + 1 });
    },
    onMessage(message) {
      if (message.type === "listening") update({ listening: message.listening });
      else if (message.type === "changed") update({ changes: broadcast.get()!.changes + 1 });
      else off("ended");
    },
    onLost(code) {
      if (code === REPLACED) { off("elsewhere"); return false; }
      update({ step: "lost" });
      return true;
    },
  });
}

export function mute(muted: boolean) {
  update({ muted, level: 0 });
  line?.send(muted ? "muted" : "speaking");
}

/** After a call, or when coming back to the class. */
export async function micBack(): Promise<void> {
  await openMic();
  update({ step: "on" });
}

function off(step: "ended" | "elsewhere") {
  line?.close();
  line = null;
  closeMic();
  update({ step, level: 0 });
  refreshMe().catch((error) => console.warn("Not refreshed:", error));
}

export async function endClass(id: string): Promise<void> {
  await api(`/admin/live/${id}/end`, { method: "POST", body: {} });
  if (broadcast.get()?.id === id) off("ended");
  else await refreshMe();
}

export const isOnAir = () => { const now = broadcast.get(); return now !== null && now.step !== "ended" && now.step !== "elsewhere"; };

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && isOnAir()) void keepAwake(); });
addEventListener("beforeunload", (event) => { if (isOnAir()) event.preventDefault(); });
