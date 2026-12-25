import { Delete } from "./Delete";
import { brand } from "../../../brand/brand";
import { useEffect, useState } from "preact/hooks";
import type { AdminEpisode, AdminShow, Topic } from "../../../shared/types";
import { api } from "../api";
import { date, length, megabytes } from "../format";
import { go, Link } from "../router";
import { useApi } from "../state";
import { InviteCard } from "../UpgradeInvite";
import { TopicPicker } from "../topics";
import { Cover, Loading, Problem, useTitle } from "../ui";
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

export function AdminShowsPage() {
  useTitle("Shows");
  const { data: shows, error, reload } = useApi<AdminShow[]>("/admin/shows");
  const [preview, setPreview] = useState(false);
  if (error) return <Problem message={error} retry={reload} />;
  if (!shows) return <Loading />;
  return (
    <>
      <header class="split"><h1>Shows</h1><button class="quiet" onClick={() => setPreview(true)}>Preview upgrade pop-up</button></header>
      {preview && <InviteCard invite={{ kind: "fewLeft", left: 3, written: 7 }} onAnswer={() => setPreview(false)} />}
      <ul class="episodes">
        {shows.map((show) => (
          <li class="episode" key={show.id}>
            <Cover src={show.coverUrl} title={show.title} />
            <div class="about"><Link to={`/admin/show/${show.id}`} class="name">{show.title}</Link><p class="meta">{show.published ? "Visible to listeners" : "Hidden"}</p></div>
          </li>
        ))}
      </ul>
      <NewItem label="New show title" button="Create show" create={async (title) => {
        const show = await api<AdminShow>("/admin/shows", { method: "POST", body: { title } });
        go(`/admin/show/${show.id}`);
      }} />
    </>
  );
}

/** The quick way in from the dashboard: pick the show, name the episode, then add its audio and picture. */
export function NewEpisodePage() {
  useTitle("Add an episode");
  const { data: shows, error, reload } = useApi<AdminShow[]>("/admin/shows");
  const [chosen, setChosen] = useState<string | null>(null);
  if (error) return <Problem message={error} retry={reload} />;
  if (!shows) return <Loading />;
  if (shows.length === 0) {
    return <><h1>Add an episode</h1><p>Every episode belongs to a show, such as "Tuesday class". Create your first show to begin.</p><div class="actions"><Link to="/admin/shows" class="primary">Create a show</Link></div></>;
  }
  const showId = chosen ?? shows[0]!.id;
  return (
    <>
      <h1>Add an episode</h1>
      <div class="stack">
        <label>Show<select value={showId} onChange={(event) => setChosen(event.currentTarget.value)}>{shows.map((show) => <option key={show.id} value={show.id}>{show.title}</option>)}</select></label>
      </div>
      <NewItem label="Episode title" button="Next" create={async (title) => {
        const episode = await api<AdminEpisode>(`/admin/shows/${showId}/episodes`, { method: "POST", body: { title } });
        go(`/admin/episode/${episode.id}`);
      }} />
      <p class="meta">You add the audio and picture on the next page. Listeners see nothing until you publish.</p>
    </>
  );
}

function status(episode: AdminEpisode): string {
  if (episode.status === "draft") return episode.audio ? "Draft" : "Draft, no audio yet";
  return episode.publishAt! > Date.now() ? `Goes live ${new Date(episode.publishAt!).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : `Live since ${date(episode.publishAt!)}`;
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
      <p><Link to="/admin/shows">All shows</Link></p>
      <form class="stack" onSubmit={(event) => {
        event.preventDefault();
        void run(() => api(`/admin/shows/${id}`, { method: "PUT", body: { title, description, published, isInvocations, isAudiobook } }), "Saved.");
      }}>
        <h1>Edit show</h1>
        <div class="cover-field">
          <Cover src={form.coverUrl} title={title || "?"} />
          <label>Cover picture<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void run(() => api(`/admin/shows/${id}/cover`, { method: "PUT", raw: file }), "Cover saved.");
          }} /><span class="meta">Square JPG, PNG or WebP, up to 5 MB.</span></label>
        </div>
        <label>Title<input required maxLength={200} value={title} onInput={(event) => setForm({ ...form, title: event.currentTarget.value })} /></label>
        <label>Description<textarea rows={4} maxLength={5000} value={description} onInput={(event) => setForm({ ...form, description: event.currentTarget.value })} /></label>
        <label class="check"><input type="checkbox" checked={published} onChange={(event) => setForm({ ...form, published: event.currentTarget.checked })} />Listeners can see this show</label>
        <label class="check"><input type="checkbox" checked={isInvocations} onChange={(event) => setForm({ ...form, isInvocations: event.currentTarget.checked })} />Put this show in the {brand.invocations.title} tab, for audio people repeat</label>
        <label class="check"><input type="checkbox" checked={isAudiobook} onChange={(event) => setForm({ ...form, isAudiobook: event.currentTarget.checked })} />This is an audiobook. Its episodes are chapters, in the order of their numbers</label>
        <button class="primary">Save show</button>
        {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
      </form>
      {data.episodes.length === 0 && <Delete busy={false} warning="This deletes the show for good." onDelete={() => api(`/admin/shows/${id}`, { method: "DELETE" }).then(() => go("/admin/shows"), (problem: Error) => setMessage({ text: problem.message, bad: true }))} />}
      <h2>Episodes</h2>
      <ul class="episodes">
        {data.episodes.map((episode) => (
          <li class="episode" key={episode.id}><div class="about"><Link to={`/admin/episode/${episode.id}`} class="name">{episode.title}</Link><p class="meta">{status(episode)}</p></div></li>
        ))}
      </ul>
      <NewItem label="New episode title" button="Create episode" create={async (episodeTitle) => {
        const episode = await api<AdminEpisode>(`/admin/shows/${id}/episodes`, { method: "POST", body: { title: episodeTitle } });
        go(`/admin/episode/${episode.id}`);
      }} />
    </>
  );
}

/** Turns a stored time into what a date-and-time field expects, in the owner's own time zone. */
function localInput(ms: number | null): string {
  if (ms === null) return "";
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function AdminEpisodePage({ id }: { id: string }) {
  const { data, error, reload } = useApi<AdminEpisode>(`/admin/episodes/${id}`);
  const topics = useApi<Topic[]>("/topics").data;
  const [form, setForm] = useState<AdminEpisode | null>(null);
  const [uploaded, setUploaded] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => { if (data) setForm(data); }, [data]);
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
    try {
      const { title, number, description, publishAt, topicIds, usualTimes, isFree } = form;
      const saved = await api<AdminEpisode>(`/admin/episodes/${id}`, { method: "PUT", body: { title, number, description, publishAt, topicIds, usualTimes, isFree, status: state } });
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
  const changePicture = async (picture: File | null) => {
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
      <p><Link to={`/admin/show/${form.showId}`}>Back to show</Link></p>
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
          <label>Episode picture<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            if (file) void changePicture(file).then(() => { input.value = ""; });
          }} /><span class="meta">Square JPG, PNG or WebP, up to 5 MB. Without one, listeners see the show's cover.</span></label>
        </div>
        {form.pictureUrl && <div class="actions"><button type="button" class="quiet" onClick={() => changePicture(null)}>Remove picture</button></div>}
        <label>Title<input required maxLength={200} value={form.title} onInput={(event) => setForm({ ...form, title: event.currentTarget.value })} /></label>
        <label>Episode number<input type="number" min={0} value={form.number ?? ""} onInput={(event) => setForm({ ...form, number: event.currentTarget.value === "" ? null : Number(event.currentTarget.value) })} /></label>
        <label>Usual count<input type="number" min={1} max={9999} value={form.usualTimes ?? ""} onInput={(event) => setForm({ ...form, usualTimes: event.currentTarget.value === "" ? null : Number(event.currentTarget.value) })} /><span class="meta">For audio people repeat, such as 33. Leave empty for once.</span></label>
        <label>Description<textarea rows={6} maxLength={20000} value={form.description} onInput={(event) => setForm({ ...form, description: event.currentTarget.value })} /></label>
        {topics && topics.length > 0 && <fieldset><legend>Topics</legend><TopicPicker topics={topics} chosen={form.topicIds} onChange={(topicIds) => setForm({ ...form, topicIds })} /></fieldset>}
        <label>Who can play it<select value={form.isFree ? "free" : "members"} onChange={(event) => setForm({ ...form, isFree: event.currentTarget.value === "free" })}><option value="free">Everyone who signs in</option><option value="members">Members, and people you open it for</option></select></label>
        <label>Publish date<input type="datetime-local" value={localInput(form.publishAt)} onInput={(event) => setForm({ ...form, publishAt: event.currentTarget.value ? new Date(event.currentTarget.value).getTime() : null })} /><span class="meta">Leave empty to go live as soon as you publish.</span></label>
        <div class="actions">
          {live
            ? <><button class="primary">Save changes</button><button type="button" class="quiet" onClick={() => save("draft")}>Take down</button></>
            : <><button type="button" class="primary" disabled={!form.audio} onClick={() => save("published")}>Publish</button><button class="quiet">Save draft</button></>}
        </div>
        {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
      </form>
      {uploaded === null && <Delete busy={false} warning="This deletes the episode, its audio and its picture for good, along with everyone's reflections on it. To hide it instead, use Take down." onDelete={() => api(`/admin/episodes/${id}`, { method: "DELETE" }).then(() => go(`/admin/show/${form.showId}`), (problem: Error) => setMessage({ text: problem.message, bad: true }))} />}
    </>
  );
}
