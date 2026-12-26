import { useState } from "preact/hooks";
import type { Voice } from "../../shared/types";
import { api } from "./api";
import { length } from "./format";
import { pause } from "./player";
import { say } from "./say";

/** Plays a voice message from the publisher. An episode that is playing pauses first. */
export function VoicePlayer({ voice, label, onHeard }: { voice: Voice; label: string; onHeard?: boolean }) {
  const [failed, setFailed] = useState(false);
  const heard = () => {
    pause();
    setFailed(false);
    if (onHeard) api(`/voice/${voice.id}/heard`, { method: "POST", body: {} }).catch((failure) => console.warn("Not counted as played:", failure));
  };
  return (
    <div class="voice">
      <audio controls preload="none" src={`/api/voice/${voice.id}`} aria-label={label} onPlay={heard} onError={() => setFailed(true)} />
      <p class="meta">{failed ? say`This didn't play. Check your connection and try again.` : say`Voice message, ${length(voice.durationMs)}`}</p>
    </div>
  );
}
