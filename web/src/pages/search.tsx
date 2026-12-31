import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { fold, searchWords } from "../../../shared/fold";
import { FoundTools, matchesFor, SearchNote } from "../FindTools";
import { useSearchLog } from "../searchLog";
import { me } from "../state";
import type { Episode, Reflection } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { allNames, ownTags, tagsOn } from "../ownTags";
import { Note, playMoment, reflections } from "../reflections";
import { EpisodeRow, Problem, Slide, useTitle } from "../ui";
import { say } from "../say";

/** A search box with the listener's own tags under it, for episodes and, with `tools`, the tools too. While nothing is asked for, it shows what it is wrapped around. */
export function Search({ children, focus = false, tools = false }: { children?: ComponentChildren; focus?: boolean; tools?: boolean }) {
  const who = me.use();
  const tags = ownTags.use();
  const mine = reflections.use();
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ key: string; episodes: Episode[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const words = searchWords(query);
  const asked = tag !== null || words.length > 0;
  const key = tag === null ? words.join(" ") : `#${tag}`;

  useEffect(() => {
    setError(null);
    if (!asked) return setAnswer(null);
    let current = true;
    const timer = setTimeout(() => {
      api<Episode[]>(tag === null ? "/search" : "/search/tag", { method: "POST", body: tag === null ? { query } : { name: tag } })
        .then((episodes) => current && setAnswer({ key, episodes }), (problem: Error) => current && setError(problem.message));
    }, tag === null ? 250 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [key]);

  const fits = (item: Reflection) => {
    const own = tagsOn(tags, "reflections", item.id);
    if (tag !== null) return own.includes(tag);
    const all = fold([item.message, item.episodeTitle, item.showTitle, ...own].join(" "));
    return words.every((word) => all.includes(word));
  };
  const notes = asked ? mine?.items.filter(fits) ?? [] : [];
  const names = allNames(tags);
  const found = asked ? answer?.episodes ?? null : null;
  const withTools = tools && brand.features.toolSearch && tag === null && words.length > 0;
  const matches = matchesFor(withTools ? query : "", who);
  // Their own tags and reflections are private, so a search that touches one is never counted.
  const isOwn = tag !== null || notes.length > 0 || names.some((name) => words.some((word) => fold(name).includes(word)));
  const best = !withTools || isOwn || answer?.key !== key ? null : matches.tools[0]?.id ?? matches.closed?.id ?? (answer.episodes.length > 0 ? "episode" : "");
  const log = useSearchLog(query, best);
  return (
    <>
      <div class="search" role="search">
        <label>{tools ? say`What are you looking for?` : say`Search`}<input type="search" value={query} maxLength={200} autoFocus={focus} placeholder={tools ? say`Say it in your own words` : say`Title, topic, show or your own tag`} onInput={(event) => { setTag(null); setQuery(event.currentTarget.value); }} /></label>
        {names.length > 0 && (
          <Slide class="chips" label={say`Your tags`}>
            {names.map((name) => <button key={name} type="button" class="chip" aria-pressed={tag === name} onClick={() => { setQuery(""); setTag(tag === name ? null : name); }}>{name}</button>)}
          </Slide>
        )}
      </div>
      {error && <Problem message={error} />}
      {!asked ? children : (
        <>
          {withTools && <FoundTools query={query} matches={matches} others={found && found.length + notes.length} onOpened={log.opened} onWrong={log.wrong} />}
          {found && found.length > 0 && <section onClickCapture={log.opened}><h2>{say`Episodes`}</h2><ul class="episodes">{found.map((episode) => <EpisodeRow key={episode.id} episode={episode} />)}</ul></section>}
          {notes.length > 0 && <section><h2>{say`Your reflections`}</h2><ul class="found-notes">{notes.map((item) => <Note key={item.id} item={item} about={`${item.episodeTitle} · ${date(item.createdAt)}`} onPlay={() => playMoment(item).catch((problem: Error) => setError(problem.message))} />)}</ul></section>}
          {found && !withTools && <p class="meta" role="status">{found.length + notes.length === 0 ? say`Nothing matches that. Try fewer words.` : ""}</p>}
          {withTools && !isOwn && <SearchNote />}
        </>
      )}
    </>
  );
}

export function SearchPage() {
  useTitle(say`Search`);
  return <><h1>{say`Search`}</h1><Search focus tools><p class="meta">{say`Find a tool, or any episode by its title, description, show or topic.`}</p></Search></>;
}
