import { useState } from "preact/hooks";
import type { Person, VoicePage } from "../../../shared/types";
import { api } from "../api";
import { dayAndTime } from "../format";
import { useApi } from "../state";
import { Loading, Problem, useTitle } from "../ui";
import { VoicePlayer } from "../voice";
import { peopleCount, PeoplePicker } from "./pick";
import { Recorder } from "./recorder";

export function AdminVoicePage() {
  useTitle("Voice messages");
  const { data, error, reload } = useApi<VoicePage>("/admin/voice");
  const [people, setPeople] = useState<Person[]>([]);
  const [changing, setChanging] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const { welcome, sent } = data;
  const setWelcome = (voiceId: string, on: boolean) => api("/admin/voice/welcome", { method: "PUT", body: { voiceId, on } }).then(() => { setProblem(null); setChanging(false); reload(); });
  return (
    <div class="narrow">
      <h1>Voice messages</h1>
      {problem && <Problem message={problem} />}
      <h2>Welcome message</h2>
      <p>Everyone who joins from now on gets this one automatically.</p>
      {welcome && (
        <>
          <VoicePlayer voice={welcome.voice} label="Your welcome message" />
          <label class="check"><input type="checkbox" checked={welcome.on} onChange={(event) => setWelcome(welcome.voice.id, event.currentTarget.checked).catch((failure: Error) => { setProblem(failure.message); reload(); })} />Send it to new listeners</label>
          {!changing && <button class="quiet" onClick={() => setChanging(true)}>Record a new one</button>}
        </>
      )}
      {(!welcome || changing) && <Recorder sendLabel="Use as welcome" onSend={(id) => setWelcome(id, true)} />}

      <h2>Send to people</h2>
      <p>Everyone you choose gets the same recording. To answer one person, open them under Members.</p>
      <PeoplePicker chosen={people} onChange={setPeople} />
      <Recorder sendLabel={`Send to ${peopleCount(people.length)}`} canSend={people.length > 0} onSend={async (id) => {
        const { people: count } = await api<{ people: number }>(`/admin/voice/${id}/send`, { method: "POST", body: { userIds: people.map((one) => one.id) } });
        setDone(`Sent to ${peopleCount(count)}.`);
        setPeople([]);
        reload();
      }} />
      <p class="meta">They'll find it under their messages. Phones that take news notifications are told too, but not at night.</p>
      {done && <p role="status">{done}</p>}

      {sent.length > 0 && (
        <>
          <h2>Sent</h2>
          <ul class="feedback-list">
            {sent.map((item) => (
              <li key={item.id}>
                <VoicePlayer voice={item} label={`Sent ${dayAndTime(item.sentAt)}`} />
                <p class="meta">{dayAndTime(item.sentAt)} · {peopleCount(item.people)} · {item.heard.toLocaleString()} played it</p>
                {deleting === item.id
                  ? <div class="actions"><button class="quiet danger" onClick={() => api(`/admin/voice/${item.id}`, { method: "DELETE" }).then(() => { setProblem(null); setDeleting(null); reload(); }, (failure: Error) => setProblem(failure.message))}>Delete for everyone</button><button class="quiet" onClick={() => setDeleting(null)}>Keep it</button></div>
                  : <button class="quiet" onClick={() => setDeleting(item.id)}>Delete</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
