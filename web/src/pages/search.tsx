import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { fold, searchWords } from "../../../shared/fold";
import type { Episode, Reflection } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { allNames, ownTags, tagsOn } from "../ownTags";
import { Note, playMoment, reflections } from "../reflections";
import { EpisodeRow, Problem, Slide, useTitle } from "../ui";
import { say } from "../say";

/** A search box with the listener's own tags under it. While nothing is asked for, it shows what it is wrapped around. */
export function Search({ children, focus = false }: { children?: ComponentChildren; focus?: boolean }) {
  const tags = ownTags.use();
  const mine = reflections.use();
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [found, setFound] = useState<Episode[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const words = searchWords(query);
  const asked = tag !== null || words.length > 0;
  const key = tag === null ? words.join(" ") : `#${tag}`;

  useEffect(() => {
    setError(null);
    if (!asked) return setFound(null);
    let current = true;
    const timer = setTimeout(() => {
      api<Episode[]>(tag === null ? "/search" : "/search/tag", { method: "POST", body: tag === null ? { query } : { name: tag } })
        .then((episodes) => current && setFound(episodes), (problem: Error) => current && setError(problem.message));
    }, tag === null ? 250 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [key]);

  const matches = (item: Reflection) => {
    const own = tagsOn(tags, "reflections", item.id);
    if (tag !== null) return own.includes(tag);
    const all = fold([item.message, item.episodeTitle, item.showTitle, ...own].join(" "));
    return words.every((word) => all.includes(word));
  };
  const notes = asked ? mine?.items.filter(matches) ?? [] : [];
  const names = allNames(tags);
  return (
    <>
      <div class="search" role="search">
        <label>{say`Search`}<input type="search" value={query} maxLength={200} autoFocus={focus} placeholder={say`Title, topic, show or your own tag`} onInput={(event) => { setTag(null); setQuery(event.currentTarget.value); }} /></label>
        {names.length > 0 && (
          <Slide class="chips" label={say`Your tags`}>
            {names.map((name) => <button key={name} type="button" class="chip" aria-pressed={tag === name} onClick={() => { setQuery(""); setTag(tag === name ? null : name); }}>{name}</button>)}
          </Slide>
        )}
      </div>
      {error && <Problem message={error} />}
      {!asked ? children : (
        <>
          {found && found.length > 0 && <section><h2>{say`Episodes`}</h2><ul class="episodes">{found.map((episode) => <EpisodeRow key={episode.id} episode={episode} />)}</ul></section>}
          {notes.length > 0 && <section><h2>{say`Your reflections`}</h2><ul class="found-notes">{notes.map((item) => <Note key={item.id} item={item} about={`${item.episodeTitle} · ${date(item.createdAt)}`} onPlay={() => playMoment(item).catch((problem: Error) => setError(problem.message))} />)}</ul></section>}
          {found && <p class="meta" role="status">{found.length + notes.length === 0 ? say`Nothing matches that. Try fewer words.` : ""}</p>}
        </>
      )}
    </>
  );
}

export function SearchPage() {
  useTitle(say`Search`);
  return <><h1>{say`Search`}</h1><Search focus><p class="meta">{say`Search every episode by its title, description, show or topic.`}</p></Search></>;
}
