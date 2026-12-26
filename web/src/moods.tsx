import type { MoodEpisodes } from "../../shared/types";
import { say } from "./say";
import { Store, useApi } from "./state";
import { EpisodeCard, Slide } from "./ui";
import { moods } from "./wording";

/** What they tapped, until the app closes. It is never sent or saved. */
const mood = new Store<string | null>(null);

/** Says how they are, and gets episodes that suit it. */
export function Moods() {
  const { data } = useApi<MoodEpisodes[]>("/moods");
  const chosen = mood.use();
  if (!data?.length) return null;
  const names = new Map(moods.map(({ id, name }) => [id, name]));
  const now = data.find(({ id }) => id === chosen);
  return (
    <>
      <Slide class="topics moods" label={say`How you are doing`}>
        {data.map(({ id }) => <button key={id} class="quiet" aria-pressed={id === chosen} onClick={() => mood.set(id === chosen ? null : id)}>{names.get(id)}</button>)}
      </Slide>
      {now && (
        <section class="for-mood" aria-live="polite">
          <p class="meta">{say`Chosen because you said: ${names.get(now.id)!}`}</p>
          <ul class="shelf">{now.episodes.map((episode) => <EpisodeCard key={episode.id} episode={episode} />)}</ul>
        </section>
      )}
    </>
  );
}
