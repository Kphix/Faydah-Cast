import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { weekly, type WeeklyKind } from "../../../brand/weekly";
import type { Touch, WeeklyCard, WeeklySettings } from "../../../shared/types";
import { api } from "../api";
import { hour } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Icon, Loading, Problem, useTitle } from "../ui";
import { VoicePlayer } from "../voice";
import { WeeklyView } from "../Weekly";
import { Recorder } from "./recorder";

const NAMES: Record<WeeklyKind, string> = { rating: "How are we doing?", question: "A question", thanks: "We're grateful for you", news: "You said, we did" };

export function TouchPage() {
  useTitle("Staying in touch");
  const { data, error, reload } = useApi<Touch>("/admin/touch");
  const [mine, setMine] = useState<WeeklySettings | null>(null);
  const [shown, setShown] = useState<WeeklyCard | null>(null);
  const [recording, setRecording] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => { if (data) setMine(data.settings); }, [data]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data || !mine) return <Loading />;
  const change = (part: Partial<WeeklySettings>) => { setMine({ ...mine, ...part }); setSaid(null); };
  const save = async (next: WeeklySettings) => {
    try {
      const { voice, ...rest } = next;
      setMine(await api<WeeklySettings>("/admin/touch", { method: "PUT", body: { ...rest, voiceId: voice?.id ?? null } }));
      setSaid({ text: "Saved.", bad: false });
    } catch (problem) {
      setSaid({ text: (problem as Error).message, bad: true });
    }
  };
  const about: Record<WeeklyKind, string> = {
    rating: "A rating, and what they'd like differently", thanks: "Appreciation. Never with an offer",
    question: data.question ?? "None open now, so the next one takes its place", news: data.news ?? "Nothing new to tell, so the next one takes its place",
  };
  const move = (from: number, by: number) => {
    const turn = [...mine.turn];
    turn.splice(from + by, 0, ...turn.splice(from, 1));
    change({ turn });
  };
  const ratings = data.ratings ?? [];
  const rated = ratings.reduce((sum, one) => sum + one, 0);
  const average = ratings.reduce((sum, people, i) => sum + people * (i + 1), 0) / rated;
  const most = Math.max(1, ...(data.hours ?? []));
  const { from, until } = brand.quietHours;
  return (
    <>
      <h1>Staying in touch</h1>
      <p>One message a week from you, on each person's Home.</p>
      {rated === 0 ? <p class="meta">Ratings show here once 3 people have given one, so nobody's can be guessed. What they write is in <Link to="/admin/feedback">Feedback</Link>.</p> : (
        <section class="offer">
          <h2>{average.toFixed(1)} of 5, from {rated.toLocaleString()} ratings</h2>
          <p class="meta">The last three months. What they wrote is in <Link to="/admin/feedback">Feedback</Link>, apart from their rating.</p>
          <ul class="results">{ratings.map((people, i) => <li key={i}><span>{i + 1} of 5. {weekly.rating.stars[i]}</span><b>{people.toLocaleString()}</b><span class="bar" aria-hidden="true"><span style={{ width: `${(people / rated) * 100}%` }} /></span></li>).reverse()}</ul>
        </section>
      )}
      <form onSubmit={(event) => { event.preventDefault(); void save(mine); }}>
        <label class="check"><input type="checkbox" checked={mine.on} onChange={(event) => change({ on: event.currentTarget.checked })} />Send the weekly message</label>
        <h2>The turn it takes</h2>
        <ol class="arrange">
          {mine.turn.map((kind, i) => (
            <li key={kind}><span class="about"><span class="name">{NAMES[kind]}</span><span class="meta">{about[kind]}</span></span>
              <button type="button" class="round up" disabled={i === 0} aria-label={`Move ${NAMES[kind]} up`} onClick={() => move(i, -1)}><Icon name="down" /></button>
              <button type="button" class="round" disabled={i === mine.turn.length - 1} aria-label={`Move ${NAMES[kind]} down`} onClick={() => move(i, 1)}><Icon name="down" /></button>
            </li>
          ))}
        </ol>
        <p class="meta">A question goes first while it is open. <Link to="/admin/polls">Your questions</Link></p>
        <h2>Your words</h2>
        <p class="meta">Yours are shown as you write them, in every language. Empty ones use the app's own, in English and Arabic.</p>
        <label>The check-in's question<input maxLength={120} dir="auto" placeholder={weekly.rating.question} value={mine.rating} onInput={(event) => change({ rating: event.currentTarget.value })} /></label>
        <label>The thank-you's title<input maxLength={60} dir="auto" placeholder={weekly.thanks.title} value={mine.thanksTitle} onInput={(event) => change({ thanksTitle: event.currentTarget.value })} /></label>
        <label>The thank-you<textarea rows={7} maxLength={1000} dir="auto" placeholder={weekly.thanks.body} value={mine.thanksBody} onInput={(event) => change({ thanksBody: event.currentTarget.value })} /></label>
        <div class="actions"><button class="primary">Save</button></div>
      </form>
      {said && (said.bad ? <Problem message={said.text} /> : <p role="status">{said.text}</p>)}
      <h2>Your voice, with the thank-you</h2>
      {mine.voice && <><VoicePlayer voice={mine.voice} label="Your thank-you" /><div class="actions"><button class="quiet" onClick={() => void save({ ...mine, voice: null })}>Take it off</button></div></>}
      {recording ? <Recorder sendLabel="Use this one" onSend={async (id) => { await save({ ...mine, voice: { id, durationMs: 0 } }); setRecording(false); }} /> : <button class="quiet" onClick={() => setRecording(true)}>{mine.voice ? "Record a new one" : "Record a thank you"}</button>}
      <h2>See how it looks</h2>
      <div class="actions">
        <button class="quiet" onClick={() => setShown({ id: 0, kind: "rating", question: mine.rating })}>The check-in</button>
        <button class="quiet" onClick={() => setShown({ id: 0, kind: "thanks", title: mine.thanksTitle, body: mine.thanksBody, voice: mine.voice })}>The thank-you</button>
      </div>
      {shown && <section class="offer weekly" aria-label="How it looks" key={shown.kind}><WeeklyView card={shown} onAnswer={() => setShown(null)} /></section>}
      <section class="offer">
        <h2>Each person's good time</h2>
        <p>Someone who lets the app pick, and listens most around {hour(20)}, hears from you at {hour(20)}. Everyone else hears at {hour(weekly.hour)}, their time.</p>
        {data.hours ? (
          <figure class="daily"><div class="columns" role="img" aria-label={`The most common good time is ${hour(data.hours.indexOf(Math.max(...data.hours)))}`}>{data.hours.map((people, i) => <span key={i} style={{ height: `${(people / most) * 100}%` }} />)}</div><figcaption class="split-ends"><span>{hour(0)}</span><span>{hour(12)}</span><span>{hour(23)}</span></figcaption></figure>
        ) : <p class="meta">The hours show here once 5 people have one, so you can't tell whose is whose.</p>}
      </section>
      <section class="offer">
        <h2>So nobody gets too much</h2>
        <ul class="points">
          {["Never on the same day as the invitation to upgrade", `Nothing in their first ${weekly.settleInDays} days`, `Nothing on their phone from ${hour(from)} to ${hour(until)}`, "If they close two in a row, only once every four weeks", "Anyone can switch it off, in You, then Messages from us"].map((rule) => <li key={rule}><Icon name="check" size={20} />{rule}</li>)}
        </ul>
      </section>
    </>
  );
}
