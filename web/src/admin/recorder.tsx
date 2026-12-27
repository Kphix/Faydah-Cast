import { api } from "../api";
import { Recorder as AnyRecorder } from "../Recorder";

/** The owner's voice, sent to listeners. Nothing leaves this device until Send is pressed. */
export const Recorder = ({ sendLabel, onSend, canSend }: { sendLabel: string; onSend: (voiceId: string) => Promise<unknown>; canSend?: boolean }) => (
  <AnyRecorder
    heading="Listen before you send" hint="Tap to record, up to 5 minutes. Nothing is sent until you press Send."
    useLabel={sendLabel} busyLabel="Sending" canUse={canSend}
    onUse={async ({ file, durationMs }) => onSend((await api<{ id: string }>(`/admin/voice?ms=${durationMs}`, { method: "POST", raw: file })).id)}
  />
);
