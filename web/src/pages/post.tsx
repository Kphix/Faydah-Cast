import { useEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { PostPage as Post } from "../../../shared/types";
import { date } from "../format";
import type { Pdf } from "../pdf";
import { goSignIn, Link } from "../router";
import { PostComments } from "../OwnComments";
import { me, useApi } from "../state";
import { Cover, Loading, Problem, useTitle } from "../ui";

/** Reads a PDF inside the app, because phones can't show one in a page by themselves. */
function Reader({ url, title }: { url: string; title: string }) {
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const failed = (problem: unknown) => {
    console.warn("PDF not shown:", problem);
    setError("This PDF couldn't be shown here. You can download it instead.");
  };
  useEffect(() => {
    let opened: Pdf | null = null;
    let left = false;
    import("../pdf").then(({ openPdf }) => openPdf({ url })).then((ready) => {
      opened = ready;
      if (left) void ready.loadingTask.destroy();
      else setPdf(ready);
    }).catch(failed);
    return () => { left = true; void opened?.loadingTask.destroy(); };
  }, [url]);
  useEffect(() => {
    if (!pdf || !frame.current) return;
    let current = true;
    const box = frame.current;
    // Drawn sharper than the screen needs, so pinching in stays readable.
    import("../pdf").then(({ drawPage }) => drawPage(pdf, page, Math.min(2400, box.clientWidth * Math.max(2, devicePixelRatio))))
      .then((canvas) => { if (current) box.replaceChildren(canvas); }).catch((problem) => { if (current) failed(problem); });
    return () => { current = false; };
  }, [pdf, page]);
  if (error) return <Problem message={error} />;
  const turn = (by: number) => { setPage(page + by); frame.current?.scrollIntoView(); };
  const buttons = pdf && pdf.numPages > 1 && (
    <div class="pages"><button class="quiet" disabled={page === 1} onClick={() => turn(-1)}>Previous</button><span role="status">Page {page} of {pdf.numPages}</span><button class="quiet" disabled={page === pdf.numPages} onClick={() => turn(1)}>Next</button></div>
  );
  return <section aria-label="Reader">{!pdf && <Loading />}<div class="paper" ref={frame} role="img" aria-label={`${title}, page ${page}`} />{buttons}</section>;
}

export function PostPage({ id }: { id: string }) {
  const { data: post, error, reload } = useApi<Post>(`/posts/${id}`);
  const who = me.use();
  const [reading, setReading] = useState(false);
  useTitle(post?.title);
  if (error) return <Problem message={error} retry={reload} />;
  if (!post) return <Loading />;
  const file = `/api/posts/${id}/file`;
  return (
    <article class="narrow">
      <header class="masthead">
        {post.kind === "pdf" && <Cover src={post.coverUrl} title={post.title} class="page" />}
        <div><h1 dir="auto">{post.title}</h1><p class="meta">{post.publishedAt === null ? "Draft" : date(post.publishedAt)}{!post.isFree && " · Members"}</p></div>
      </header>
      {post.body && <p class="prose words" dir="auto">{post.body}</p>}
      {post.locked === "signIn" && <><p>Sign in with your email to open this.</p><div class="actions"><button class="primary" onClick={goSignIn}>Sign in</button></div></>}
      {post.locked === "members" && <p>This is for members.</p>}
      {post.kind === "pdf" && !post.locked && (
        <>
          <div class="actions">
            {!reading && <button class="primary" onClick={() => setReading(true)}>Read</button>}
            <a class="quiet" href={`${file}?download`} download>Download</a>
          </div>
          {reading && <Reader url={file} title={post.title} />}
        </>
      )}
      {who?.ready && !post.locked && post.publishedAt !== null && brand.features.ownNotes && <PostComments id={id} />}
      <p><Link to="/updates">What's new</Link></p>
    </article>
  );
}
