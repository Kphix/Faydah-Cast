import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { EpisodeChoice, EpisodeGroup, PeopleFilter, Person, Segment, Tag, Topic } from "../../../shared/types";
import { useApi } from "../state";
import { Loading, Problem } from "../ui";

export const ANYONE: PeopleFilter = { find: "", level: "", activity: "", paying: "", tagId: "", topicId: "", segmentId: "" };
/** Anyone with a level, then each level above the first. */
export const LEVELS: Record<string, string> = { "": "Any level", members: "Members", ...Object.fromEntries(brand.tiers.slice(1).map(({ id, name }) => [id, name])), free: "Free" };
export const ACTIVITY = { "": "Any listening", active: "Listened in the last 30 days", quiet: "Not in the last 30 days", never: "Never listened" } as const;
export const PAYING = { "": "Paying or not", any: "Paying", subscription: "Subscription", once: "One-time purchase", trial: "On a free trial", past: "Paid before, not now", never: "Never paid" } as const;
const SHOWN = 50;

const options = (first: string, items: { id: string; name: string }[]) => [<option key="" value="">{first}</option>, ...items.map(({ id, name }) => <option key={id} value={id}>{name}</option>)];
const choices = (items: Record<string, string>) => Object.entries(items).map(([id, name]) => <option key={id} value={id}>{name}</option>);

/** The filters narrow the list together. */
export function Filters({ filter, onChange, withSegments = true, withPaying = true }: { filter: PeopleFilter; onChange: (filter: PeopleFilter) => void; withSegments?: boolean; withPaying?: boolean }) {
  const tags = useApi<Tag[]>("/admin/tags").data ?? [];
  const topics = useApi<Topic[]>("/topics").data ?? [];
  const segments = useApi<Segment[]>(withSegments ? "/admin/segments" : null).data ?? [];
  const set = (part: Partial<PeopleFilter>) => onChange({ ...filter, ...part });
  return (
    <div class="filters">
      <select aria-label="Level" value={filter.level} onChange={(event) => set({ level: event.currentTarget.value as PeopleFilter["level"] })}>{choices(LEVELS)}</select>
      {withPaying && <select aria-label="Paying" value={filter.paying} onChange={(event) => set({ paying: event.currentTarget.value as PeopleFilter["paying"] })}>{choices(PAYING)}</select>}
      <select aria-label="Listening" value={filter.activity} onChange={(event) => set({ activity: event.currentTarget.value as PeopleFilter["activity"] })}>{choices(ACTIVITY)}</select>
      {tags.length > 0 && <select aria-label="Tag" value={filter.tagId} onChange={(event) => set({ tagId: event.currentTarget.value })}>{options("Any tag", tags)}</select>}
      {topics.length > 0 && <select aria-label="Topic" value={filter.topicId} onChange={(event) => set({ topicId: event.currentTarget.value })}>{options("Any topic", topics)}</select>}
      {segments.length > 0 && <select aria-label="Segment" value={filter.segmentId} onChange={(event) => set({ segmentId: event.currentTarget.value })}>{options("Any segment", segments)}</select>}
    </div>
  );
}

/** Finds people and ticks them. Those already ticked stay ticked when the filters change. */
export function PeoplePicker({ chosen, onChange, canAdd = false }: { chosen: Person[]; onChange: (chosen: Person[]) => void; canAdd?: boolean }) {
  const [filter, setFilter] = useState(ANYONE);
  const { data, error, reload } = useApi<Person[]>(`/admin/people?${new URLSearchParams({ ...filter })}`);
  const has = (person: Person) => chosen.some(({ email }) => email === person.email);
  const typed = filter.find.trim().toLowerCase();
  const newcomer = canAdd && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed) && data !== null && ![...data, ...chosen].some(({ email }) => email === typed);
  const missing = data?.filter((person) => !has(person)) ?? [];
  // Anyone ticked who no longer matches the filters is still listed, so nothing is chosen out of sight.
  const elsewhere = chosen.filter((person) => !data?.some(({ email }) => email === person.email));
  const row = (person: Person) => (
    <label class="check" key={person.email}>
      <input type="checkbox" checked={has(person)} onChange={(event) => onChange(event.currentTarget.checked ? [...chosen, person] : chosen.filter(({ email }) => email !== person.email))} />
      <span>{person.name ?? person.email}{person.name && <span class="meta">{person.email}</span>}</span>
    </label>
  );
  return (
    <>
      <label>Find by name, email or tag<input type="search" autocomplete="off" value={filter.find} onInput={(event) => setFilter({ ...filter, find: event.currentTarget.value })} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} /></label>
      <Filters filter={filter} onChange={setFilter} />
      {newcomer && <p><button type="button" class="quiet" onClick={() => { onChange([...chosen, { id: "", email: typed, name: null }]); setFilter(ANYONE); }}>Add {typed}, who hasn't joined yet</button></p>}
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : (
        <div class="ticks">
          {elsewhere.map(row)}
          {data.slice(0, SHOWN).map(row)}
          {data.length > SHOWN && <p class="meta">and {(data.length - SHOWN).toLocaleString()} more. Use the filters to narrow the list.</p>}
          {data.length === 0 && !newcomer && <p class="meta">Nobody matches.</p>}
        </div>
      )}
      <div class="actions">
        {missing.length > 1 && <button type="button" class="quiet" onClick={() => onChange([...chosen, ...missing])}>Tick all {data!.length.toLocaleString()}</button>}
        {chosen.length > 0 && <button type="button" class="quiet" onClick={() => onChange([])}>Clear all</button>}
        <span class="meta" role="status">{chosen.length.toLocaleString()} chosen</span>
      </div>
    </>
  );
}

const ticked = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((one) => one !== id));

export function EpisodeTicks({ chosen, onChange }: { chosen: string[]; onChange: (chosen: string[]) => void }) {
  const { data, error, reload } = useApi<EpisodeChoice[]>("/admin/episode-choices");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  if (data.length === 0) return <p class="meta">You have no episodes yet.</p>;
  return (
    <div class="ticks">
      {data.map((episode) => (
        <label class="check" key={episode.id}><input type="checkbox" checked={chosen.includes(episode.id)} onChange={(event) => onChange(ticked(chosen, episode.id, event.currentTarget.checked))} /><span>{episode.name}<span class="meta">{episode.showTitle}{episode.isFree && " · already free for everyone"}</span></span></label>
      ))}
    </div>
  );
}

export interface OpensIds { groupIds: string[]; episodeIds: string[] }

export function OpensPicker({ value, onChange }: { value: OpensIds; onChange: (value: OpensIds) => void }) {
  const groups = useApi<EpisodeGroup[]>("/admin/episode-groups").data ?? [];
  return (
    <>
      {groups.length > 0 && (
        <fieldset>
          <legend>Groups of episodes</legend>
          {groups.map((group) => <label class="check" key={group.id}><input type="checkbox" checked={value.groupIds.includes(group.id)} onChange={(event) => onChange({ ...value, groupIds: ticked(value.groupIds, group.id, event.currentTarget.checked) })} /><span>{group.name}<span class="meta">{group.episodeIds.length === 1 ? "1 episode" : `${group.episodeIds.length} episodes`}, and any you add later</span></span></label>)}
        </fieldset>
      )}
      <details open={value.episodeIds.length > 0}><summary>Single episodes{value.episodeIds.length > 0 && ` (${value.episodeIds.length})`}</summary><EpisodeTicks chosen={value.episodeIds} onChange={(episodeIds) => onChange({ ...value, episodeIds })} /></details>
    </>
  );
}

/** The chosen day is the last one, so it ends as that day does here. */
export const endOfDay = (day: string) => (day ? new Date(`${day}T23:59:59`).getTime() : null);
export const dayOf = (time: number | null) => (time === null ? "" : new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 10));
export const peopleCount = (count: number) => (count === 1 ? "1 person" : `${count.toLocaleString()} people`);
