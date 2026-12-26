import { useEffect, useState } from "preact/hooks";
import type { Message, MyMessages } from "../../../shared/types";
import { api } from "../api";
import { dayAndTime } from "../format";
import { Link } from "../router";
import { me, refreshMe, useApi } from "../state";
import { VoicePlayer } from "../voice";
import { Loading, Problem, useTitle } from "../ui";
import { say } from "../say";

/** Both sides of a conversation, oldest first. `mine` says which side the reader is on. */
export function Thread({ messages, mine, them }: { messages: Message[]; mine: "owner" | "listener"; them: string }) {
  return (
    <ol class="thread">
      {messages.map((item) => {
        const own = item.fromOwner === (mine === "owner");
        return <li key={item.id} class={own ? "own-message" : undefined}>{item.voice && <VoicePlayer voice={item.voice} label={say`Voice message, ${dayAndTime(item.createdAt)}`} />}{item.message && <p class="prose">{item.message}</p>}<p class="meta">{own ? say`From you` : them} · {dayAndTime(item.createdAt)}{item.mayShare && say` · May be answered for everyone, without the name`}</p></li>;
      })}
    </ol>
  );
}

export function MessagesPage() {
  const { data, error, reload } = useApi<MyMessages>("/messages");
  const [message, setMessage] = useState("");
  const [mayShare, setMayShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const begun = (data?.messages.length ?? 0) > 0;
  useTitle(begun ? say`Your messages` : say`Ask a question`);
  const unread = me.use()?.hasReply;
  useEffect(() => {
    if (!data || !unread) return;
    api("/messages/read", { method: "POST", body: {} }).then(refreshMe).catch((failure) => console.warn("Not marked as read:", failure));
  }, [data, unread]);
  // A reply that arrives while this page is open.
  useEffect(() => { if (unread) reload(); }, [unread]);

  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const send = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await api("/messages", { method: "POST", body: { message, mayShare } });
      setMessage("");
      setMayShare(false);
      reload();
    } catch (failure) {
      setProblem((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="narrow">
      <h1>{begun ? say`Your messages` : say`Ask a question`}</h1>
      <p>{say`Only the publisher can read it, with your name and email. We'll tell you when it comes, and it stays here.`}</p>
      {data.voices.length > 0 && (
        <section class="offer">
          <h2>{say`For you`}</h2>
          {data.voices.map((voice) => <div key={voice.id}><VoicePlayer voice={voice} onHeard label={say`Voice message, ${dayAndTime(voice.sentAt)}`} /><p class="meta">{dayAndTime(voice.sentAt)}</p></div>)}
        </section>
      )}
      <Thread messages={data.messages} mine="listener" them={say`Reply`} />
      {data.blocked ? <p>{say`You can't send messages here any more.`}</p> : (
        <form onSubmit={send}>
          <label>{begun ? say`Write another message` : say`Your question`}<textarea rows={4} required maxLength={1000} value={message} onInput={(event) => setMessage(event.currentTarget.value)} /></label>
          <label class="check"><input type="checkbox" checked={mayShare} onChange={(event) => setMayShare(event.currentTarget.checked)} />{say`My question can help others. The publisher may answer it for everyone, without my name.`}</label>
          <button class="primary" disabled={busy}>{busy ? say`Sending` : say`Send`}</button>
        </form>
      )}
      {problem && <Problem message={problem} />}
    </div>
  );
}

/** On the home page while something is waiting for them. */
export function MessageCard() {
  if (!me.use()?.hasReply) return null;
  return <section class="offer"><h2>{say`You have a message`}</h2><p>{say`The publisher sent you something.`}</p><div class="actions"><Link to="/messages" class="primary">{say`Open it`}</Link></div></section>;
}

export function AskLink() {
  const hasReply = me.use()?.hasReply;
  return <Link to="/messages" class={hasReply ? "primary" : "quiet"}>{hasReply ? say`Open your message` : say`Ask a question`}</Link>;
}
