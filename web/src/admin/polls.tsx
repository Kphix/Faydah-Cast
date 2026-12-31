import { useState } from "preact/hooks";
import type { AdminPoll, Named, Segment, Tag } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { Results } from "../Results";
import { go, Link } from "../router";
import { Store, useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";

interface Draft { from: string; question: string; choices: string[] }
const EMPTY: Draft = { from: "", question: "", choices: ["", ""] };
/** Words to begin with, carried over from a search. */
const beginning = new Store<Draft>(EMPTY);
export function startQuestion(draft: Draft = EMPTY) {
  beginning.set(draft);
  go("/admin/polls/new");
}

const AUDIENCES = { everyone: "Everyone", members: "Members", group: "A group" } as const;
type Audience = keyof typeof AUDIENCES;

function Choices<T extends string | number>({ name, options, value, onChange }: { name: string; options: [T, string][]; value: T; onChange: (value: T) => void }) {
  return <div class="chips" role="group" aria-label={name}>{options.map(([id, label]) => <button key={id} type="button" class="chip" aria-pressed={value === id} onClick={() => onChange(id)}>{label}</button>)}</div>;
}

export function AskPage() {
  useTitle("Ask people");
  const [draft, setDraft] = useState(beginning.get());
  const [audience, setAudience] = useState<Audience>("everyone");
  const [group, setGroup] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tags = useApi<Tag[]>("/admin/tags").data ?? [];
  const segments = useApi<Segment[]>("/admin/segments").data ?? [];
  const groups = [...tags.map((one: Named) => ["tag", one] as const), ...segments.map((one: Named) => ["segment", one] as const)];
  const chosen = groups.find(([kind, { id }]) => `${kind}:${id}` === group) ?? groups[0];
  const change = (i: number, words: string) => setDraft({ ...draft, choices: draft.choices.map((one, at) => (at === i ? words : one)) });
  const send = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/admin/polls", { method: "POST", body: { question: draft.question, choices: draft.choices, days, audience: audience === "group" ? chosen?.[0] : audience, targetId: audience === "group" ? chosen?.[1].id : null } });
      beginning.set(EMPTY);
      go("/admin/polls", { replace: true });
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };
  return (
    <form class="narrow" onSubmit={send}>
      <h1>Ask people</h1>
      {draft.from && <p class="meta">{draft.from}</p>}
      <label>Your question<textarea rows={2} required maxLength={200} dir="auto" value={draft.question} onInput={(event) => setDraft({ ...draft, question: event.currentTarget.value })} /></label>
      {draft.choices.map((words, i) => <label key={i}>Choice {i + 1}<input required={i < 2} maxLength={80} dir="auto" value={words} onInput={(event) => change(i, event.currentTarget.value)} /></label>)}
      {draft.choices.length < 4 && <button type="button" class="fold" onClick={() => setDraft({ ...draft, choices: [...draft.choices, ""] })}>Add a choice</button>}
      <h2>Who sees it</h2>
      <Choices name="Who sees it" options={(Object.entries(AUDIENCES) as [Audience, string][]).filter(([id]) => id !== "group" || groups.length > 0)} value={audience} onChange={setAudience} />
      {audience === "group" && <label>Which one?<select value={group} onChange={(event) => setGroup(event.currentTarget.value)}>{groups.map(([kind, { id, name }]) => <option key={id} value={`${kind}:${id}`}>{name}</option>)}</select></label>}
      <h2>For how long</h2>
      <Choices name="For how long" options={[[7, "7 days"], [14, "14 days"]]} value={days} onChange={setDays} />
      <p class="meta">It goes ahead of the other weekly messages, but nobody gets more than one a week. With 14 days, everyone who opens the app has a turn to see it. It is shown as you write it, in one language.</p>
      <div class="actions"><button class="primary" disabled={busy}>Put it on Home</button></div>
      {error && <Problem message={error} />}
    </form>
  );
}

function Poll({ poll, onChange }: { poll: AdminPoll; onChange: () => void }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isOpen = poll.endsAt > Date.now();
  const run = (work: () => Promise<unknown>) => work().catch((problem: Error) => setError(problem.message));
  const audience = { everyone: "Everyone", members: "Members", tag: poll.target ?? "A group that has been deleted", segment: poll.target ?? "A group that has been deleted" }[poll.audience];
  return (
    <li class="offer">
      <h2 dir="auto">{poll.question}</h2>
      <p class="meta">{audience} · {isOpen ? "Open until" : "Closed"} {date(poll.endsAt)} · {poll.answers === 1 ? "1 answer" : `${poll.answers.toLocaleString()} answers`}</p>
      {poll.results ? <Results choices={poll.results} /> : <p>What people chose shows once 3 have answered, so nobody's answer can be guessed.</p>}
      <div class="actions">
        {poll.postId ? <Link to={`/admin/post/${poll.postId}`} class="quiet">Open "You said, we did"</Link>
          : poll.results && <button class="primary" onClick={() => run(async () => go(`/admin/post/${(await api<{ id: string }>(`/admin/polls/${poll.id}/news`, { method: "POST", body: {} })).id}`))}>Tell people what you did</button>}
        {isOpen && <button class="quiet" onClick={() => run(() => api(`/admin/polls/${poll.id}/end`, { method: "POST", body: {} }).then(onChange))}>Close it now</button>}
        {deleting ? <><button class="quiet danger" onClick={() => run(() => api(`/admin/polls/${poll.id}`, { method: "DELETE" }).then(onChange))}>Delete for good</button><button class="quiet" onClick={() => setDeleting(false)}>Keep it</button></> : <button class="quiet" onClick={() => setDeleting(true)}>Delete</button>}
      </div>
      {error && <Problem message={error} />}
    </li>
  );
}

export function PollsPage() {
  useTitle("Questions");
  const { data, error, reload } = useApi<AdminPoll[]>("/admin/polls");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <h1>Questions</h1>
      <p>Ask people before you move or rename something, then tell them what you did.</p>
      <button class="primary" onClick={() => startQuestion()}>Ask people</button>
      {data.length === 0 ? <Empty title="Nothing asked yet">Questions and what people chose will appear here.</Empty> : <ul>{data.map((poll) => <Poll key={poll.id} poll={poll} onChange={reload} />)}</ul>}
    </>
  );
}
