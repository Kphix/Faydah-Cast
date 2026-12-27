import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Episode } from "../../../shared/types";
import { DailyBell } from "../DailyReminders";
import { HomeTabs } from "../HomeTabs";
import { invocations, refreshInvocations } from "../invocations";
import { RepeatChoices } from "../RepeatPanel";
import { Link } from "../router";
import { type Repeat, usual } from "../repeat";
import { invocationWords } from "../wording";
import { Empty, EpisodeRow, Loading, Problem, useTitle } from "../ui";
import { say } from "../say";

/** Every track people repeat, grouped by show. */
export function InvocationsPage() {
  useTitle(invocationWords.title);
  const all = invocations.use();
  const [error, setError] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<Repeat | null | undefined>(undefined);
  const load = () => void refreshInvocations().then(() => setError(null), (problem: Error) => setError(problem.message));
  useEffect(load, []);
  if (error && !all) return <Problem message={error} retry={load} />;
  if (!all) return <Loading />;
  const shows = new Map<string, Episode[]>();
  for (const episode of all) shows.set(episode.showId, [...(shows.get(episode.showId) ?? []), episode]);
  return (
    <>
      <HomeTabs here="/invocations" />
      <h1>{invocationWords.title}</h1>
      {all.length === 0 ? <Empty title={say`Nothing here yet`}>{say`New ones will appear here as soon as they're published.`}</Empty> : (
        <>
          <p>{invocationWords.hint}</p>
          {brand.features.dailyReminders && <Link to="/daily?at=reminders" class="drawer onward"><span class="about"><strong>{say`Morning and evening adhkar`}</strong><DailyBell only={["morning", "evening"]} /></span></Link>}
          <RepeatChoices value={repeat} onChange={setRepeat} offerUsual />
          {[...shows.values()].map((episodes) => (
            <section key={episodes[0]!.showId}>
              <h2>{episodes[0]!.showTitle}</h2>
              <ul class="episodes">{episodes.map((episode) => <EpisodeRow key={episode.id} episode={episode} showName={false} picture={episodes.some((each) => each.hasPicture)} repeat={repeat === undefined ? usual(episode) : repeat} />)}</ul>
            </section>
          ))}
        </>
      )}
    </>
  );
}
