import { useEffect, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { upgrade } from "./wording";
import { fold, searchWords } from "../../shared/fold";
import type { Episode, Reflection, Reflections } from "../../shared/types";
import { type Line, lineText, reached } from "../../shared/words";
import { api } from "./api";
import { clock, date } from "./format";
import { LookSuggestion } from "./LookPanel";
import { HomeTabs } from "./HomeTabs";
import { OwnTags, ownTags, tagsOn } from "./ownTags";
import { play, player, seek } from "./player";
import { Link } from "./router";
import { me, Store } from "./state";
import { Cover, Empty, Icon, Loading, Problem, useTitle } from "./ui";
import { say } from "./say";

/** Null until loaded. Only the listener who wrote them can ever load them. */
export const reflections = new Store<Reflections | null>(null);

export async function refreshReflections(): Promise<void> {
  reflections.set(me.get()?.ready ? await api<Reflections>("/reflections") : null);
}

/** Hidden from people who can't write reflections yet and have none to read. */
export const showsReflections = (mine: Reflections | null): mine is Reflections => mine !== null && (mine.limit !== 0 || mine.items.length > 0);

/** One reflection: tap its time to hear that moment, or change the words. */
export function Note({ item, about, onPlay, onDone, startOpen = false, spoken = "" }: { item: Reflection; about?: string; onPlay: () => void; onDone?: () => void; startOpen?: boolean; spoken?: string }) {
  const [draft, setDraft] = useState<string | null>(startOpen ? item.message : null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<unknown>) => {
    setError(null);
    return work().then(refreshReflections).then(() => { setDraft(null); setRemoving(false); onDone?.(); }, (problem: Error) => setError(problem.message));
  };
  return (
    <li class="note">
      <button class="moment" aria-label={say`Play from ${clock(item.positionMs / 1000)}`} onClick={onPlay}><Icon name="play" size={16} />{clock(item.positionMs / 1000)}</button>
      <div class="about">
        {about && <p class="meta">{about}</p>}
        {draft === null ? <p class="prose">{item.message || <span class="meta">{say`No words yet`}</span>}</p> : (
          <label>{say`Your reflection`}<textarea rows={3} maxLength={5000} value={draft} onInput={(event) => setDraft(event.currentTarget.value)} /></label>
        )}
        {draft !== null && spoken && !draft.includes(spoken) && <button class="quiet" onClick={() => setDraft(`“${spoken}”\n${draft}`)}>{say`Quote what was said`}</button>}
        <div class="actions">
          {draft === null ? <button class="quiet" onClick={() => setDraft(item.message)}>{item.message ? say`Edit` : say`Write`}</button> : (
            <><button class="primary" onClick={() => run(() => api(`/reflections/${item.id}`, { method: "PUT", body: { message: draft } }))}>{say`Save`}</button><button class="quiet" onClick={() => { setDraft(null); onDone?.(); }}>{say`Later`}</button></>
          )}
          {draft === null && (removing
            ? <><button class="quiet danger" onClick={() => run(() => api(`/reflections/${item.id}`, { method: "DELETE" }))}>{say`Delete for good`}</button><button class="quiet" onClick={() => setRemoving(false)}>{say`Keep`}</button></>
            : <button class="quiet" onClick={() => setRemoving(true)}>{say`Delete`}</button>)}
        </div>
        {draft === null && <OwnTags kind="reflections" id={item.id} />}
        {error && <Problem message={error} />}
      </div>
    </li>
  );
}

/** Sits in the player, with the list folded away until asked for. Saving the moment comes first, so the words can wait and the audio never stops. */
export function PlayerReflections({ episode, lines }: { episode: Episode; lines: Line[] }) {
  const mine = reflections.use();
  const [full, setFull] = useState<{ headline: string; body: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const here = mine?.items.filter((item) => item.episodeId === episode.id).sort((a, b) => a.positionMs - b.positionMs) ?? [];
  if (!mine || (mine.limit === 0 && here.length === 0)) return null;
  const left = mine.limit === null ? null : Math.max(0, mine.limit - mine.written);
  const add = async () => {
    setError(null);
    if (left === 0) return setFull(upgrade.limitReached(mine.limit!));
    try {
      const { id } = await api<{ id: string }>(`/episodes/${episode.id}/reflections`, { method: "POST", body: { positionMs: Math.round(player.get().position * 1000), message: "" } });
      setFresh(id);
      await refreshReflections();
    } catch (problem) {
      setError((problem as Error).message);
    }
  };
  return (
    <section class="player-notes">
      <div class="actions">
        {mine.limit !== 0 && <button class="quiet" onClick={add}><Icon name="bookmark" size={20} />{say`Reflect`}</button>}
        {here.length > 0 && (
          <button class="fold" aria-expanded={open} onClick={() => setOpen(!open)}>{here.length} {here.length === 1 ? "reflection" : "reflections"}<Icon name="down" size={18} /></button>
        )}
      </div>
      {left !== null && left > 0 && left <= 3 && <p class="meta">{left === 1 ? say`1 free reflection left` : say`${left} free reflections left`}</p>}
      {full && <div class="problem calm" role="status"><p><strong>{full.headline}</strong></p><p>{full.body}</p><p><Link to="/upgrade">{upgrade.accept}</Link></p></div>}
      {error && <Problem message={error} />}
      <ul>{(open ? here : here.filter((item) => item.id === fresh)).map((item) => <Note key={item.id} item={item} spoken={lineText(lines[reached(lines, (line) => line[0]![1], item.positionMs)] ?? [])} startOpen={item.id === fresh} onDone={() => setFresh(null)} onPlay={() => seek(item.positionMs / 1000)} />)}</ul>
    </section>
  );
}

/** Plays an episode from the moment a reflection was written about. */
export const playMoment = (item: Reflection): Promise<void> => api<Episode>(`/episodes/${item.episodeId}`).then((episode) => play(episode, { from: item.positionMs / 1000 }));

function download(items: Reflection[]) {
  const words = items.map((item) => `${item.episodeTitle} (${item.showTitle}), at ${clock(item.positionMs / 1000)}, ${date(item.createdAt)}\n${item.message}`).join("\n\n");
  const url = URL.createObjectURL(new Blob([words], { type: "text/plain;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: "my-reflections.txt" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ReflectionsPage() {
  useTitle(say`Your reflections`);
  const mine = reflections.use();
  const tags = ownTags.use();
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = () => void refreshReflections().then(() => setError(null), (problem: Error) => setError(problem.message));
  useEffect(load, []);
  if (error && !mine) return <Problem message={error} retry={load} />;
  if (!mine) return <Loading />;
  const words = searchWords(search);
  const found = mine.items.filter((item) => { const all = fold([item.message, item.episodeTitle, item.showTitle, ...tagsOn(tags, "reflections", item.id)].join(" ")); return words.every((word) => all.includes(word)); });
  // The episode reflected on most recently comes first. Inside it, reflections follow the audio.
  const episodes = new Map<string, Reflection[]>();
  for (const item of found) episodes.set(item.episodeId, [...(episodes.get(item.episodeId) ?? []), item]);
  for (const items of episodes.values()) items.sort((a, b) => a.positionMs - b.positionMs);
  const open = (item: Reflection) => playMoment(item).then(() => setError(null), (problem: Error) => setError(problem.message));
  return (
    <>
      <HomeTabs here="/reflections" />
      <header class="split"><h1>{say`Your reflections`}</h1>{mine.items.length > 0 && <button class="quiet" onClick={() => download(mine.items)}>{say`Download all`}</button>}</header>
      {mine.items.length > 0 && <LookSuggestion reflecting />}
      <p class="meta">{say`Only you see these in ${brand.name}. They aren't shown to the publisher.`}</p>
      {mine.items.length === 0 ? <Empty title={say`No reflections yet`}>{say`Open the player and tap Reflect.`}</Empty> : (
        <>
          <label>{say`Search your reflections`}<input type="search" value={search} onInput={(event) => setSearch(event.currentTarget.value)} /></label>
          {error && <Problem message={error} />}
          {found.length === 0 && <p role="status">{say`Nothing matches that.`}</p>}
          {[...episodes.values()].map((items) => {
            const { episodeId, episodeTitle, showTitle, coverUrl } = items[0]!;
            return (
              <section key={episodeId} class="reflected">
                <header><Cover src={coverUrl} title={showTitle} /><div><h2><Link to={`/episode/${episodeId}`}>{episodeTitle}</Link></h2><p class="meta">{showTitle}</p></div></header>
                <ul>{items.map((item) => <Note key={item.id} item={item} about={date(item.createdAt)} onPlay={() => open(item)} />)}</ul>
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
