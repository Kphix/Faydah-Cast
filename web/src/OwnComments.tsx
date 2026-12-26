import { useState } from "preact/hooks";
import type { OwnComment } from "../../shared/types";
import { api } from "./api";
import { date } from "./format";
import { useApi } from "./state";
import { Problem } from "./ui";
import { say } from "./say";

/** Asks once more before something goes for good. */
export function Remove({ label, onRemove }: { label: string; onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  return sure
    ? <><button class="quiet danger" onClick={onRemove}>{say`Delete for good`}</button><button class="quiet" onClick={() => setSure(false)}>{say`Keep`}</button></>
    : <button class="quiet" aria-label={label} onClick={() => setSure(true)}>{say`Delete`}</button>;
}

/** What a listener wrote to themselves under something. `path` is where a new one is sent. */
export function OwnComments({ path, comments, reload }: { path: string; comments: OwnComment[]; reload: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (work: Promise<unknown>) => work.then(() => { setError(null); setDraft(null); reload(); }, (problem: Error) => setError(problem.message));
  return (
    <div class="own-comments">
      {comments.length > 0 && (
        <ul>
          {comments.map((item) => (
            <li key={item.id}><p class="prose" dir="auto">{item.message}</p><div class="actions"><span class="meta">{date(item.createdAt)}</span><Remove label={say`Delete comment`} onRemove={() => run(api(`/own-comments/${item.id}`, { method: "DELETE" }))} /></div></li>
          ))}
        </ul>
      )}
      {draft === null ? <button class="quiet" onClick={() => setDraft("")}>{say`Comment to yourself`}</button> : (
        <form onSubmit={(event) => { event.preventDefault(); void run(api(path, { method: "POST", body: { message: draft } })); }}>
          <label>{say`A comment to yourself`}<textarea rows={3} required maxLength={10000} dir="auto" value={draft} onInput={(event) => setDraft(event.currentTarget.value)} /><span class="meta">{say`Only you see this.`}</span></label>
          <div class="actions"><button class="primary">{say`Add comment`}</button><button type="button" class="quiet" onClick={() => setDraft(null)}>{say`Cancel`}</button></div>
        </form>
      )}
      {error && <Problem message={error} />}
    </div>
  );
}

export function PostComments({ id }: { id: string }) {
  const { data, error, reload } = useApi<OwnComment[]>(`/posts/${id}/comments`);
  return error ? <Problem message={error} retry={reload} /> : data && <OwnComments path={`/posts/${id}/comments`} comments={data} reload={reload} />;
}
