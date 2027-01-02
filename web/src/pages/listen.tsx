import { type ComponentChildren, Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { KidsCard } from "../KidsCode";
import { share, welcome } from "../wording";
import { homeLayout, type HomePart } from "../../../shared/home";
import type { Episode, Home as HomeData, Offers, Show } from "../../../shared/types";
import { date, lastFreeDay, length } from "../format";
import { Journey } from "../Goal";
import { Greeting } from "../Greeting";
import { library, MarkButton, refreshLibrary } from "../library";
import { ComeBackCard } from "../leaving";
import { Moods } from "../moods";
import { homeParts } from "./arrange";
import { LibraryTabs } from "./browse";
import { HijriCard } from "../HijriCard";
import { HomeTabs } from "../HomeTabs";
import { AskLink, MessageCard } from "./messages";
import { HomeCard } from "./notifications";
import { OwnTags } from "../ownTags";
import { LiveCard } from "./live";
import { Search } from "./search";
import { play, refreshProgress, wanted } from "../player";
import { isDue, ReminderRow, TimeButton } from "../reminders";
import { usual } from "../repeat";
import { goSignIn, Link } from "../router";
import { startStorm } from "../scene";
import { ShareButton } from "../Share";
import { me, useApi } from "../state";
import { BuyShow, Locked } from "../shop";
import { tourComesFirst } from "../Tour";
import { UpgradeInvite } from "../UpgradeInvite";
import { Weekly } from "../Weekly";
import { Cover, Empty, EpisodeCard, EpisodeRow, Icon, LastListened, Loading, PlayButton, Problem, useTitle } from "../ui";
import { ReadWords } from "../words";
import { ReadChapters } from "../chapters";
import { ChaptersCard } from "../admin/chapters";
import { DraftCard } from "../admin/draft";
import { TranscriptCard } from "../admin/transcript";
import { say } from "../say";

const Row = ({ title, episodes, ranked = false }: { title: string; episodes: Episode[]; ranked?: boolean }) =>
  episodes.length === 0 ? null : <section><h2>{title}</h2><ul class="episodes">{episodes.map((episode, i) => <EpisodeRow key={episode.id} episode={episode} rank={ranked ? i + 1 : undefined} />)}</ul></section>;

const Cards = ({ title, episodes, small = false }: { title: string; episodes: Episode[]; small?: boolean }) =>
  episodes.length === 0 ? null : <section><h2>{title}</h2><ul class={small ? "shelf small" : "shelf"}>{episodes.map((episode) => <EpisodeCard key={episode.id} episode={episode} />)}</ul></section>;

export function Home() {
  useTitle();
  const who = me.use();
  const { data, error, reload } = useApi<HomeData>("/home");
  const mine = library.use();
  useEffect(() => { refreshLibrary().catch((problem) => console.warn("Library not refreshed:", problem)); }, [who?.ready]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const due = mine.reminders.filter(isDue);
  const next = mine.reminders.find((item) => item.remindAt > Date.now());
  const unfinished = mine.history.filter((item) => !item.progress?.finished && !item.isInvocation).slice(0, 3);

  const { order: all, hidden } = who?.home ?? homeLayout(null);
  const order = all.filter((part) => !hidden.includes(part));
  const firstToHear = order.find((part) => part !== "hijri" && part !== "kids");
  const parts: Record<HomePart, ComponentChildren> = {
    hijri: brand.features.hijri && <HijriCard />,
    keep: <>{unfinished[0] && <section><h2>{homeParts.keep}</h2><LastListened episode={unfinished[0]} /></section>}<Cards title={say`Also started`} episodes={unfinished.slice(1)} /></>,
    kids: <KidsCard />,
    opened: <Cards title={homeParts.opened} episodes={mine.opened} />,
    recommended: <Cards title={homeParts.recommended} episodes={mine.recommended} />,
    trending: <Row title={homeParts.trending} episodes={data.trending} ranked />,
    journey: who?.ready && <Journey />,
    latest: data.latest.length === 0
      ? <Empty title={say`No episodes yet`}>{say`New episodes will appear here as soon as they're published.`}</Empty>
      : <Cards title={homeParts.latest} episodes={data.latest} />,
    shows: data.shows.length > 0 && (
      <section>
        <h2>{homeParts.shows}</h2>
        <ul class="shelf">
          {data.shows.map((show) => <li class="card" key={show.id}><Link to={`/show/${show.id}`}><Cover src={show.coverUrl} title={show.title} /><span class="name">{show.title}</span></Link></li>)}
        </ul>
      </section>
    ),
  };

  return (
    <>
      <HomeTabs here="/" />
      {who === null && (
        <section class="welcome">
          <h1>{brand.name}</h1>
          <p>{welcome}</p>
          <Link to="/sign-in" class="primary">{say`Start listening`}</Link>
        </section>
      )}
      {who && brand.features.greetings && <Greeting name={who.name} />}
      <LiveCard />
      {who?.ready && <Moods />}
      {who && <MessageCard />}
      {who && <ComeBackCard />}
      {who?.ready && !who.comeBack && !tourComesFirst() && <Weekly />}
      {who && !tourComesFirst() && <UpgradeInvite />}
      <Row title={say`You asked to be reminded`} episodes={due} />
      {next && <section><h2>{say`Next on your listening plan`}</h2><ul class="episodes"><ReminderRow reminder={next} /></ul></section>}
      {order.map((part) => <Fragment key={part}>{parts[part]}{part === firstToHear && who && <HomeCard listened={mine.history.length > 0} />}</Fragment>)}
      {who && <div class="actions foot">{brand.features.questions && !who.hasReply && <AskLink />}{brand.features.feedback && <Link to="/feedback" class="quiet">{say`Send feedback`}</Link>}<Link to="/arrange" class="quiet">{say`Arrange this page`}</Link></div>}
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
      <BuyShow id={id} />
      {data.episodes.length === 0
        ? <Empty title={say`No episodes yet`}>{say`The first one will appear here.`}</Empty>
        : <ul class="episodes">{data.episodes.map((episode) => <EpisodeRow key={episode.id} episode={episode} showName={false} picture={data.episodes.some((each) => each.hasPicture)} />)}</ul>}
    </>
  );
}

export function EpisodePage({ id }: { id: string }) {
  const { data: episode, error, reload } = useApi<Episode>(`/episodes/${id}`);
  const [problem, setProblem] = useState<string | null>(null);
  const who = me.use();
  // Only a members' episode can be locked, and only for someone who isn't a member.
  const { data: shop } = useApi<Offers>(episode && !episode.isFree && who?.ready && !who.paying ? `/offers?episode=${id}` : null);
  const isLocked = shop?.open === false;
  const asked = wanted.use();
  useTitle(episode?.title);
  // Members' episodes have the desert behind them.
  useEffect(() => (episode && !episode.isFree ? startStorm() : undefined), [episode]);
  useEffect(() => {
    if (asked !== id || !episode || !who?.ready) return;
    wanted.set(null);
    // Their place comes first, so it carries on from where they stopped. If the phone won't start sound by itself, the Play button is here.
    void refreshProgress().catch(() => {}).then(() => play(episode, { repeat: episode.isInvocation ? usual(episode) : undefined }));
  }, [asked, episode, who?.ready]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!episode) return <Loading />;
  return (
    <article>
      <header class="masthead">
        <Cover src={episode.coverUrl} title={episode.showTitle} isDunes={!episode.isFree} />
        <div>
          <Link to={`/show/${episode.showId}`} class="show-link">{episode.showTitle}</Link>
          <h1>{episode.title}</h1>
          <p class="meta">{episode.number !== null && say`Episode ${episode.number} · `}{!episode.isInvocation && `${date(episode.publishAt)} · `}{length(episode.durationMs)}{episode.usualTimes && say` · usually ${episode.usualTimes} times`}{!episode.isFree && say` · Members`}</p>
        </div>
      </header>
      {episode.paidFrom !== null && !who?.paying && <p class="until">{say`Free until ${lastFreeDay(episode.paidFrom)}. After that, it's for members.`}</p>}
      {isLocked ? <Locked offers={shop!.offers} /> : <PlayButton episode={episode} large repeat={episode.isInvocation ? usual(episode) : undefined} />}
      <div class="quick">
        <MarkButton list="favourites" episode={episode} onProblem={setProblem} />
        <MarkButton list="saved" episode={episode} onProblem={setProblem} />
        <TimeButton episode={episode} large />
        <ShareButton episode={episode} onProblem={setProblem} />
      </div>
      {problem && <Problem message={problem} />}
      {who?.ready && <OwnTags kind="episodes" id={episode.id} />}
      {episode.summary && <p class="summary">{episode.summary}</p>}
      <p class="prose">{episode.description}</p>
      {episode.hasChapters && who?.ready && !isLocked && <ReadChapters episode={episode} onPlay={(from) => void play(episode, { from })} />}
      {episode.hasWords && who?.ready && !isLocked && <ReadWords episode={episode} onPlay={(from) => void play(episode, { from })} />}
      {who?.isAdmin && !episode.hasWords && <TranscriptCard key={episode.audioVersion} id={episode.id} />}
      {who?.isAdmin && !episode.hasChapters && <ChaptersCard key={`chapters-${episode.audioVersion}`} id={episode.id} nudge />}
      {who?.isAdmin && <DraftCard key={`draft-${episode.audioVersion}`} id={episode.id} untilUsed />}
      {who === null && (
        <section class="offer">
          <h2>{share.welcome.title}</h2>
          <p>{share.welcome.about}</p>
          {!episode.isFree && <p>{share.welcome.members}</p>}
          <ul class="points">{share.welcome.points.map((point) => <li key={point}><Icon name="check" size={20} />{point}</li>)}</ul>
          <div class="actions"><button class="primary" onClick={goSignIn}>{share.welcome.join}</button><Link to="/" class="quiet">{share.welcome.more}</Link></div>
        </section>
      )}
    </article>
  );
}

export function LibraryPage() {
  useTitle(say`Library`);
  const mine = library.use();
  const [state, setState] = useState<{ loaded: boolean; error: string | null }>({ loaded: false, error: null });
  const load = () => void refreshLibrary().then(() => setState({ loaded: true, error: null }), (problem: Error) => setState({ loaded: false, error: problem.message }));
  useEffect(load, []);
  if (state.error) return <Problem message={state.error} retry={load} />;
  if (!state.loaded) return <Loading />;
  return (
    <>
      <h1>{say`Library`}</h1>
      <LibraryTabs here="mine" />
      <Search>
        <Cards title={say`Last listened`} episodes={mine.history} small />
        <Cards title={say`Favourites`} episodes={mine.favourites} small />
        <Cards title={say`Saved for later`} episodes={mine.saved} small />
        {mine.reminders.length > 0 && <section><h2>{say`Your listening plan`}</h2><ul class="episodes">{mine.reminders.map((item) => <ReminderRow key={item.id} reminder={item} />)}</ul></section>}
        {/* One hint for whatever is still empty, rather than a heading over each gap. */}
        {!(mine.favourites.length && mine.saved.length) && <p class="meta foot">{say`Tap Favourite or Save for later on an episode to keep it here.`}{mine.history.length === 0 && ` ${say`Episodes you play show up here too.`}`}</p>}
      </Search>
    </>
  );
}
