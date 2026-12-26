import { useState } from "preact/hooks";
import type { InviteFacts } from "../../../brand/upgrade";
import type { EpisodeStats, Stats } from "../../../shared/types";
import { percent } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";

const INVITES: Record<InviteFacts["kind"], string> = { becomingPaid: "Episode about to become paid", fewLeft: "Few reflections left", newEpisodes: "New members' episodes" };
const RANGES = [7, 30, 90, 365];
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

export function DailyChart({ daily }: { daily: Stats["daily"] }) {
  const busiest = Math.max(...daily.map((day) => day.minutes));
  const most = Math.max(1, busiest);
  return (
    <figure class="daily">
      <figcaption>{busiest === 0 ? "No full minutes heard in this period yet." : `Minutes heard each day. The busiest had ${busiest.toLocaleString()}.`}</figcaption>
      {busiest > 0 && <div class="columns" role="img" aria-label={`Minutes heard each day from ${shortDay(daily[0]!.day)} to ${shortDay(daily.at(-1)!.day)}`}>
        {daily.map((day) => <span key={day.day} title={`${shortDay(day.day)}: ${day.minutes.toLocaleString()} minutes, ${day.plays} plays`} style={{ height: `${(day.minutes / most) * 100}%` }} />)}
      </div>}
      <div class="times"><span>{shortDay(daily[0]!.day)}</span><span>{shortDay(daily.at(-1)!.day)}</span></div>
    </figure>
  );
}

/** Where people stop, from the start of the episode on the left to its end on the right. */
function Stops({ stops }: { stops: number[] }) {
  const most = Math.max(...stops);
  if (most === 0) return <span class="meta">None yet</span>;
  const peak = stops.indexOf(most);
  return (
    <span class="stops" role="img" aria-label={`Most stops are ${peak * 10}% to ${peak * 10 + 10}% of the way through`}>
      {stops.map((count, tenth) => <span key={tenth} title={`${tenth * 10}% to ${tenth * 10 + 10}%: ${count} stopped`} style={{ height: `${(count / most) * 100}%` }} />)}
    </span>
  );
}

function EpisodeTable({ episodes }: { episodes: EpisodeStats[] }) {
  return (
    <div class="scroll">
      <table>
        <thead><tr><th>Episode</th><th>Finished</th><th>Listeners</th><th>Minutes</th><th>Plays</th><th>Replays</th><th>Repeats</th><th>Favourites</th><th>Most bookmarked</th><th>Where people stop</th></tr></thead>
        <tbody>
          {episodes.map((episode) => (
            <tr key={episode.episodeId}>
              <th scope="row"><Link to={`/admin/episode/${episode.episodeId}`}>{episode.title}</Link><span class="meta">{episode.showTitle}</span></th>
              <td>{percent(episode.finishRate)}</td><td>{episode.listeners.toLocaleString()}</td><td>{episode.minutes.toLocaleString()}</td>
              <td>{episode.plays.toLocaleString()}</td><td>{episode.replays.toLocaleString()}</td><td>{episode.repeats.toLocaleString()}</td><td>{episode.favourites.toLocaleString()}</td><td>{episode.topMoment ? `Minute ${episode.topMoment.minute + 1} (${episode.topMoment.listeners})` : "None yet"}</td><td><Stops stops={episode.stops} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StatsPage() {
  useTitle("Listening stats");
  const [days, setDays] = useState(30);
  const { data, error, reload } = useApi<Stats>(`/admin/stats?days=${days}`);
  return (
    <>
      <header class="split">
        <h1>Listening stats</h1>
        <label class="picker">Period<select value={days} onChange={(event) => setDays(Number(event.currentTarget.value))}>{RANGES.map((range) => <option key={range} value={range}>Last {range} days</option>)}</select></label>
      </header>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          <dl class="figures">
            <div><dt>Plays today</dt><dd>{data.playsToday.toLocaleString()}</dd></div>
            <div><dt>Active listeners</dt><dd>{data.activeListeners.toLocaleString()}</dd></div>
            <div><dt>Minutes heard</dt><dd>{data.minutes.toLocaleString()}</dd></div>
            <div><dt>Accounts</dt><dd>{data.accounts.toLocaleString()}</dd></div>
            <div><dt>Agreed to emails</dt><dd>{data.emailContacts.toLocaleString()}</dd></div>
          </dl>
          <DailyChart daily={data.daily} />
          <h2>What people enjoy most</h2>
          {data.episodes.length === 0
            ? <Empty title="Nothing to compare yet">Totals are added up overnight, so an episode appears here the day after its first play.</Empty>
            : <EpisodeTable episodes={data.episodes} />}
          {data.invites.length > 0 && (
            <>
              <h2>Upgrade invitations</h2>
              <div class="scroll"><table>
                <thead><tr><th>Message</th><th>Shown</th><th>Tapped</th><th>Closed</th></tr></thead>
                <tbody>{data.invites.map((row) => <tr key={row.kind}><th scope="row">{INVITES[row.kind]}</th><td>{row.shown.toLocaleString()}</td><td>{row.accepted.toLocaleString()}</td><td>{row.closed.toLocaleString()}</td></tr>)}</tbody>
              </table></div>
            </>
          )}
          <p class="meta">Finished, Listeners and Favourites count everyone so far. Most bookmarked appears once three listeners mark the same minute, and their words stay private. Finished means they reached the end and heard at least half. The rest covers the period you picked, with days running midnight to midnight UTC. Plays today and Favourites are live, and everything else is added up overnight.</p>
        </>
      )}
    </>
  );
}
