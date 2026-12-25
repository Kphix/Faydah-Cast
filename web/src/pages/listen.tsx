import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Episode, LibraryItem, Show } from "../../../shared/types";
import { api } from "../api";
import { date, length } from "../format";
import { goSignIn, Link } from "../router";
import { me, useApi } from "../state";
import { Cover, Empty, EpisodeRow, Loading, PlayButton, Problem, useTitle } from "../ui";

interface Library { history: LibraryItem[]; saved: LibraryItem[] }

export function Home() {
  useTitle();
  const who = me.use();
  const { data, error, reload } = useApi<{ shows: Show[]; latest: Episode[] }>("/home");
  const library = useApi<Library>(who?.ready ? "/library" : null).data;
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const unfinished = library?.history.filter((item) => !item.progress?.finished).slice(0, 3) ?? [];

  return (
    <>
      {who === null && (
        <section class="welcome">
          <h1>{brand.name}</h1>
          <p>{brand.welcome}</p>
          <Link to="/sign-in" class="primary">Start listening</Link>
        </section>
      )}
      {unfinished.length > 0 && (
        <section><h2>Keep listening</h2><ul class="episodes">{unfinished.map((item) => <EpisodeRow key={item.id} episode={item} />)}</ul></section>
      )}
      {data.latest.length === 0
        ? <Empty title="No episodes yet">New episodes will appear here as soon as they're published.</Empty>
        : <section><h2>Latest</h2><ul class="episodes">{data.latest.map((episode) => <EpisodeRow key={episode.id} episode={episode} />)}</ul></section>}
      {data.shows.length > 0 && (
        <section>
          <h2>Shows</h2>
          <ul class="shows">
            {data.shows.map((show) => <li key={show.id}><Link to={`/show/${show.id}`}><Cover src={show.coverUrl} title={show.title} /><span class="name">{show.title}</span></Link></li>)}
          </ul>
        </section>
      )}
    </>
  );
}

export function ShowPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<{ show: Show; episodes: Episode[] }>(`/shows/${id}`);
  useTitle(data?.show.title);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <header class="masthead"><Cover src={data.show.coverUrl} title={data.show.title} /><h1>{data.show.title}</h1></header>
      <p class="prose">{data.show.description}</p>
      {data.episodes.length === 0
        ? <Empty title="No episodes yet">The first one will appear here.</Empty>
        : <ul class="episodes">{data.episodes.map((episode) => <EpisodeRow key={episode.id} episode={episode} showName={false} />)}</ul>}
    </>
  );
}

export function EpisodePage({ id }: { id: string }) {
  const who = me.use();
  const { data: episode, error, reload } = useApi<Episode>(`/episodes/${id}`);
  const library = useApi<Library>(who?.ready ? "/library" : null);
  const [saveError, setSaveError] = useState<string | null>(null);
  useTitle(episode?.title);
  if (error) return <Problem message={error} retry={reload} />;
  if (!episode) return <Loading />;

  const saved = library.data?.saved.some((item) => item.id === id) ?? false;
  const save = async () => {
    if (!who?.ready) return goSignIn();
    setSaveError(null);
    await api(`/saved/${id}`, { method: saved ? "DELETE" : "PUT" }).then(library.reload, (problem: Error) => setSaveError(problem.message));
  };
  return (
    <article>
      <header class="masthead">
        <Cover src={episode.coverUrl} title={episode.showTitle} />
        <div>
          <Link to={`/show/${episode.showId}`} class="show-link">{episode.showTitle}</Link>
          <h1>{episode.title}</h1>
          <p class="meta">{episode.number !== null && `Episode ${episode.number} · `}{date(episode.publishAt)} · {length(episode.durationMs)}</p>
        </div>
      </header>
      <div class="actions">
        <PlayButton episode={episode} large />
        <button class="quiet" aria-pressed={saved} onClick={save}>{saved ? "Saved" : "Save"}</button>
      </div>
      {saveError && <Problem message={saveError} />}
      <p class="prose">{episode.description}</p>
    </article>
  );
}

export function LibraryPage() {
  useTitle("Library");
  const { data, error, reload } = useApi<Library>("/library");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <h1>Library</h1>
      <section>
        <h2>Saved</h2>
        {data.saved.length ? <ul class="episodes">{data.saved.map((item) => <EpisodeRow key={item.id} episode={item} />)}</ul> : <p class="meta">Tap Save on an episode to keep it here.</p>}
      </section>
      <section>
        <h2>Recently played</h2>
        {data.history.length ? <ul class="episodes">{data.history.map((item) => <EpisodeRow key={item.id} episode={item} />)}</ul> : <p class="meta">Episodes you play will show up here.</p>}
      </section>
    </>
  );
}
