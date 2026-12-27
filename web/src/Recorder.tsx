import { useEffect, useRef, useState } from "preact/hooks";
import { clock } from "./format";
import { pause } from "./player";
import { say } from "./say";
import { Problem } from "./ui";

const LONGEST_SECONDS = 5 * 60;
const SHORTEST_MS = 1_000;
const RATE = 44_100;
const KBPS = 64;

/**
 * Phones record in different formats, and not every phone plays the others'. So whatever this one
 * recorded is turned into an MP3 here, which they all play.
 */
async function toMp3(recording: Blob): Promise<{ file: Blob; durationMs: number }> {
  const [{ Mp3Encoder }, sound] = await Promise.all([
    import("@breezystack/lamejs"),
    recording.arrayBuffer().then((data) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(data)),
  ]);
  const channels = Array.from({ length: sound.numberOfChannels }, (_, index) => sound.getChannelData(index));
  const encoder = new Mp3Encoder(1, RATE, KBPS);
  const parts: BlobPart[] = [];
  const step = 1152 * 100;
  for (let start = 0; start < sound.length; start += step) {
    const samples = new Int16Array(Math.min(step, sound.length - start));
    for (let i = 0; i < samples.length; i++) {
      const level = channels.reduce((total, channel) => total + channel[start + i]!, 0) / channels.length;
      samples[i] = Math.max(-1, Math.min(1, level)) * 32_767;
    }
    parts.push(new Uint8Array(encoder.encodeBuffer(samples)));
    await new Promise((resolve) => setTimeout(resolve)); // Lets the page keep up on a slow phone.
  }
  parts.push(new Uint8Array(encoder.flush()));
  return { file: new Blob(parts, { type: "audio/mpeg" }), durationMs: Math.round(sound.duration * 1000) };
}

const refused = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return say`The microphone is blocked. Allow it for this site in your browser's settings, then try again.`;
  if (name === "NotFoundError") return say`No microphone was found on this device.`;
  return say`The microphone couldn't start. Close other apps that use it, then try again.`;
};

type Step = "idle" | "starting" | "recording" | "preparing" | "ready" | "sending";

export interface Take { file: Blob; durationMs: number }

/** Record, listen back, delete or record again, then use it. Nothing leaves this component until they press the last button. */
export function Recorder({ heading, hint, useLabel, busyLabel, onUse, canUse = true }: { heading: string; hint: string; useLabel: string; busyLabel: string; onUse: (take: Take) => Promise<unknown>; canUse?: boolean }) {
  const [step, setStep] = useState<Step>("idle");
  const [seconds, setSeconds] = useState(0);
  const [take, setTake] = useState<(Take & { url: string }) | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const awake = useRef<WakeLockSentinel | null>(null);
  const gone = useRef(false);

  const release = () => {
    recorder.current?.stream.getTracks().forEach((track) => track.stop());
    recorder.current = null;
    void awake.current?.release();
    awake.current = null;
  };
  useEffect(() => () => { gone.current = true; release(); }, []);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);
  useEffect(() => {
    if (step !== "recording") return;
    const began = Date.now();
    const timer = setInterval(() => {
      const passed = (Date.now() - began) / 1000;
      setSeconds(Math.min(passed, LONGEST_SECONDS));
      if (passed >= LONGEST_SECONDS && recorder.current?.state === "recording") recorder.current.stop();
    }, 200);
    return () => clearInterval(timer);
  }, [step]);

  const prepare = async (recording: Blob) => {
    release();
    if (gone.current) return;
    setStep("preparing");
    try {
      const { file, durationMs } = await toMp3(recording);
      if (gone.current) return;
      if (durationMs < SHORTEST_MS) throw new Error(say`That was too short. Hold on for at least a second.`);
      setTake({ file, durationMs, url: URL.createObjectURL(file) });
      setStep("ready");
    } catch (failure) {
      console.warn("Recording not used:", failure);
      setProblem(failure instanceof DOMException ? say`That recording couldn't be read. Please record it again.` : (failure as Error).message);
      setStep("idle");
    }
  };

  const record = async () => {
    setTake(null);
    setProblem(null);
    setSeconds(0);
    setStep("starting");
    pause();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      recorder.current = new MediaRecorder(stream);
      if (gone.current) return release();
      const parts: Blob[] = [];
      recorder.current.ondataavailable = ({ data }) => { if (data.size) parts.push(data); };
      const { mimeType } = recorder.current;
      recorder.current.onstop = () => void prepare(new Blob(parts, { type: mimeType }));
      recorder.current.start();
      setStep("recording");
      // Some phones stop the microphone when the screen goes off.
      awake.current = await navigator.wakeLock?.request("screen").catch(() => null) ?? null;
    } catch (failure) {
      release();
      setProblem(refused(failure));
      setStep("idle");
    }
  };

  const discard = () => { setTake(null); setSeconds(0); setStep("idle"); };
  const use = async () => {
    setStep("sending");
    setProblem(null);
    try {
      await onUse({ file: take!.file, durationMs: Math.min(take!.durationMs, LONGEST_SECONDS * 1000) });
      if (!gone.current) discard();
    } catch (failure) {
      setProblem((failure as Error).message);
      setStep("ready");
    }
  };

  const recording = step === "recording";
  return (
    <section class="recorder">
      {take ? (
        <>
          <p><strong>{heading}</strong></p>
          <audio controls src={take.url} aria-label={say`Your recording`} onPlay={pause} />
          <div class="actions">
            <button type="button" class="primary" disabled={step === "sending" || !canUse} onClick={use}>{step === "sending" ? busyLabel : useLabel}</button>
            <button type="button" class="quiet" disabled={step === "sending"} onClick={record}>{say`Record again`}</button>
            <button type="button" class="quiet danger" disabled={step === "sending"} onClick={discard}>{say`Delete`}</button>
          </div>
        </>
      ) : (
        <>
          <button type="button" class="record" aria-pressed={recording} aria-label={recording ? say`Stop recording` : say`Start recording`} disabled={step === "starting" || step === "preparing"} onClick={() => (recording ? recorder.current?.stop() : record())}><span /></button>
          <p class="time" role="timer">{clock(seconds)}</p>
          <p class="meta" role="status">{recording ? say`Recording. Tap to stop.` : step === "preparing" ? say`Getting it ready to play` : step === "starting" ? say`Allow the microphone if you're asked` : hint}</p>
        </>
      )}
      {problem && <Problem message={problem} />}
    </section>
  );
}
