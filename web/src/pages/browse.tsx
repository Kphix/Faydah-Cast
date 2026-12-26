import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Episode, Post, Show, Shelves } from "../../../shared/types";
import { date } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Cover, Empty, EpisodeRow, Loading, Problem, Slide, useTitle } from "../ui";
import { say } from "../say";

const PARTS = { shows: say`Shows`, audiobooks: say`Audiobooks`, books: say`Books`, notes: say`Notes`, answers: say`Questions` };
type Part = keyof typeof PARTS;
const POSTS = { books: "pdf", notes: "note", answers: "answer" } as const;

const inPart = ({ shows, posts }: Shelves, part: Part): (Show | Post)[] =>
  part === "shows" ? shows.filter((show) => !show.isAudiobook) : part === "audiobooks" ? shows.filter((show) => show.isAudiobook) : posts.filter(({ kind }) => kind === POSTS[part]);

/** The parts of the Library. One with nothing in it has no tab. */
export function LibraryTabs({ here }: { here: "mine" | "my-notes" | Part }) {
  const { data } = useApi<Shelves>("/browse");
  const parts = (Object.keys(PARTS) as Part[]).filter((part) => part === here || (data && inPart(data, part).length > 0));
  if (parts.length === 0 && !brand.features.ownNotes) return null;
  return (
    <Slide class="chips" role="navigation" label={say`Library`}>
      <Link to="/library" class="chip" aria-current={here === "mine" ? "page" : undefined}>{say`Yours`}</Link>
      {brand.features.ownNotes && <Link to="/library/my-notes" class="chip" aria-current={here === "my-notes" ? "page" : undefined}>{say`My notes`}</Link>}
      {parts.map((part) => <Link key={part} to={`/library/${part}`} class="chip" aria-current={part === here ? "page" : undefined}>{PARTS[part]}</Link>)}
    </Slide>
  );
}

/** A show that opens to its episodes. They are fetched the first time. */
function Drawer({ show }: { show: Show }) {
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi<{ episodes: Episode[] }>(open ? `/shows/${show.id}` : null);
  return (
    <details class="drawer" onToggle={(event) => { if (event.currentTarget.open) setOpen(true); }}>
      <summary><Cover src={show.coverUrl} title={show.title} /><span class="name">{show.title}</span></summary>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.episodes.length === 0 ? <p class="meta">{say`Nothing here yet.`}</p>
        : <ul class="episodes">{data.episodes.map((episode) => <EpisodeRow key={episode.id} episode={episode} showName={false} />)}</ul>}
    </details>
  );
}

export function BrowsePage({ part }: { part: Part }) {
  useTitle(PARTS[part]);
  const { data, error, reload } = useApi<Shelves>("/browse");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const things = inPart(data, part);
  return (
    <>
      <h1>{PARTS[part]}</h1>
      <LibraryTabs here={part} />
      {things.length === 0 ? <Empty title={say`Nothing here yet`}>{say`Look again soon.`}</Empty>
        : part === "books" ? <ul class="shows books">{(things as Post[]).map((book) => <li key={book.id}><Link to={`/post/${book.id}`}><Cover src={book.coverUrl} title={book.title} class="page" /><span class="name">{book.title}</span></Link>{!book.isFree && <p class="meta">{say`Members`}</p>}</li>)}</ul>
        : part === "notes" || part === "answers" ? <ul class="episodes">{(things as Post[]).map((note) => <li class="episode" key={note.id}><div class="about"><Link to={`/post/${note.id}`} class="name">{note.title}</Link><p class="meta">{date(note.publishedAt!)}{!note.isFree && say` · Members`}</p></div></li>)}</ul>
        : (things as Show[]).map((show) => <Drawer key={show.id} show={show} />)}
    </>
  );
}
