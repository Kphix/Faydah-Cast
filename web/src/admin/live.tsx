import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { LiveClass, LiveGroup, LiveHome, LiveKind, LiveMessage } from "../../../shared/types";
import { api } from "../api";
import { broadcast, closeMic, endClass, goOnAir, isOnAir, mic, micBack, mute, openMic } from "../broadcast";
import { dayAndTime, length } from "../format";
import { LiveBadge, Running } from "../pages/live";
import { go, Link } from "../router";
import { refreshMe, useApi } from "../state";
import { Drawer, Icon, Loading, Problem, useTitle } from "../ui";

const levelName = brand.tiers.find(({ id }) => id === brand.live.tier)?.name ?? "Premium";
const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;
const messages = (n: number) => `${n.toLocaleString()} ${n === 1 ? "message" : "messages"}`;

const Level = ({ value }: { value: number }) => <div class="mic-level" role="img" aria-label="How loud you are"><span style={{ width: `${Math.min(1, value * 1.6) * 100}%` }} /></div>;

/** One piece of work at a time, with what went wrong. */
function useWork() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (failure) {
      setProblem((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, run };
}

export function AdminLivePage() {
  useTitle("Live classes");
  const { data, error, reload } = useApi<LiveHome>("/admin/live");
  const [title, setTitle] = useState("");
  const [notify, setNotify] = useState(true);
  const [ready, setReady] = useState(false);
  const level = mic.use();
  const { busy, problem, run } = useWork();
  // Leaving without starting turns the microphone off again.
  useEffect(() => () => { if (!isOnAir()) closeMic(); }, []);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const on = data.classes.find(({ endedAt }) => endedAt === null);
  const start = (event: Event) => {
    event.preventDefault();
    void run(async () => {
      await openMic();
      const { id } = await api<{ id: string }>("/admin/live", { method: "POST", body: { title, notify: notify && data.canNotify } });
      goOnAir(id);
      refreshMe().catch((failure) => console.warn("Not refreshed:", failure));
      go(`/admin/live/${id}`);
    });
  };
  const past = data.classes.filter((one) => one !== on);
  return (
    <>
      <h1>Live classes</h1>
      <p>Only your voice is sent. {levelName} members listen, and type to you.</p>
      {!brand.features.liveClasses && <p class="notice">Only you can see live classes until they are switched on. To try one, start it here and join from a second phone or computer signed in with your own email.</p>}
      {on ? (
        <section class="offer"><p><LiveBadge /> <strong dir="auto">{on.title}</strong></p><div class="actions"><Link to={`/admin/live/${on.id}`} class="primary">Go to your class</Link></div></section>
      ) : (
        <form class="narrow" onSubmit={start}>
          <label>Class title<input required maxLength={80} dir="auto" value={title} onInput={(event) => setTitle(event.currentTarget.value)} /></label>
          {data.canNotify && <label class="check"><input type="checkbox" checked={notify} onChange={(event) => setNotify(event.currentTarget.checked)} /><span>Notify them when I start<span class="meta">{data.reachable === 0 ? "Nobody who can join has notifications on yet." : `${people(data.reachable)} can be told. Anyone it's night for isn't disturbed.`}</span></span></label>}
          {ready ? <><p class="meta">Say something. The bar should move.</p><Level value={level} /></> : <button type="button" class="quiet" disabled={busy} onClick={() => run(async () => { await openMic(); setReady(true); })}><Icon name="mic" size={20} />Check my microphone</button>}
          <ul class="prose meta"><li>Keep this screen on and the app in front while you teach. If you also stream on TikTok, use another phone for it.</li><li>The sound isn't recorded.</li></ul>
          <button class="primary" disabled={busy || !title.trim()}>{busy ? "Starting" : "Go live"}</button>
        </form>
      )}
      {problem && <Problem message={problem} />}
      {past.length > 0 && <h2>Past classes</h2>}
      <ul class="episodes">{past.map((one) => (
        <li class="episode" key={one.id}><div class="about"><Link to={`/admin/live/${one.id}`} class="name">{one.title}</Link><p class="meta">{dayAndTime(one.startedAt)} · {length(one.endedAt! - one.startedAt)} · {messages(one.messages)}{one.mostListening > 0 && ` · up to ${one.mostListening} listening`}</p></div></li>
      ))}</ul>
    </>
  );
}

const SECTIONS: Record<LiveKind, [string, string]> = {
  question: ["Questions", "The most asked come first."],
  comment: ["Things to respond to", "Requests, worries and comments."],
  greeting: ["Greetings and du'as", "Nothing here needs an answer."],
};

type Mark = (ids: number[], as: "answered" | "hidden", on: boolean) => void;

const Said = ({ one }: { one: LiveMessage }) => <li><p dir="auto">{one.message}</p><p class="meta">{one.name ?? "A listener"}</p></li>;

function Card({ heading, list, mark }: { heading: string | null; list: LiveMessage[]; mark: Mark }) {
  const answered = list.every((one) => one.answered);
  const ids = list.map(({ id }) => id);
  return (
    <li class="live-message">
      {list.length === 1 ? <ul><Said one={list[0]!} /></ul> : (
        <details open={!heading}><summary><span><strong dir="auto">{heading ?? "Together"}</strong><span class="meta">{messages(list.length)}. Tap to read them.</span></span></summary><ul>{list.map((one) => <Said key={one.id} one={one} />)}</ul></details>
      )}
      <div class="actions">
        <button class="quiet" aria-pressed={answered} onClick={() => mark(ids, "answered", !answered)}><Icon name="check" size={18} />{answered ? "Answered" : "Mark as answered"}</button>
        {list.length === 1 && <button class="quiet" onClick={() => mark(ids, "hidden", true)}>Hide</button>}
      </div>
    </li>
  );
}

const isDone = (group: LiveGroup) => group.messages.every((one) => one.answered);

function Messages({ data, mark, sort, busy }: { data: LiveClass; mark: Mark; sort: () => void; busy: boolean }) {
  const { groups, unsorted, hidden, sorting, problem, endedAt } = data;
  const working = sorting === "working";
  const fresh = unsorted.filter((one) => !one.answered);
  const done = [...groups.filter((group) => group.kind !== "greeting" && isDone(group)), ...unsorted.filter((one) => one.answered).map((one) => ({ id: String(one.id), heading: null, messages: [one] }))];
  const any = groups.length + unsorted.length > 0;
  return (
    <>
      <div class="split">
        <h2>Comments and questions</h2>
        {any && <button class="quiet" disabled={busy || working || (unsorted.length === 0 && sorting === "done")} onClick={sort}>{working ? "Sorting" : sorting ? "Sort again" : "Sort them for me"}</button>}
      </div>
      <p class="meta" role="status">{working ? "The AI is grouping what people asked. This can take a minute." : groups.length > 0 ? "Grouped by AI, so check the messages under a heading if it looks wrong." : any ? "Only you can see these. Sort them when you're ready to answer." : endedAt === null ? "Only you will see what people type. It shows here as it arrives." : "Nobody typed anything."}</p>
      {problem && !working && <Problem message={problem} />}
      {fresh.length > 0 && <section>{groups.length > 0 && <h3>New since you sorted</h3>}<ul class="live-messages">{fresh.map((one) => <Card key={one.id} heading={null} list={[one]} mark={mark} />)}</ul></section>}
      {(["question", "comment"] as const).map((kind) => {
        const open = groups.filter((group) => group.kind === kind && !isDone(group));
        return open.length > 0 && <section key={kind}><h3>{SECTIONS[kind][0]} <span class="count">{open.length}</span></h3><p class="meta">{SECTIONS[kind][1]}</p><ul class="live-messages">{open.map((group) => <Card key={group.id} heading={group.heading} list={group.messages} mark={mark} />)}</ul></section>;
      })}
      {groups.some(({ kind }) => kind === "greeting") && <Drawer title={SECTIONS.greeting[0]} about={SECTIONS.greeting[1]}><ul class="live-messages">{groups.filter(({ kind }) => kind === "greeting").flatMap((group) => group.messages).map((one) => <li class="live-message" key={one.id}><ul><Said one={one} /></ul></li>)}</ul></Drawer>}
      {done.length > 0 && <Drawer title={`Answered (${done.length})`}><ul class="live-messages">{done.map((group) => <Card key={group.id} heading={group.heading} list={group.messages} mark={mark} />)}</ul></Drawer>}
      {hidden.length > 0 && <Drawer title={`Hidden (${hidden.length})`}><ul class="live-messages">{hidden.map((one) => <li class="live-message" key={one.id}><ul><Said one={one} /></ul><div class="actions"><button class="quiet" onClick={() => mark([one.id], "hidden", false)}>Show again</button></div></li>)}</ul></Drawer>}
    </>
  );
}

const WARNINGS = {
  connecting: "Connecting.",
  lost: "Your connection dropped. Keep this page open. It will carry on by itself, and your listeners can see that you're coming back.",
  micOff: "Your microphone stopped, maybe because of a call. Your listeners can't hear you.",
  elsewhere: "You opened this class on another device, so this one stopped sending your voice.",
};

export function AdminClassPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<LiveClass>(`/admin/live/${id}`);
  const [kept, setKept] = useState<LiveClass | null>(null);
  const [asking, setAsking] = useState(false);
  const { busy, problem, run } = useWork();
  const air = broadcast.use();
  const mine = air?.id === id ? air : null;
  useTitle(kept?.title ?? "Live class");
  useEffect(() => { if (data) setKept(data); }, [data]); // So the page doesn't blink each time it is loaded again.
  useEffect(reload, [mine?.changes, mine?.step === "ended"]);
  useEffect(() => {
    if (kept?.sorting !== "working") return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [kept?.sorting]);
  if (!kept) return error ? <Problem message={error} retry={reload} /> : <Loading />;
  const on = kept.endedAt === null;
  const mark: Mark = (ids, as, value) => void run(async () => { await api(`/admin/live/${id}/mark`, { method: "POST", body: { ids, as, on: value } }); reload(); });
  const step = mine?.step;
  const sending = step === "on" || step === "lost" || step === "connecting" || step === "micOff";
  return (
    <div class="class-page">
      <h1 dir="auto">{kept.title}</h1>
      {on ? (
        <section class="offer on-air">
          <p><LiveBadge /> <Running since={kept.startedAt} />{mine && sending && ` · ${people(mine.listening)} listening`}</p>
          {step && step !== "on" && step !== "ended" && <p role="alert"><strong>{WARNINGS[step]}</strong></p>}
          {!sending && !step && <p>This device isn't sending your voice.</p>}
          {step === "on" && <Level value={mine!.level} />}
          <div class="actions">
            {step === "micOff" && <button class="primary" disabled={busy} onClick={() => run(micBack)}><Icon name="mic" />Turn it back on</button>}
            {!sending && <button class="primary" disabled={busy} onClick={() => run(async () => { await openMic(); goOnAir(id); })}><Icon name="mic" />Speak from this device</button>}
            {(step === "on" || step === "lost") && <button class="primary" aria-pressed={mine!.muted} onClick={() => mute(!mine!.muted)}><Icon name="mic" />{mine!.muted ? "Unmute" : "Mute"}</button>}
            {asking
              ? <><button class="primary danger" disabled={busy} onClick={() => run(async () => { await endClass(id); setAsking(false); reload(); })}>Yes, end it</button><button class="quiet" onClick={() => setAsking(false)}>Keep going</button></>
              : <button class="quiet danger" onClick={() => setAsking(true)}>End the class</button>}
          </div>
          {mine?.muted && step === "on" && <p>You're muted. Nobody can hear you.</p>}
        </section>
      ) : <p class="meta">{dayAndTime(kept.startedAt)} · {length(kept.endedAt! - kept.startedAt)}{kept.mostListening > 0 && ` · up to ${kept.mostListening} listening`}</p>}
      {problem && <Problem message={problem} />}
      <Messages data={kept} mark={mark} busy={busy} sort={() => run(async () => { await api(`/admin/live/${id}/sort`, { method: "POST", body: {} }); reload(); })} />
      {!on && (
        <details class="foot"><summary>Delete this class</summary><p>Its messages go with it. They're deleted by themselves after 90 days.</p><button class="quiet danger" disabled={busy} onClick={() => run(async () => { await api(`/admin/live/${id}`, { method: "DELETE" }); go("/admin/live", { replace: true }); })}>Delete for good</button></details>
      )}
    </div>
  );
}
