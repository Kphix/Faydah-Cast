import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Conversation, ConversationSummary, OwnerNews } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { Recorder } from "./recorder";
import { Thread } from "../pages/messages";
import { go, Link } from "../router";
import { me, refreshMe, useApi } from "../state";
import { NewItem } from "./admin";
import { Empty, Loading, Problem, useTitle } from "../ui";

export function AdminMessagesPage() {
  useTitle("Messages");
  const { data, error, reload } = useApi<ConversationSummary[]>("/admin/messages");
  const waiting = me.use()?.waiting;
  useEffect(reload, [waiting]);
  return (
    <>
      <h1>Messages</h1>
      <p>Questions from listeners. Only you and the person who wrote can read them.</p>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.length === 0 ? <Empty title="No messages yet">Questions from listeners will appear here.</Empty> : (
        <ul class="episodes">
          {data.map((item) => (
            <li class="episode" key={item.userId}>
              <div class="about"><Link to={`/admin/messages/${item.userId}`} class="name">{item.name ?? item.email}</Link><p class="meta one-line">{item.latest || "Voice message"}</p><p class="meta">{date(item.updatedAt)}</p></div>
              {item.blocked ? <span class="meta">Blocked</span> : item.waiting && <strong class="count">Needs a reply</strong>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function AdminConversationPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<Conversation>(`/admin/messages/${id}`);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = data ? data.name ?? data.email : "";
  useTitle(name || "Messages");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      reload();
      await refreshMe();
    } catch (failure) {
      setProblem((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const send = (event: Event) => {
    event.preventDefault();
    void run(async () => { await api(`/admin/messages/${id}`, { method: "POST", body: { message: reply } }); setReply(""); });
  };
  const answer = data.messages.findLast((item) => item.fromOwner && item.message)?.message ?? "";
  const mayShare = data.messages.some((item) => item.mayShare);
  return (
    <div class="narrow">
      <p><Link to="/admin/messages">All messages</Link></p>
      <h1>{name}</h1>
      {data.name && <p class="meta">{data.email}</p>}
      <Thread messages={data.messages} mine="owner" them={name} />
      <form onSubmit={send}>
        <label>Your reply<textarea rows={4} required maxLength={1000} value={reply} onInput={(event) => setReply(event.currentTarget.value)} /></label>
        <div class="chips" role="group" aria-label="Quick replies">{brand.quickReplies.map((words) => <button type="button" key={words} class="chip" onClick={() => setReply(words)}>{words}</button>)}</div>
        <div class="actions">
          <button class="primary" disabled={busy}>Send reply</button>
          {data.waiting && <button type="button" class="quiet" disabled={busy} onClick={() => run(async () => { await api(`/admin/messages/${id}/done`, { method: "POST", body: {} }); go("/admin/messages"); })}>No reply needed</button>}
          {data.updatedAt > 0 && <button type="button" class="quiet danger" disabled={busy} onClick={() => run(() => api(`/admin/messages/${id}/block`, { method: "PUT", body: { blocked: !data.blocked } }))}>{data.blocked ? "Unblock" : "Block"}</button>}
        </div>
      </form>
      <details class="reply-voice"><summary>Reply with your voice</summary><Recorder sendLabel="Send" onSend={async (voiceId) => { await api(`/admin/messages/${id}`, { method: "POST", body: { message: "", voiceId } }); reload(); await refreshMe(); }} /></details>
      {mayShare && (
        <details>
          <summary>Answer it for everyone</summary>
          <p>They agreed to this, without their name. Write the question again in your own words. You can change your answer before anyone sees it, and it keeps no link to who asked.</p>
          <NewItem label="The question, in your own words" button="Next" create={async (title) => {
            const { id: post } = await api<{ id: string }>("/admin/posts", { method: "POST", body: { kind: "answer", title, body: answer } });
            go(`/admin/post/${post}`);
          }} />
        </details>
      )}
      <p class="meta">{data.blocked ? "They're blocked, so they can't send you messages. They can still listen." : "They'll be told when you reply. Blocking stops their messages, but they can still listen."}</p>
      {problem && <Problem message={problem} />}
    </div>
  );
}

/** The top of the dashboard: who joined, what needs a reply, and which of these also reach the owner's phone. */
export function NewForYou() {
  const waiting = me.use()?.waiting;
  const { data, error, reload } = useApi<OwnerNews>("/admin/news");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(reload, [waiting]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return null;
  const run = (work: Promise<unknown>) => work.then(async () => { setProblem(null); reload(); await refreshMe(); }).catch((failure: Error) => setProblem(failure.message));
  const { joined, joinedCount, questions, alerts } = data;
  const alert = (kind: keyof typeof alerts, label: string) => (
    <label class="check"><input type="checkbox" checked={alerts[kind]} onChange={(event) => run(api("/admin/alerts", { method: "PUT", body: { ...alerts, [kind]: event.currentTarget.checked } }))} />{label}</label>
  );
  return (
    <section class="offer">
      <h2>New for you</h2>
      {questions > 0 && <p><Link to="/admin/messages">{questions === 1 ? "1 question needs a reply" : `${questions.toLocaleString()} questions need a reply`}</Link></p>}
      {joinedCount > 0 && (
        <>
          <p><strong>{joinedCount === 1 ? "1 person joined" : `${joinedCount.toLocaleString()} people joined`}</strong></p>
          <ul>{joined.map((person) => <li key={person.email} class="meta">{person.name ? `${person.name}, ${person.email}` : person.email}</li>)}{joinedCount > joined.length && <li class="meta">and {(joinedCount - joined.length).toLocaleString()} more</li>}</ul>
          <div class="actions"><Link to="/admin/members" class="quiet">See members</Link><button class="quiet" onClick={() => run(api("/admin/news/seen", { method: "POST", body: {} }))}>Mark as seen</button></div>
        </>
      )}
      {questions === 0 && joinedCount === 0 && <p class="meta">You're up to date.</p>}
      <details>
        <summary>Choose your phone alerts</summary>
        {alert("signups", "Someone joins")}
        {alert("questions", "Someone asks a question")}
        <p class="meta">They come to devices where you've <Link to="/notifications">turned on notifications</Link>. At night they wait until morning. An alert for paying members comes with payments.</p>
      </details>
      {problem && <Problem message={problem} />}
    </section>
  );
}
