import { useEffect, useState } from "preact/hooks";
import { drafts } from "../../../brand/drafts";
import type { DraftHashtag, DraftState } from "../../../shared/types";
import { type Line, lineText, type Token, wordsFrom } from "../../../shared/words";
import { api } from "../api";
import { Link } from "../router";
import { useApi } from "../state";
import { Loading, Problem, useTitle } from "../ui";

const LOOK_AGAIN_MS = 10_000;

function useDraft(id: string) {
  const loaded = useApi<DraftState>(`/admin/episodes/${id}/draft`);
  const [newer, setNewer] = useState<DraftState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const state = newer ?? loaded.data;
  useEffect(() => {
    if (state?.status !== "working") return;
    const timer = setInterval(() => void api<DraftState>(`/admin/episodes/${id}/draft`).then(setNewer, () => {}), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [state?.status]);
  const start = async () => {
    setProblem(null);
    setAsking(true);
    try {
      const said = await api<{ lines?: Line[]; tokens?: Token[] }>(`/admin/episodes/${id}/transcript/draft`);
      const words = said.lines ? said.lines.map(lineText).join("\n") : lineText(wordsFrom(said.tokens ?? []));
      setNewer(await api<DraftState>(`/admin/episodes/${id}/draft`, { method: "POST", body: { words } }));
    } catch (failed) {
      setProblem((failed as Error).message);
    } finally {
      setAsking(false);
    }
  };
  return { state, setState: setNewer, start, asking, problem, error: loaded.error, reload: loaded.reload };
}

function where(state: DraftState): string {
  if (state.status === "working") return "The AI is reading the words and writing. This usually takes a minute or two, and you can leave this page.";
  if (state.used) return "The episode uses your draft. You can still copy the post.";
  if (state.status === "done") return "Your draft is ready. Listeners see nothing until you use it.";
  if (!state.hasWords) return "Once the words of this recording are written down, Cloudflare's AI can draft these from them.";
  return "Cloudflare's AI can draft these from the words of this recording, for you to check.";
}

function Start({ draft }: { draft: ReturnType<typeof useDraft> }) {
  const { state, start, asking, problem } = draft;
  return (
    <>
      {state!.status === "failed" && state!.problem && <Problem message={state!.problem} />}
      {problem && <Problem message={problem} />}
      {state!.hasWords && (state!.status === "none" || state!.status === "failed") && <div class="actions"><button class="primary" disabled={asking} onClick={start}>{state!.status === "failed" ? "Try again" : "Write a draft"}</button></div>}
    </>
  );
}

/** Goes on the episode's page in Manage, and on the page listeners see, where only the owner gets it and only while there is something to do. */
export function DraftCard({ id, untilUsed = false }: { id: string; untilUsed?: boolean }) {
  const draft = useDraft(id);
  if (draft.error) return <Problem message={draft.error} retry={draft.reload} />;
  if (!draft.state || (untilUsed && (draft.state.used || !draft.state.hasWords))) return null;
  return (
    <section class="offer">
      <h2>Title, summary and post</h2>
      <p role="status">{where(draft.state)}</p>
      <Start draft={draft} />
      {draft.state.draft && <div class="actions"><Link to={`/admin/draft/${id}`} class="primary">{draft.state.used ? "Copy the post" : "Open the draft"}</Link></div>}
    </section>
  );
}

const short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const reach = ({ views }: DraftHashtag) => (views === null ? "not checked" : views === 0 ? "none found" : `${short.format(views)} views`);

export function DraftPage({ id }: { id: string }) {
  useTitle("Title, summary and post");
  const draft = useDraft(id);
  const { state, setState } = draft;
  const [form, setForm] = useState<DraftState["draft"]>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => { if (state) setForm(state.draft); }, [state]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);
  if (draft.error) return <Problem message={draft.error} retry={draft.reload} />;
  if (!state) return <Loading />;

  const change = (next: Partial<NonNullable<typeof form>>) => {
    setForm({ ...form!, ...next });
    setUnsaved(true);
    setCopied(false);
  };
  const chosen = form?.hashtags.filter((one) => one.chosen) ?? [];
  const post = form && [form.title, form.description, `Listen: ${location.origin}/episode/${id}`, chosen.map(({ tag }) => `#${tag}`).join(" ")].map((part) => part.trim()).filter(Boolean).join("\n\n");
  const use = async () => {
    setBusy(true);
    setMessage(null);
    try {
      setState(await api<DraftState>(`/admin/episodes/${id}/draft`, { method: "PUT", body: form }));
      setUnsaved(false);
      setMessage({ text: "Saved on the episode. People see the title and summary when it is shared.", bad: false });
    } catch (failed) {
      setMessage({ text: (failed as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const copy = () => navigator.clipboard.writeText(post!).then(() => setCopied(true), () => setMessage({ text: "This device couldn't copy it. You can select the words below instead.", bad: true }));
  return (
    <>
      <h1>Title, summary and post</h1>
      <p class="meta">{state.titleNow}</p>
      {!form && <p role="status">{where(state)}</p>}
      <Start draft={draft} />
      {form && (
        <>
          <form class="stack" onSubmit={(event) => { event.preventDefault(); void use(); }}>
            <p class="meta">Please check names and anything about the Qur'an or hadith before you use this.</p>
            {!state.isFree && <div class="problem calm"><p>This episode is for members, but everyone can read what you write here.</p></div>}
            <label>Title<input required maxLength={200} value={form.title} onInput={(event) => change({ title: event.currentTarget.value })} /></label>
            <label>Short summary<textarea rows={3} maxLength={200} value={form.summary} onInput={(event) => change({ summary: event.currentTarget.value })} /><span class="meta">People see this when the episode is shared on WhatsApp and elsewhere.</span></label>
            <label>Description<textarea rows={10} maxLength={5000} value={form.description} onInput={(event) => change({ description: event.currentTarget.value })} /></label>
            <fieldset>
              <legend>Hashtags</legend>
              <div class="chips">{form.hashtags.map((one) => <button type="button" key={one.tag} class="chip" aria-pressed={one.chosen} onClick={() => change({ hashtags: form.hashtags.map((old) => (old === one ? { ...old, chosen: !old.chosen } : old)) })}><bdi>#{one.tag}</bdi><small>{reach(one)}</small></button>)}</div>
              <p class="meta">{form.hashtags.some(({ views }) => views !== null)
                ? "The number is how often YouTube's most-watched video with that hashtag was seen, out of videos from the last 30 days when this was written. Other apps don't share theirs."
                : "These were picked for the subject. Nobody has checked how popular they are."}</p>
              {chosen.length > drafts.hashtags && <p role="status">Instagram allows {drafts.hashtags} hashtags in a post. You have chosen {chosen.length}.</p>}
            </fieldset>
            <div class="actions"><button class="primary" disabled={busy}>Use on the episode</button></div>
            {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
          </form>
          <section class="offer">
            <h2>Ready to post</h2>
            <p class="prose" dir="auto">{post}</p>
            <div class="actions"><button class="primary" onClick={copy}><span aria-live="polite">{copied ? "Copied" : "Copy the post"}</span></button></div>
          </section>
          {state.hasWords && <div class="actions">{again
            ? <><button class="quiet danger" disabled={draft.asking} onClick={() => { setAgain(false); setUnsaved(false); void draft.start(); }}>Yes, replace this draft</button><button class="quiet" onClick={() => setAgain(false)}>Keep it</button></>
            : <button class="quiet" onClick={() => setAgain(true)}>Write it again</button>}</div>}
        </>
      )}
    </>
  );
}
