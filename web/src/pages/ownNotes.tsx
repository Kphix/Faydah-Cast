import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { fold, searchWords } from "../../../shared/fold";
import type { OwnNote } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { OwnComments, Remove } from "../OwnComments";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";
import { LibraryTabs } from "./browse";
import { say } from "../say";

type Run = (work: () => Promise<unknown>) => Promise<boolean>;

function Note({ note, run, reload }: { note: OwnNote; run: Run; reload: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const path = `/own-notes/${note.id}`;
  return (
    <li class="own-note">
      <p class="meta">{date(note.createdAt)}</p>
      {draft === null ? <p class="prose" dir="auto">{note.message}</p> : (
        <form onSubmit={async (event) => { event.preventDefault(); if (await run(() => api(path, { method: "PUT", body: { message: draft } }))) setDraft(null); }}>
          <label>{say`Your note`}<textarea rows={5} required maxLength={10000} dir="auto" value={draft} onInput={(event) => setDraft(event.currentTarget.value)} /></label>
          <div class="actions"><button class="primary">{say`Save`}</button><button type="button" class="quiet" onClick={() => setDraft(null)}>{say`Cancel`}</button></div>
        </form>
      )}
      {draft === null && <div class="actions"><button class="quiet" onClick={() => setDraft(note.message)}>{say`Edit`}</button><Remove label={say`Delete note`} onRemove={() => run(() => api(path, { method: "DELETE" }))} /></div>}
      <OwnComments path={`${path}/comments`} comments={note.comments} reload={reload} />
    </li>
  );
}

export function OwnNotesPage() {
  useTitle(say`My notes`);
  const { data, error, reload } = useApi<OwnNote[]>("/own-notes");
  const [fresh, setFresh] = useState("");
  const [search, setSearch] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const run: Run = (work) => work().then(() => { setProblem(null); reload(); return true; }, (failure: Error) => { setProblem(failure.message); return false; });
  const words = searchWords(search);
  const found = data.filter((note) => { const all = fold([note.message, ...note.comments.map(({ message }) => message)].join(" ")); return words.every((word) => all.includes(word)); });
  return (
    <>
      <h1>{say`My notes`}</h1>
      <LibraryTabs here="my-notes" />
      <p class="meta">{say`Only you see these in ${brand.name}. They aren't shown to the publisher.`}</p>
      <form onSubmit={async (event) => { event.preventDefault(); if (await run(() => api("/own-notes", { method: "POST", body: { message: fresh } }))) setFresh(""); }}>
        <label>{say`New note`}<textarea rows={4} required maxLength={10000} dir="auto" value={fresh} onInput={(event) => setFresh(event.currentTarget.value)} /></label>
        <button class="primary">{say`Save note`}</button>
      </form>
      {problem && <Problem message={problem} />}
      {data.length === 0 ? <Empty title={say`No notes yet`}>{say`Write anything you want to keep.`}</Empty> : (
        <>
          {data.length > 5 && <label>{say`Search your notes`}<input type="search" value={search} onInput={(event) => setSearch(event.currentTarget.value)} /></label>}
          {found.length === 0 && <p role="status">{say`Nothing matches that.`}</p>}
          <ul>{found.map((note) => <Note key={note.id} note={note} run={run} reload={reload} />)}</ul>
        </>
      )}
    </>
  );
}
