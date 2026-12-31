import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Announcement, AnnouncementDraft, AnnouncementPage, Named, Reach, Segment, Tag, Topic } from "../../../shared/types";
import { api } from "../api";
import { dayAndTime, fieldTime, hour } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";

const KINDS: Record<AnnouncementDraft["kind"], string> = { episodes: "New episode", news: "News", offers: "Offer" };
const AUDIENCES: Record<AnnouncementDraft["audience"], string> = { everyone: "Everyone", free: "Free listeners", members: "Members", topic: "People who like a topic", tag: "People with a tag", segment: "A segment" };
const EMPTY: AnnouncementDraft = { kind: "episodes", audience: "everyone", targetId: null, episodeId: null, title: "", message: "" };
const people = (count: number) => (count === 1 ? "1 person" : `${count.toLocaleString()} people`);

function progress({ status, sendAt, people: sent, opened, waiting }: Announcement): string {
  if (status === "scheduled") return `Goes out ${dayAndTime(sendAt)}`;
  const counts = `Sent to ${people(sent)}, opened by ${opened.toLocaleString()}`;
  if (status === "cancelled") return sent === 0 ? "Stopped before it was sent" : `Stopped. ${counts}`;
  return `${dayAndTime(sendAt)}. ${counts}${waiting > 0 ? `, waiting for ${waiting.toLocaleString()}` : ""}`;
}

/** Chrome on Android judges the words themselves. Nobody outside Google knows its rules, so this only catches the wording most often blamed. */
const soundsLikeSpam = ({ title, message }: AnnouncementDraft) =>
  /\b(free|urgent|act now|hurry|winner|prize|click here|limited time|guaranteed)\b/i.test(`${title} ${message}`) || /!!|[A-Z]{4,}[^a-z]*[A-Z]{4,}/.test(`${title} ${message}`);

type Targets = Partial<Record<AnnouncementDraft["audience"], Named[]>>;

function Compose({ page, targets, onSent }: { page: AnnouncementPage; targets: Targets; onSent: () => void }) {
  const [draft, setDraft] = useState(EMPTY);
  const [later, setLater] = useState("");
  const [timing, setTiming] = useState<"now" | "later" | "good">("now");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reach, setReach] = useState<number | null>(null);
  const change = (part: Partial<AnnouncementDraft>) => { setDraft((current) => ({ ...current, ...part })); setChecking(false); setDone(null); };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await work();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const sendAt = timing !== "later" ? null : new Date(later).getTime();
  const check = (event: Event) => {
    event.preventDefault();
    void run(async () => {
      setReach((await api<Reach>("/admin/announcements/reach", { method: "POST", body: draft })).people);
      setChecking(true);
    });
  };
  const test = () => run(async () => {
    await api("/admin/announcements/test", { method: "POST", body: draft });
    setDone("Test sent. It should appear on your device in a moment.");
  });
  const send = () => run(async () => {
    await api("/admin/announcements", { method: "POST", body: { ...draft, sendAt, atGoodTime: timing === "good" } });
    setDraft(EMPTY);
    setChecking(false);
    setTiming("now");
    setLater("");
    setDone(timing === "good" ? "Each person gets it at their good time, within a day." : sendAt === null ? "It's on its way." : `It will go out ${dayAndTime(sendAt)}.`);
    onSent();
  });
  const { from, until } = brand.quietHours;

  return (
    <form class="narrow" onSubmit={check}>
      <label>What is it about?<select value={draft.kind} onChange={(event) => change({ kind: event.currentTarget.value as AnnouncementDraft["kind"] })}>{Object.entries(KINDS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><span class="meta">Only people who agreed to this kind will get it.</span></label>
      <label>Who gets it?<select value={draft.audience} onChange={(event) => { const audience = event.currentTarget.value as AnnouncementDraft["audience"]; change({ audience, targetId: targets[audience]?.[0]?.id ?? null }); }}>{Object.entries(AUDIENCES).filter(([id]) => targets[id as AnnouncementDraft["audience"]]?.length !== 0).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      {targets[draft.audience] && <label>Which one?<select value={draft.targetId!} onChange={(event) => change({ targetId: event.currentTarget.value })}>{targets[draft.audience]!.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>}
      <label>Title<input required maxLength={45} value={draft.title} onInput={(event) => change({ title: event.currentTarget.value })} /></label>
      <label>Message<textarea required rows={3} maxLength={140} value={draft.message} onInput={(event) => change({ message: event.currentTarget.value })} /></label>
      <label>A tap opens<select value={draft.episodeId ?? ""} onChange={(event) => change({ episodeId: event.currentTarget.value || null })}><option value="">The home page</option>{page.episodes.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}</select></label>
      <label>When<select value={timing} onChange={(event) => { setTiming(event.currentTarget.value as "now" | "later" | "good"); setChecking(false); }}><option value="now">Now</option><option value="good">At each person's good time, within a day</option><option value="later">At a time I choose</option></select></label>
      {timing === "later" && <label>Date and time<input type="datetime-local" required min={fieldTime(new Date())} value={later} onInput={(event) => { setLater(event.currentTarget.value); setChecking(false); }} /></label>}
      <p class="meta">Anyone for whom it is between {hour(from)} and {hour(until)} gets it when the night is over.</p>

      {soundsLikeSpam(draft) && <p class="problem calm" role="status">Chrome may hide this behind a "possible spam" warning. Words like "free", "urgent" or "act now", capital letters and lots of exclamation marks make that more likely.</p>}
      <div class="notice" aria-label="How it will look"><strong>{draft.title || "Title"}</strong><span>{draft.message || "Your message"}</span><small>{brand.name}</small></div>
      <div class="actions">
        <button type="button" class="quiet" disabled={busy || !page.ready || !draft.title || !draft.message} onClick={test}>Send me a test</button>
        {!checking && <button class="primary" disabled={busy || !page.ready}>Continue</button>}
      </div>
      <p class="meta">To get the test, first <Link to="/notifications">turn on notifications</Link> on your own device.</p>
      {checking && (
        <div class="problem calm">
          {reach === 0 && sendAt === null
            ? <p>Nobody would get this yet. People need to turn on notifications and agree to this kind.</p>
            : <p>{sendAt === null ? `Send this to ${people(reach!)}${timing === "good" ? ", each at their good time" : " now"}?` : `Send this ${dayAndTime(sendAt)}? It would reach ${people(reach!)} today.`} Once it's on someone's phone, it can't be taken back.</p>}
          <div class="actions">
            {(reach! > 0 || sendAt !== null) && <button type="button" class="primary" disabled={busy} onClick={send}>{sendAt === null ? timing === "good" ? "Send it" : "Send now" : "Schedule it"}</button>}
            <button type="button" class="quiet" onClick={() => setChecking(false)}>Go back</button>
          </div>
        </div>
      )}
      {done && <p role="status">{done}</p>}
      {error && <Problem message={error} />}
    </form>
  );
}

export function AdminNotificationsPage() {
  useTitle("Send a notification");
  const { data, error, reload } = useApi<AnnouncementPage>("/admin/announcements");
  const topics = useApi<Topic[]>("/topics");
  const tags = useApi<Tag[]>("/admin/tags");
  const segments = useApi<Segment[]>("/admin/segments");
  const [problem, setProblem] = useState<string | null>(null);
  const failed = error ?? topics.error ?? tags.error ?? segments.error;
  if (failed) return <Problem message={failed} retry={() => { reload(); topics.reload(); tags.reload(); segments.reload(); }} />;
  if (!data || !topics.data || !tags.data || !segments.data) return <Loading />;
  const stop = (id: string) => api(`/admin/announcements/${id}/stop`, { method: "POST", body: {} }).then(() => { setProblem(null); reload(); }, (failure: Error) => setProblem(failure.message));
  return (
    <>
      <h1>Notifications</h1>
      <p>They appear on people's phones even when the app is closed.</p>
      {!data.ready && <Problem message="Notifications aren't set up yet. The app needs its notification key before anything can be sent." />}
      <Compose page={data} targets={{ topic: topics.data, tag: tags.data, segment: segments.data }} onSent={reload} />
      <header class="split"><h2>Sent and scheduled</h2><button class="quiet" onClick={reload}>Refresh</button></header>
      {problem && <Problem message={problem} />}
      {data.sent.length === 0 ? <Empty title="Nothing yet">Notifications you send will appear here.</Empty> : (
        <ul class="episodes">
          {data.sent.map((item) => (
            <li class="episode" key={item.id}>
              <div class="about"><span class="name">{item.title}</span><p class="meta">{item.message}</p><p class="meta">{KINDS[item.kind]} · {["topic", "tag", "segment"].includes(item.audience) ? `${AUDIENCES[item.audience]}: ${item.target ?? "deleted"}` : AUDIENCES[item.audience]}</p><p class="meta">{progress(item)}</p></div>
              {(item.status === "scheduled" || (item.status === "sending" && item.waiting > 0)) && <button class="quiet" aria-label={`Stop ${item.title}`} onClick={() => stop(item.id)}>Stop</button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
