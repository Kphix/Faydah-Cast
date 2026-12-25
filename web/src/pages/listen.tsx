import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Episode, Home as HomeData, Show } from "../../../shared/types";
import { date, length } from "../format";
import { Journey } from "../Goal";
import { Greeting } from "../Greeting";
import { library, MarkButton, refreshLibrary } from "../library";
import { LibraryTabs } from "./browse";
import { HomeTabs } from "../HomeTabs";
import { AskLink, MessageCard } from "./messages";
import { HomeCard } from "./notifications";
import { OwnTags } from "../ownTags";
import { Search } from "./search";
import { ReminderRow, RemindMe } from "../reminders";
import { usual } from "../repeat";
import { Link } from "../router";
import { me, useApi } from "../state";
import { UpgradeInvite } from "../UpgradeInvite";
import { Cover, Empty, EpisodeRow, Loading, Logo, PlayButton, Problem, useTitle } from "../ui";

const Row = ({ title, episodes }: { title: string; episodes: Episode[] }) =>
  episodes.length === 0 ? null : <section><h2>{title}</h2><ul class="episodes">{episodes.map((episode) => <EpisodeRow key={episode.id} episode={episode} />)}</ul></section>;

export function Home() {
  useTitle();
  const who = me.use();
  const { data, error, reload } = useApi<HomeData>("/home");
  const mine = library.use();
  useEffect(() => { refreshLibrary().catch((problem) => console.warn("Library not refreshed:", problem)); }, [who?.ready]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const due = mine.reminders.filter((item) => item.remindAt <= Date.now());
  const unfinished = mine.history.filter((item) => !item.progress?.finished && !item.isInvocation).slice(0, 3);

  return (
    <>
      {who === null && (
        <section class="welcome">
          <Logo />
          <h1>{brand.name}</h1>
          <p>{brand.welcome}</p>
          <Link to="/sign-in" class="primary">Start listening</Link>
        </section>
      )}
      <HomeTabs here="/" />
      {who && <HomeCard listened={mine.history.length > 0} />}
      {who && brand.features.greetings && <Greeting name={who.name} />}
      {who && <MessageCard />}
      {who && <UpgradeInvite />}
      <Row title="You asked to be reminded" episodes={due} />
      <Row title="Keep listening" episodes={unfinished} />
      <Row title="Opened for you" episodes={mine.opened} />
      <Row title="Recommended for you" episodes={mine.recommended} />
      <Row title="Trending this week" episodes={data.trending} />
      {who?.ready && <Journey />}
      {data.latest.length === 0
        ? <Empty title="No episodes yet">New episodes will appear here as soon as they're published.</Empty>
        : <Row title="Latest" episodes={data.latest} />}
      {data.shows.length > 0 && (
        <section>
          <h2>Shows</h2>
          <ul class="shows">
            {data.shows.map((show) => <li key={show.id}><Link to={`/show/${show.id}`}><Cover src={show.coverUrl} title={show.title} /><span class="name">{show.title}</span></Link></li>)}
          </ul>
        </section>
      )}
      {who && <div class="actions foot">{brand.features.questions && !who.hasReply && <AskLink />}{brand.features.feedback && <Link to="/feedback" class="quiet">Send feedback</Link>}</div>}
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
        : <ul class="episodes">{data.episodes.map((episode) => <EpisodeRow key={episode.id} episode={episode} showName={false} picture={data.episodes.some((each) => each.hasPicture)} />)}</ul>}
    </>
  );
}

export function EpisodePage({ id }: { id: string }) {
  const { data: episode, error, reload } = useApi<Episode>(`/episodes/${id}`);
  const [problem, setProblem] = useState<string | null>(null);
  const who = me.use();
  useTitle(episode?.title);
  if (error) return <Problem message={error} retry={reload} />;
  if (!episode) return <Loading />;
  return (
    <article>
      <header class="masthead">
        <Cover src={episode.coverUrl} title={episode.showTitle} />
        <div>
          <Link to={`/show/${episode.showId}`} class="show-link">{episode.showTitle}</Link>
          <h1>{episode.title}</h1>
          <p class="meta">{episode.number !== null && `Episode ${episode.number} · `}{!episode.isInvocation && `${date(episode.publishAt)} · `}{length(episode.durationMs)}{episode.usualTimes && ` · usually ${episode.usualTimes} times`}</p>
        </div>
      </header>
      <div class="actions">
        <PlayButton episode={episode} large repeat={episode.isInvocation ? usual(episode) : undefined} />
        <MarkButton list="favourites" episode={episode} onProblem={setProblem} />
        <MarkButton list="saved" episode={episode} onProblem={setProblem} />
        {brand.features.reminders && <RemindMe episode={episode} />}
      </div>
      {problem && <Problem message={problem} />}
      {who?.ready && <OwnTags kind="episodes" id={episode.id} />}
      <p class="prose">{episode.description}</p>
    </article>
  );
}

function Shelf({ title, episodes, empty }: { title: string; episodes: Episode[]; empty: string }) {
  return (
    <section>
      <h2>{title}</h2>
      {episodes.length ? <ul class="episodes">{episodes.map((item) => <EpisodeRow key={item.id} episode={item} />)}</ul> : <p class="meta">{empty}</p>}
    </section>
  );
}

export function LibraryPage() {
  useTitle("Library");
  const mine = library.use();
  const [state, setState] = useState<{ loaded: boolean; error: string | null }>({ loaded: false, error: null });
  const load = () => void refreshLibrary().then(() => setState({ loaded: true, error: null }), (problem: Error) => setState({ loaded: false, error: problem.message }));
  useEffect(load, []);
  if (state.error) return <Problem message={state.error} retry={load} />;
  if (!state.loaded) return <Loading />;
  return (
    <>
      <h1>Library</h1>
      <LibraryTabs here="mine" />
      <Search>
        <Shelf title="Last listened" episodes={mine.history} empty="Episodes you play will show up here." />
        <Shelf title="Favourites" episodes={mine.favourites} empty="Tap Favourite on an episode you love to keep it here." />
        <Shelf title="Saved for later" episodes={mine.saved} empty="Tap Save for later on an episode to keep it here." />
        {brand.features.reminders && (
          <section>
            <h2>Reminders</h2>
            {mine.reminders.length
              ? <ul class="episodes">{mine.reminders.map((item) => <ReminderRow key={item.id} reminder={item} />)}</ul>
              : <p class="meta">Tap Remind me on an episode to choose a time.</p>}
          </section>
        )}
      </Search>
    </>
  );
}
