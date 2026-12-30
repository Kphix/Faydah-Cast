import { useEffect, useState } from "preact/hooks";
import { PictureInput } from "./PictureInput";
import type { AdminPost } from "../../../shared/types";
import { api } from "../api";
import { date, megabytes } from "../format";
import { KINDS } from "../pages/updates";
import { go, Link } from "../router";
import { useApi } from "../state";
import { allTools } from "../tools";
import { Cover, Empty, Loading, Problem, useTitle } from "../ui";
import { NewItem } from "./admin";

const ABOUT = { news: "News: a short announcement, shown in What's new", note: "Note: something to read, kept in the Library too", answer: "Question and answer: a question you were asked, answered for everyone and kept in the Library", pdf: "PDF: a book or handout to read or download" };

export function AdminPostsPage() {
  useTitle("Share something");
  const { data, error, reload } = useApi<AdminPost[]>("/admin/posts");
  const [kind, setKind] = useState<AdminPost["kind"]>("news");
  return (
    <>
      <h1>Share something</h1>
      <fieldset>
        <legend>What is it?</legend>
        {(Object.keys(ABOUT) as AdminPost["kind"][]).map((one) => <label class="check" key={one}><input type="radio" name="kind" checked={kind === one} onChange={() => setKind(one)} />{ABOUT[one]}</label>)}
      </fieldset>
      <NewItem label={kind === "answer" ? "The question, in your own words" : "Title"} button="Next" create={async (title) => {
        const { id } = await api<{ id: string }>("/admin/posts", { method: "POST", body: { kind, title } });
        go(`/admin/post/${id}`);
      }} />
      <p class="meta">Listeners see nothing until you publish.</p>
      <h2>Shared so far</h2>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.length === 0 ? <Empty title="Nothing yet">What you share will be listed here.</Empty> : (
        <ul class="episodes">{data.map((post) => <li class="episode" key={post.id}><div class="about"><Link to={`/admin/post/${post.id}`} class="name">{post.title}</Link><p class="meta">{KINDS[post.kind]} · {post.publishedAt === null ? "Draft" : date(post.publishedAt)}{!post.isFree && " · Members"}</p></div></li>)}</ul>
      )}
    </>
  );
}

export function AdminPostPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<AdminPost>(`/admin/posts/${id}`);
  const [post, setPost] = useState<AdminPost | null>(null);
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => { if (data) { setPost(data); setNotify(data.kind === "answer"); } }, [data]);
  useTitle(data?.title);
  if (error) return <Problem message={error} retry={reload} />;
  if (!post) return <Loading />;

  const run = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ text, bad: false });
    } catch (problem) {
      setMessage({ text: (problem as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const save = (published: boolean) => run(async () => {
    const isNew = published && post.publishedAt === null;
    setPost(await api<AdminPost>(`/admin/posts/${id}`, { method: "PUT", body: { title: post.title, body: post.body, opens: post.opens, isFree: post.isFree, published, notify: isNew && notify } }));
    return !published ? "Saved as a draft." : isNew ? `Published${notify ? ", and the notification is on its way" : ""}.` : "Saved.";
  });
  const put = async (what: "file" | "cover", raw: Blob) => {
    const { coverUrl, bytes } = await api<AdminPost>(`/admin/posts/${id}/${what}`, { method: "PUT", raw });
    setPost((now) => ({ ...now!, coverUrl, bytes }));
  };
  const addPdf = (file: File) => run(async () => {
    setMessage({ text: "Uploading. Keep this page open.", bad: false });
    await put("file", file);
    if (post.coverUrl) return "PDF saved.";
    try {
      await put("cover", await (await import("../pdf")).firstPage(file));
      return "PDF saved, with its first page as the cover.";
    } catch (problem) {
      console.warn("No cover made:", problem);
      return "PDF saved. Its first page couldn't be made into a cover, so please add a picture.";
    }
  });
  const isPdf = post.kind === "pdf";
  const isAnswer = post.kind === "answer";
  const draft = post.publishedAt === null;
  return (
    <>
      <form class="stack" onSubmit={(event) => { event.preventDefault(); void save(true); }}>
        <h1>{KINDS[post.kind]}</h1>
        <label>{isAnswer ? "The question, in your own words" : "Title"}<input required maxLength={200} dir="auto" value={post.title} onInput={(event) => setPost({ ...post, title: event.currentTarget.value })} />{isAnswer && <span class="meta">Leave out names, and anything that could show who asked. Check your answer for the same.</span>}</label>
        {isPdf && (
          <>
            <label>PDF file<input type="file" accept="application/pdf" disabled={busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void addPdf(file); }} /><span class="meta">{post.bytes === null ? "Up to 50 MB." : `${megabytes(post.bytes)} uploaded. Choose another to replace it.`}</span></label>
            <div class="cover-field">
              <Cover src={post.coverUrl} title={post.title || "?"} class="page" />
              <PictureInput label="Cover picture" hint="Made from the first page, unless you choose your own." current={post.coverUrl} shape={3 / 4} disabled={busy} onPicture={(picture) => void run(async () => { await put("cover", picture); return "Cover saved."; })} />
            </div>
          </>
        )}
        <label>{isPdf ? "About it" : isAnswer ? "Your answer" : "Message"}<textarea rows={isPdf ? 4 : 10} required={!isPdf} maxLength={20000} dir="auto" value={post.body} onInput={(event) => setPost({ ...post, body: event.currentTarget.value })} /></label>
        {post.kind === "news" && <label>{post.fromPoll && "The results are shown under your message. "}A "Take me there" button opens<select value={post.opens} onChange={(event) => setPost({ ...post, opens: event.currentTarget.value })}><option value="">Nothing, leave it out</option><option value="/daily">Tools</option>{allTools().map(({ id, name, to }) => <option key={id} value={to}>{name}</option>)}</select><span class="meta">News with this button, or with results, is shown as "You said, we did", and takes its turn in the weekly message.</span></label>}
        <fieldset>
          <legend>Who can open it?</legend>
          <label class="check"><input type="radio" name="who" checked={post.isFree} onChange={() => setPost({ ...post, isFree: true })} />Everyone who signs in</label>
          <label class="check"><input type="radio" name="who" checked={!post.isFree} onChange={() => setPost({ ...post, isFree: false })} />Members only. Others see just the title{isPdf && ", cover and what you wrote about it"}.</label>
        </fieldset>
        {draft && <label class="check"><input type="checkbox" checked={notify} onChange={(event) => setNotify(event.currentTarget.checked)} />Send a notification to {post.isFree ? "everyone" : "members"} who agreed to news</label>}
        <div class="actions">
          <button class="primary" disabled={busy}>{draft ? "Publish" : "Save"}</button>
          <button type="button" class="quiet" disabled={busy} onClick={() => void save(false)}>{draft ? "Save as a draft" : "Take it down"}</button>
          {!draft && <Link to={`/post/${id}`} class="quiet">See it</Link>}
        </div>
        {message && (message.bad ? <Problem message={message.text} /> : <p role="status">{message.text}</p>)}
      </form>
      {deleting ? (
        <div class="problem"><p>This deletes it for good, for everyone.</p><div class="actions"><button class="primary danger" disabled={busy} onClick={() => void run(async () => { await api(`/admin/posts/${id}`, { method: "DELETE" }); go("/admin/posts"); })}>Delete it</button><button class="quiet" onClick={() => setDeleting(false)}>Keep it</button></div></div>
      ) : <button class="quiet danger" onClick={() => setDeleting(true)}>Delete</button>}
    </>
  );
}
