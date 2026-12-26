import type { AdminShowWithEpisodes, Dashboard, Stats } from "../../../shared/types";
import { percent } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Loading, Problem, useTitle } from "../ui";
import { ShowDrawers } from "./admin";
import { NewForYou } from "./messages";
import { DailyChart } from "./stats";

export function DashboardPage() {
  useTitle("Dashboard");
  const people = useApi<Dashboard>("/admin/dashboard");
  const stats = useApi<Stats>("/admin/stats?days=30");
  const shows = useApi<AdminShowWithEpisodes[]>("/admin/shows");
  const error = people.error ?? stats.error ?? shows.error;
  if (error) return <Problem message={error} retry={() => { people.reload(); stats.reload(); shows.reload(); }} />;
  if (!people.data || !stats.data || !shows.data) return <Loading />;
  const { accounts, newThisWeek, withAccess, reachable, feedbackThisWeek, drafts, chapters } = people.data;
  const { playsToday, minutes, activeListeners, daily, episodes } = stats.data;
  const figure = (label: string, value: number) => <div><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>;
  return (
    <>
      <h1>Dashboard</h1>
      <p class="meta">Only you can open this area.</p>
      <div class="actions"><Link to="/admin/episodes/new" class="primary">Add an episode</Link><Link to="/admin/shows" class="quiet">Shows</Link><Link to="/admin/posts" class="quiet">Share something</Link></div>
      <NewForYou />
      {drafts.length > 0 && (
        <>
          <h2>Titles and posts to check</h2>
          <ul class="episodes">
            {drafts.map(({ id, title }) => <li class="episode" key={id}><div class="about"><Link to={`/admin/draft/${id}`} class="name">{title}</Link><p class="meta">The AI's draft is ready</p></div></li>)}
          </ul>
        </>
      )}
      {chapters.length > 0 && (
        <>
          <h2>Chapters to check</h2>
          <ul class="episodes">
            {chapters.map(({ id, title }) => <li class="episode" key={id}><div class="about"><Link to={`/admin/chapters/${id}`} class="name">{title}</Link><p class="meta">Listeners don't see them yet</p></div></li>)}
          </ul>
        </>
      )}
      {shows.data.length > 0 && <><h2>Your shows and episodes</h2><ShowDrawers shows={shows.data} /></>}
      <h2>Listening</h2>
      <dl class="figures">{figure("Plays today", playsToday)}{figure("Listeners, 30 days", activeListeners)}{figure("Minutes, 30 days", minutes)}</dl>
      <DailyChart daily={daily} />
      {episodes.length > 0 && (
        <>
          <h2>Finished most</h2>
          <ul class="episodes">
            {episodes.slice(0, 3).map((episode) => (
              <li class="episode" key={episode.episodeId}><div class="about"><Link to={`/admin/episode/${episode.episodeId}`} class="name">{episode.title}</Link><p class="meta">{percent(episode.finishRate)} finished · {episode.minutes.toLocaleString()} minutes heard</p></div></li>
            ))}
          </ul>
        </>
      )}
      <div class="actions"><Link to="/admin/stats" class="quiet">See all stats</Link></div>
      <h2>People</h2>
      <dl class="figures">{figure("Signed up", accounts)}{figure("New this week", newThisWeek)}{figure("Members", withAccess)}{figure("Notifications on", reachable)}{figure("Feedback this week", feedbackThisWeek)}</dl>
      <div class="actions">
        <Link to="/admin/notifications" class="quiet">Send a notification</Link>
        <Link to="/admin/access/new" class="quiet">Give access</Link>
        <Link to="/admin/payments" class="quiet">Payments</Link>
        <Link to="/admin/messages" class="quiet">Messages</Link>
        <Link to="/admin/voice" class="quiet">Voice messages</Link>
        <Link to="/admin/feedback" class="quiet">Read feedback</Link>
      </div>
      <h2>Your audio</h2>
      <div class="actions">
        <Link to="/admin/shows" class="quiet">All shows and episodes</Link>
        <Link to="/admin/topics" class="quiet">Topics</Link>
      </div>
    </>
  );
}
