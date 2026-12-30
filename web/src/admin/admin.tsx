import { moods } from "../../../brand/moods";
import { Delete } from "./Delete";
import { brand } from "../../../brand/brand";
import { useEffect, useState } from "preact/hooks";
import type { AdminEpisode, AdminShow, AdminShowWithEpisodes, Topic, StoryPlays } from "../../../shared/types";
import { api } from "../api";
import { date, dayAndTime, length, megabytes } from "../format";
import { go, Link } from "../router";
import { useApi } from "../state";
import { InviteCard } from "../UpgradeInvite";
import { TopicPicker } from "../topics";
import { Cover, Drawer, Loading, Problem, useTitle } from "../ui";
import { PriceFields } from "./payments";
import { PictureInput } from "./PictureInput";
import { TranscriptCard } from "./transcript";
import { ChaptersCard } from "./chapters";
import { DraftCard } from "./draft";
import { measure, uploadAudio } from "./upload";

export function NewItem({ label, button, create, maxLength = 200 }: { label: string; button: string; maxLength?: number; create: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form class="inline" onSubmit={(event) => {
      event.preventDefault();
      setError(null);
      create(title).then(() => setTitle(""), (problem: Error) => setError(problem.message));
    }}>
      <label>{label}<input required maxLength={maxLength} value={title} onInput={(event) => setTitle(event.currentTarget.value)} /></label>
      <button class="primary">{button}</button>
      {error && <Problem message={error} />}
    </form>
  );
}

/** Every episode, published or not, with what there is to do on it. */
function EpisodeRows({ episodes }: { episodes: AdminEpisode[] }) {
  if (episodes.length === 0) return <p class="meta">No episodes yet.</p>;
  return (
    <ul class="episodes">
      {episodes.map((episode) => (
        <li class="episode" key={episode.id}><div class="about"><Link to={`/admin/episode/${episode.id}`} class="name">{episode.title}</Link><p class="meta">{status(episode)}</p></div>{(episode.wordsReady || episode.chaptersReady || episode.post) && (
          <div class="row-links">
            {episode.wordsReady && <Link to={`/admin/transcript/${episode.id}`} class="quiet">Check the words</Link>}
            {episode.chaptersReady && <Link to={`/admin/chapters/${episode.id}`} class="quiet">Check the chapters</Link>}
            {episode.post && <Link to={`/admin/draft/${episode.id}`} class="quiet">{POST_LINKS[episode.post]}</Link>}
          </div>
        )}</li>
      ))}
    </ul>
  );
}

/** Each show opens to its episodes. */
export function ShowDrawers({ shows }: { shows: AdminShowWithEpisodes[] }) {
  return (
    <div>
      {shows.map((show) => (
        <Drawer key={show.id} title={show.title} picture={<Cover src={show.coverUrl} title={show.title} />} about={`${show.episodes.length} ${show.episodes.length === 1 ? "episode" : "episodes"} · ${show.published ? "Visible to listeners" : "Hidden"}`}>
          <EpisodeRows episodes={show.episodes} />
          <div class="actions"><Link to={`/admin/episodes/new?show=${show.id}`} class="quiet">Add an episode</Link><Link to={`/admin/show/${show.id}`} class="quiet">Edit show</Link></div>
        </Drawer>
      ))}
    </div>
  );
}

export function AdminShowsPage() {
  useTitle("Shows");
  const { data: shows, error, reload } = useApi<AdminShowWithEpisodes[]>("/admin/shows");
  const [preview, setPreview] = useState(false);
  if (error) return <Problem message={error} retry={reload} />;
  if (!shows) return <Loading />;
  return (
    <>
      <header class="split"><h1>Shows</h1><button class="quiet" onClick={() => setPreview(true)}>Preview upgrade pop-up</button></header>
      {preview && <InviteCard invite={{ kind: "fewLeft", left: 3, written: 7 }} onAnswer={() => setPreview(false)} />}
      <ShowDrawers shows={shows} />
      <NewItem label="New show title" button="Create show" create={async (title) => {
        const show = await api<AdminShow>("/admin/shows", { method: "POST", body: { title } });
        go(`/admin/show/${show.id}`);
      }} />
    </>
  );
}

const NEW_SHOW = "new";

/** The quick way in from the dashboard: pick a show or start one, name the episode, then add its audio and picture. */
export function NewEpisodePage() {
  useTitle("Add an episode");
  const { data: shows, error, reload } = useApi<AdminShow[]>("/admin/shows");
  const [chosen, setChosen] = useState(() => new URLSearchParams(location.search).get("show"));
  const [showTitle, setShowTitle] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (error) return <Problem message={error} retry={reload} />;
  if (!shows) return <Loading />;
  const showId = chosen ?? shows[0]?.id ?? NEW_SHOW;

  const create = async () => {
    setBusy(true);
    setProblem(null);
    try {
      let id = showId;
      if (id === NEW_SHOW) {
        const show = await api<AdminShow>("/admin/shows", { method: "POST", body: { title: showTitle } });
        id = show.id;
        // Kept, so trying again after a problem doesn't make the show twice.
        shows.push(show);
        setChosen(id);
      }
      const episode = await api<AdminEpisode>(`/admin/shows/${id}/episodes`, { method: "POST", body: { title } });
      go(`/admin/episode/${episode.id}`);
    } catch (failure) {
      setProblem((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <>
      <h1>Add an episode</h1>
      <form class="stack" onSubmit={(event) => { event.preventDefault(); void create(); }}>
        {shows.length > 0
          ? <label>Show<select value={showId} onChange={(event) => setChosen(event.currentTarget.value)}>{shows.map((show) => <option key={show.id} value={show.id}>{show.title}</option>)}<option value={NEW_SHOW}>+ New show</option></select></label>
          : <p>Every episode belongs to a show, such as "Tuesday class". Name your first show to begin.</p>}
        {showId === NEW_SHOW && <label>New show title<input required maxLength={200} value={showTitle} onInput={(event) => setShowTitle(event.currentTarget.value)} /></label>}
        <label>Episode title<input required maxLength={200} value={title} onInput={(event) => setTitle(event.currentTarget.value)} /></label>
        <button class="primary" disabled={busy}>Next</button>
        {problem && <Problem message={problem} />}
      </form>
      <p class="meta">You add the audio and picture on the next page. Listeners see nothing until you publish.</p>
    </>
  );
}

/** Which show an episode is in, and a way out when a hidden show would keep a published episode hidden too. */
function InShow({ id }: { id: string }) {
  const { data, reload } = useApi<{ show: AdminShow }>(`/admin/shows/${id}`);
  const [error, setError] = useState<string | null>(null);
  if (!data) return null;
  const { title, description, published, isInvocations, isAudiobook } = data.show;
  const reveal = () => api(`/admin/shows/${id}`, { method: "PUT", body: { title, description, published: true, isInvocations, isAudiobook } }).then(reload, (problem: Error) => setError(problem.message));
  return (
    <>
      <p>In the show <Link to={`/admin/show/${id}`}>{title}</Link></p>
      {!published && <div class="problem calm"><p>This show is hidden, so listeners won't see this episode even after you publish it.</p><div class="actions"><button type="button" class="primary" onClick={reveal}>Let listeners see the show</button></div></div>}
      {error && <Problem message={error} />}
    </>
  );
}

function status(episode: AdminEpisode): string {
  if (episode.status === "draft") return episode.audio ? "Not published yet" : "Not published, no audio yet";
  return episode.publishAt! > Date.now() ? `Goes live ${dayAndTime(episode.publishAt!)}` : `Live since ${date(episode.publishAt!)}${episode.isFree && episode.paidFrom !== null ? (episode.paidFrom > Date.now() ? `. Free until ${date(episode.paidFrom - 1)}` : `. For members since ${date(episode.paidFrom)}`) : ""}`;
}

export function AdminShowPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<{ show: AdminShow; episodes: AdminEpisode[] }>(`/admin/shows/${id}`);
  const [form, setForm] = useState<AdminShow | null>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => { if (data) setForm(data.show); }, [data]);
  useTitle(data?.show.title);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data || !form) return <Loading />;

  const run = async (work: () => Promise<AdminShow>, done: string) => {
    setMessage(null);
    try {
      const saved = await work();
      setForm((current) => ({ ...current!, coverUrl: saved.coverUrl, published: saved.published }));
      setMessage({ text: done, bad: false });
    } catch (problem) {
      setMessage({ text: (problem as Error).message, bad: true });
    }
  };
  const { title, description, published, isInvocations, isAudiobook } = form;
  return (
    <>
      <h1>{data.show.title}</h1>
      <h2>Episodes</h2>
      <EpisodeRows episodes={data.episodes} />
      <NewItem label="New episode title" button="Create episode" create={async (episodeTitle) => {
        const episode = await api<AdminEpisode>(`/admin/shows/${id}/episodes`, { method: "POST", body: { title: episodeTitle } });
        go(`/admin/episode/${episode.id}`);
      }} />
      <Drawer title="Price for the whole show" about="People pay once, and hear every members' episode in it">
        <PriceFields kind="show" id={id} note="It opens the members' episodes in this show, including ones you add later." />
      </Drawer>
      <Drawer title="Show settings" about="Title, cover, description and who can see it" open={data.episodes.length === 0}>
      <form class="stack" onSubmit={(event) => {
        event.preventDefault();
        void run(() => api(`/admin/shows/${id}`, { method: "PUT", body: { title, description, published, isInvocations, isAudiobook } }), "Saved.");
      }}>
        <div class="cover-field">
          <Cover src={form.coverUrl} title={title || "?"} />
          <PictureInput label="Cover picture" hint="Any shape. You can crop it to a square next." current={form.coverUrl} onPicture={(picture) => void run(() => api(`/admin/shows/${id}/cover`, { method: "PUT", raw: picture }), "Cover saved.")} />
        </div>
        <label>Title<input required maxLength={200} value={title} onInput={(event) => setForm({ ...form, title: event.currentTarget.value })} /></label>
        <label>Description<textarea rows={4} maxLength={5000} value={description} onInput={(event) => setForm({ ...form, description: event.currentTarget.value })} /></label>
        <label class="check"><input type="checkbox" checked={published} onChange={(event) => setForm({ ...form, published: event.currentTarget.checked })} />Listeners can see this show</label>
        <label class="check"><input type="checkbox" checked={isInvocations} onChange={(event) => setForm({ ...form, isInvocations: event.currentTarget.checked })} />Put this show in the {brand.invocations.title} tab, for audio people repeat</label>
        <label class="check"><input type="checkbox" checked={isAudiobook} onChange={(event) => setForm({ ...form, isAudiobook: event.currentTarget.checked })} />This is an audiobook. Its episodes are chapters, in the order of their numbers</label>
        <button class="primary">Save show</button>
        {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
      </form>
      </Drawer>
      {data.episodes.length === 0 && <Delete busy={false} warning="This deletes the show for good." onDelete={() => api(`/admin/shows/${id}`, { method: "DELETE" }).then(() => go("/admin/shows"), (problem: Error) => setMessage({ text: problem.message, bad: true }))} />}
    </>
  );
}

const POST_LINKS = { possible: "Write a title and post", writing: "Writing the title and post…", ready: "Read the drafted title and post", used: "Copy the post" };

/** Turns a stored time into what a date-and-time field expects, in the owner's own time zone. */
/** The end of a day typed as 2027-01-01, by this device's clock. */
function dayAfter(day: string): number | null {
  const [year, month, date] = day.split("-").map(Number);
  return year ? new Date(year, month! - 1, date! + 1).getTime() : null;
}

function localInput(ms: number | null): string {
  if (ms === null) return "";
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Totals only, because nobody's child is followed. */
function StoryPlayed({ id }: { id: string }) {
  const { data } = useApi<StoryPlays>(`/admin/episodes/${id}/story-plays`);
  return data && <p class="meta">Played {data.plays === 1 ? "once" : `${data.plays} times`} in the last {data.days} days.</p>;
}

export function AdminEpisodePage({ id }: { id: string }) {
  const { data, error, reload } = useApi<AdminEpisode>(`/admin/episodes/${id}`);
  const topics = useApi<Topic[]>("/topics").data;
  const [form, setForm] = useState<AdminEpisode | null>(null);
  const [uploaded, setUploaded] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [turnsPaid, setTurnsPaid] = useState(false);
  useEffect(() => { if (data) { setForm(data); setTurnsPaid(data.paidFrom !== null); } }, [data]);
  useEffect(() => {
    if (uploaded === null) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [uploaded === null]);
  useTitle(data?.title);
  if (error) return <Problem message={error} retry={reload} />;
  if (!form) return <Loading />;

  const save = async (state: AdminEpisode["status"]) => {
    setMessage(null);
    if (turnsPaid && form.paidFrom === null) return setMessage({ text: "Choose the last free day first.", bad: true });
    try {
      const { title, number, description, summary, publishAt, topicIds, usualTimes, isFree, paidFrom, moods, childAges, childQuestions } = form;
      const saved = await api<AdminEpisode>(`/admin/episodes/${id}`, { method: "PUT", body: { title, number, description, summary, publishAt, topicIds, usualTimes, isFree, paidFrom, moods, childAges, childQuestions, status: state } });
      setForm(saved);
      setMessage({ text: state === "draft" ? "Saved as a draft." : `Saved. ${status(saved)}.`, bad: false });
    } catch (problem) {
      setMessage({ text: (problem as Error).message, bad: true });
    }
  };
  const addAudio = async (file: File) => {
    setMessage(null);
    setUploaded(0);
    try {
      const saved = await uploadAudio(id, file, await measure(file), setUploaded);
      setForm((current) => ({ ...current!, audio: saved.audio }));
      setMessage({ text: "Audio uploaded.", bad: false });
    } catch (problem) {
      setMessage({ text: (problem as Error).message, bad: true });
    } finally {
      setUploaded(null);
    }
  };
  const changePicture = async (picture: Blob | null) => {
    setMessage(null);
    try {
      const { pictureUrl } = await api<AdminEpisode>(`/admin/episodes/${id}/picture`, picture ? { method: "PUT", raw: picture } : { method: "DELETE" });
      setForm((current) => ({ ...current!, pictureUrl }));
      setMessage({ text: picture ? "Picture saved." : "Picture removed. This episode shows its show's cover.", bad: false });
    } catch (problem) {
      setMessage({ text: (problem as Error).message, bad: true });
    }
  };
  const live = form.status === "published";
  return (
    <>
      <InShow id={form.showId} />
      {form.post === "ready" && (
        <section class="offer">
          <h2>A title, summary and post are drafted</h2>
          <p>They aren't on the episode yet. Read them, change what you like, then use them.</p>
          <div class="actions"><Link to={`/admin/draft/${id}`} class="primary">Read the draft</Link></div>
        </section>
      )}
      <form class="stack" onSubmit={(event) => { event.preventDefault(); void save(form.status); }}>
        <h1>Edit episode</h1>
        <p class="meta">{status(form)}</p>
        <label>
          {form.audio ? "Replace audio" : "Audio"}
          <input type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a" disabled={uploaded !== null} onChange={(event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            if (file) void addAudio(file).then(() => { input.value = ""; });
          }} />
          <span class="meta">{form.audio ? `${length(form.audio.durationMs)}, ${megabytes(form.audio.bytes)}` : "MP3 or M4A. 128 kbps suits speech."}</span>
        </label>
        {uploaded !== null && <><progress max={1} value={uploaded}>{Math.round(uploaded * 100)}%</progress><p class="meta" role="status">Uploading. Keep this page open.</p></>}
        <div class="cover-field">
          {form.pictureUrl && <Cover src={form.pictureUrl} title={form.title} />}
          <PictureInput label="Episode picture" hint="Any shape. You can crop it to a square next. Without one, listeners see the show's cover." current={form.pictureUrl} onPicture={(picture) => void changePicture(picture)} />
        </div>
        {form.pictureUrl && <div class="actions"><button type="button" class="quiet" onClick={() => changePicture(null)}>Remove picture</button></div>}
        <label>Title<input required maxLength={200} value={form.title} onInput={(event) => setForm({ ...form, title: event.currentTarget.value })} /></label>
        <label>Short summary<textarea rows={2} maxLength={200} value={form.summary} onInput={(event) => setForm({ ...form, summary: event.currentTarget.value })} /><span class="meta">One or two sentences. People see this when the episode is shared on WhatsApp and elsewhere.</span></label>
        <label>Description<textarea rows={6} maxLength={20000} value={form.description} onInput={(event) => setForm({ ...form, description: event.currentTarget.value })} /></label>
        <label>Who can play it<select value={!form.isFree ? "members" : turnsPaid ? "turns" : "free"} onChange={(event) => { const who = event.currentTarget.value; setTurnsPaid(who === "turns"); setForm({ ...form, isFree: who !== "members", paidFrom: null }); }}><option value="free">Everyone who signs in</option><option value="turns">Everyone at first, then members</option><option value="members">Members, and people you open it for</option></select></label>
        {turnsPaid && <label>Last free day<input type="date" value={form.paidFrom === null ? "" : localInput(form.paidFrom - 1).slice(0, 10)} onInput={(event) => setForm({ ...form, paidFrom: dayAfter(event.currentTarget.value) })} /><span class="meta">{form.paidFrom !== null && form.paidFrom <= Date.now() ? "That day has passed, so this episode is for members now." : "Listeners see this date. It becomes a members' episode at the end of that day, by your clock."}</span></label>}
        <label class="check"><input type="checkbox" checked={form.childAges !== null} onChange={(event) => setForm({ ...form, childAges: event.currentTarget.checked ? brand.kids.groups[0]!.id : null })} /><span>This is for children<span class="meta">It shows in Kids stories and nowhere else.{!brand.features.kidsStories && " Only you can see Kids stories until it is switched on."}</span></span></label>
        {form.childAges !== null && (
          <>
            <label>Age group<select value={form.childAges} onChange={(event) => setForm({ ...form, childAges: event.currentTarget.value })}>{brand.kids.groups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
            {[0, 1].map((at) => <label key={at}>{at === 0 ? "First question to talk about" : "Second question"}<input maxLength={200} value={form.childQuestions[at] ?? ""} onInput={(event) => { const questions = [form.childQuestions[0] ?? "", form.childQuestions[1] ?? ""]; questions[at] = event.currentTarget.value; setForm({ ...form, childQuestions: questions }); }} />{at === 1 && <span class="meta">They show when the story ends, for a parent and child to talk about. Leave them empty to skip that.</span>}</label>)}
            {live && <StoryPlayed id={id} />}
          </>
        )}
        <Drawer title="More options" about="Episode number, topics, moods, usual count and publish date">
          <label>Episode number<input type="number" min={0} value={form.number ?? ""} onInput={(event) => setForm({ ...form, number: event.currentTarget.value === "" ? null : Number(event.currentTarget.value) })} /></label>
          {topics && topics.length > 0 && <fieldset><legend>Topics</legend><TopicPicker topics={topics} chosen={form.topicIds} onChange={(topicIds) => setForm({ ...form, topicIds })} /></fieldset>}
          <fieldset><legend>Moods it suits</legend><TopicPicker topics={moods} chosen={form.moods} onChange={(moods) => setForm({ ...form, moods })} label="Moods" /><span class="meta">Listeners who tap one of these on Home are shown this episode.</span></fieldset>
          <label>Usual count<input type="number" min={1} max={9999} value={form.usualTimes ?? ""} onInput={(event) => setForm({ ...form, usualTimes: event.currentTarget.value === "" ? null : Number(event.currentTarget.value) })} /><span class="meta">For audio people repeat, such as 33. Leave empty for once.</span></label>
          <label>Publish date<input type="datetime-local" value={localInput(form.publishAt)} onInput={(event) => setForm({ ...form, publishAt: event.currentTarget.value ? new Date(event.currentTarget.value).getTime() : null })} /><span class="meta">Leave empty to go live as soon as you publish.</span></label>
        </Drawer>
        <div class="actions">
          {live
            ? <><button class="primary">Save changes</button><button type="button" class="quiet" onClick={() => save("draft")}>Take down</button></>
            : <><button type="button" class="primary" disabled={!form.audio} onClick={() => save("published")}>Publish</button><button class="quiet">Save draft</button></>}
        </div>
        {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
      </form>
      {(!form.isFree || form.paidFrom !== null) && (
        <Drawer title="Price for this episode" about="People pay once, and it stays theirs">
          <PriceFields kind="episode" id={id} note="Members hear it anyway. Leave this empty if only members should." />
        </Drawer>
      )}
      {form.audio && uploaded === null && <TranscriptCard key={form.audio.version} id={id} />}
      {form.audio && uploaded === null && <ChaptersCard key={`chapters-${form.audio.version}`} id={id} />}
      {form.audio && uploaded === null && <DraftCard key={`draft-${form.audio.version}`} id={id} />}
      {uploaded === null && <Delete busy={false} warning="This deletes the episode, its audio and its picture for good, along with everyone's reflections on it. To hide it instead, use Take down." onDelete={() => api(`/admin/episodes/${id}`, { method: "DELETE" }).then(() => go(`/admin/show/${form.showId}`), (problem: Error) => setMessage({ text: problem.message, bad: true }))} />}
    </>
  );
}
