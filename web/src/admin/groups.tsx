import { useEffect, useState } from "preact/hooks";
import type { EpisodeGroup, PeopleFilter, Person, Segment, Tag, Topic } from "../../../shared/types";
import { api } from "../api";
import { go, Link } from "../router";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";
import { howLong, whatOpens } from "./access";
import { ACTIVITY, ANYONE, dayOf, endOfDay, EpisodeTicks, Filters, LEVELS, OpensPicker, peopleCount, PeoplePicker } from "./pick";

/** People, tags and segments are three ways of looking at the same members. */
export function MemberViews({ here }: { here: "members" | "tags" | "segments" }) {
  return <div class="chips views">{(["members", "tags", "segments"] as const).map((view) => <Link key={view} to={`/admin/${view}`} class="chip" aria-current={view === here ? "page" : undefined}>{{ members: "People", tags: "Tags", segments: "Segments" }[view]}</Link>)}</div>;
}

/** Saving, deleting and showing what went wrong, the same for each kind. */
function useSaving(back: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>, leave = true) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      if (leave) go(back);
    } catch (failure) {
      setProblem((failure as Error).message);
    }
    setBusy(false);
  };
  return { busy, problem, run };
}

function Delete({ warning, onDelete, busy }: { warning: string; onDelete: () => void; busy: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" class="quiet danger" onClick={() => setAsking(true)}>Delete</button>;
  return <div class="problem"><p>{warning}</p><div class="actions"><button type="button" class="primary danger" disabled={busy} onClick={onDelete}>Delete it</button><button type="button" class="quiet" onClick={() => setAsking(false)}>Keep it</button></div></div>;
}

const isNew = (id: string) => id === "new";

export function GroupsPage() {
  useTitle("Groups of episodes");
  const { data, error, reload } = useApi<EpisodeGroup[]>("/admin/episode-groups");
  return (
    <>
      <p><Link to="/admin/access">Access</Link></p>
      <h1>Groups of episodes</h1>
      <p>Put episodes together so you can open them for people in one go.</p>
      <div class="actions"><Link to="/admin/groups/new" class="primary">New group</Link></div>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.length === 0 ? <Empty title="No groups yet">For example, a course or a Ramadan series.</Empty>
        : <ul class="episodes">{data.map((group) => <li class="episode" key={group.id}><div class="about"><Link to={`/admin/groups/${group.id}`} class="name">{group.name}</Link><p class="meta">{group.episodeIds.length === 1 ? "1 episode" : `${group.episodeIds.length} episodes`}</p></div></li>)}</ul>}
    </>
  );
}

export function GroupPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<EpisodeGroup[]>("/admin/episode-groups");
  const [form, setForm] = useState<{ name: string; episodeIds: string[] } | null>(null);
  const { busy, problem, run } = useSaving("/admin/groups");
  const [newId] = useState(() => crypto.randomUUID());
  const old = data?.find((group) => group.id === id);
  useEffect(() => { if (data && (old || isNew(id))) setForm({ name: old?.name ?? "", episodeIds: old?.episodeIds ?? [] }); }, [data]);
  useTitle(old?.name ?? "New group");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!form) return old || isNew(id) ? <Loading /> : <Empty title="That group isn't here any more">Go back to <Link to="/admin/groups">groups</Link>.</Empty>;
  return (
    <form class="narrow" onSubmit={(event) => { event.preventDefault(); void run(() => api(`/admin/episode-groups/${old?.id ?? newId}`, { method: "PUT", body: form })); }}>
      <p><Link to="/admin/groups">Groups of episodes</Link></p>
      <h1>{old ? "Edit group" : "New group"}</h1>
      <label>Name<input required maxLength={40} value={form.name} onInput={(event) => setForm({ ...form, name: event.currentTarget.value })} /></label>
      <fieldset><legend>Episodes</legend><EpisodeTicks chosen={form.episodeIds} onChange={(episodeIds) => setForm({ ...form, episodeIds })} /></fieldset>
      {old && <p class="meta">Changes apply straight away to everyone this group is open for.</p>}
      <div class="actions"><button class="primary" disabled={busy}>Save</button>{old && <Delete busy={busy} warning="Its episodes stay, but people who could only play them through this group will lose them." onDelete={() => run(() => api(`/admin/episode-groups/${id}`, { method: "DELETE" }))} />}</div>
      {problem && <Problem message={problem} />}
    </form>
  );
}

export function TagsPage() {
  useTitle("Tags");
  const { data, error, reload } = useApi<Tag[]>("/admin/tags");
  return (
    <>
      <h1>Members</h1>
      <MemberViews here="tags" />
      <p>Labels you put on people. Only you see them. A tag can also open episodes for everyone who has it.</p>
      <div class="actions"><Link to="/admin/tags/new" class="primary">New tag</Link></div>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.length === 0 ? <Empty title="No tags yet">For example, students, volunteers or family.</Empty>
        : <ul class="episodes">{data.map((tag) => <li class="episode" key={tag.id}><div class="about"><Link to={`/admin/tags/${tag.id}`} class="name">{tag.name}</Link><p class="meta">{peopleCount(tag.people)}{tag.groups.length + tag.episodes.length > 0 && ` · opens ${whatOpens({ ...tag, tier: null })}, ${howLong(tag.expiresAt)}`}</p></div></li>)}</ul>}
    </>
  );
}

export function TagPage({ id }: { id: string }) {
  const tags = useApi<Tag[]>("/admin/tags");
  const had = useApi<Person[]>(isNew(id) ? null : `/admin/people?tagId=${id}`);
  const [form, setForm] = useState<{ name: string; groupIds: string[]; episodeIds: string[]; until: string } | null>(null);
  const [people, setPeople] = useState<Person[] | null>(isNew(id) ? [] : null);
  const [checking, setChecking] = useState(false);
  const { busy, problem, run } = useSaving("/admin/tags");
  const [newId] = useState(() => crypto.randomUUID());
  const old = tags.data?.find((tag) => tag.id === id);
  useEffect(() => { if (tags.data && (old || isNew(id))) setForm({ name: old?.name ?? "", groupIds: old?.groups.map((one) => one.id) ?? [], episodeIds: old?.episodes.map((one) => one.id) ?? [], until: dayOf(old?.expiresAt ?? null) }); }, [tags.data]);
  useEffect(() => { if (had.data) setPeople(had.data); }, [had.data]);
  useTitle(old?.name ?? "New tag");
  const failed = tags.error ?? had.error;
  if (failed) return <Problem message={failed} retry={() => { tags.reload(); had.reload(); }} />;
  if (tags.data && !old && !isNew(id)) return <Empty title="That tag isn't here any more">Go back to <Link to="/admin/tags">tags</Link>.</Empty>;
  if (!form || !people) return <Loading />;
  const opening = form.groupIds.length + form.episodeIds.length > 0;
  const save = () => run(async () => {
    const tagId = old?.id ?? newId;
    const { name, groupIds, episodeIds, until } = form;
    // An end date that wasn't touched is sent back exactly as it was.
    const expiresAt = old && until === dayOf(old.expiresAt) ? old.expiresAt : endOfDay(until);
    await api(`/admin/tags/${tagId}`, { method: "PUT", body: { name, groupIds, episodeIds, expiresAt } });
    const before = had.data ?? [];
    const change = (list: Person[], on: boolean) => (list.length ? api(`/admin/tags/${tagId}/people`, { method: "POST", body: { userIds: list.map((one) => one.id), on } }) : null);
    await change(people.filter((one) => !before.some((other) => other.id === one.id)), true);
    await change(before.filter((one) => !people.some((other) => other.id === one.id)), false);
  });
  if (checking) {
    return (
      <div class="narrow">
        <h1>Save {form.name}?</h1>
        <p>It will be on {peopleCount(people.length)}{people.length > 0 && `: ${people.slice(0, 20).map(({ name, email }) => name ?? email).join(", ")}${people.length > 20 ? ` and ${people.length - 20} more` : ""}`}.</p>
        <p>{opening ? `It opens ${[...(form.groupIds.length ? [`${form.groupIds.length} ${form.groupIds.length === 1 ? "group" : "groups"}`] : []), ...(form.episodeIds.length ? [`${form.episodeIds.length} ${form.episodeIds.length === 1 ? "episode" : "episodes"}`] : [])].join(" and ")} for them, ${howLong(endOfDay(form.until))}.` : "It doesn't open any episodes."}</p>
        <div class="actions"><button class="primary" disabled={busy} onClick={save}>Save tag</button><button class="quiet" onClick={() => setChecking(false)}>Go back</button></div>
        {problem && <Problem message={problem} />}
      </div>
    );
  }
  return (
    <form class="narrow" onSubmit={(event) => { event.preventDefault(); setChecking(true); scrollTo(0, 0); }}>
      <p><Link to="/admin/tags">Tags</Link></p>
      <h1>{old ? "Edit tag" : "New tag"}</h1>
      <label>Name<input required maxLength={40} value={form.name} onInput={(event) => setForm({ ...form, name: event.currentTarget.value })} /><span class="meta">Only you see this.</span></label>
      <h2>People</h2>
      <PeoplePicker chosen={people} onChange={setPeople} />
      <h2>What it opens (optional)</h2>
      <OpensPicker value={form} onChange={(opens) => setForm({ ...form, ...opens })} />
      {opening && <label>Last day<input type="date" value={form.until} onInput={(event) => setForm({ ...form, until: event.currentTarget.value })} /><span class="meta">Leave empty for no end date.</span></label>}
      <div class="actions"><button class="primary">Continue</button>{old && <Delete busy={busy} warning={`This takes the tag off ${peopleCount(old.people)} and closes what it opened. Anything they paid for, or you gave them directly, stays.`} onDelete={() => run(() => api(`/admin/tags/${id}`, { method: "DELETE" }))} />}</div>
    </form>
  );
}

function describe(filter: PeopleFilter, tags: Tag[], topics: Topic[]): string {
  return [
    filter.level && LEVELS[filter.level], filter.activity && ACTIVITY[filter.activity],
    filter.tagId && `Tag: ${tags.find(({ id }) => id === filter.tagId)?.name ?? "deleted"}`, filter.topicId && `Topic: ${topics.find(({ id }) => id === filter.topicId)?.name ?? "deleted"}`,
  ].filter(Boolean).join(" · ");
}

export function SegmentsPage() {
  useTitle("Segments");
  const { data, error, reload } = useApi<Segment[]>("/admin/segments");
  const tags = useApi<Tag[]>("/admin/tags").data ?? [];
  const topics = useApi<Topic[]>("/topics").data ?? [];
  return (
    <>
      <h1>Members</h1>
      <MemberViews here="segments" />
      <p>Groups that fill themselves from rules you choose. People move in and out as they listen.</p>
      <div class="actions"><Link to="/admin/segments/new" class="primary">New segment</Link></div>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.length === 0 ? <Empty title="No segments yet">For example, free listeners who were active this month.</Empty>
        : <ul class="episodes">{data.map((segment) => <li class="episode" key={segment.id}><div class="about"><Link to={`/admin/segments/${segment.id}`} class="name">{segment.name}</Link><p class="meta">{peopleCount(segment.people)} now · {describe(segment.filter, tags, topics)}</p></div></li>)}</ul>}
    </>
  );
}

export function SegmentPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<Segment[]>("/admin/segments");
  const tags = useApi<Tag[]>("/admin/tags").data ?? [];
  const [form, setForm] = useState<{ name: string; filter: PeopleFilter } | null>(null);
  const [tagId, setTagId] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const { busy, problem, run } = useSaving("/admin/segments");
  const [newId] = useState(() => crypto.randomUUID());
  const old = data?.find((segment) => segment.id === id);
  useEffect(() => { if (data && (old || isNew(id))) setForm({ name: old?.name ?? "", filter: old?.filter ?? ANYONE }); }, [data]);
  const inside = useApi<Person[]>(form ? `/admin/people?${new URLSearchParams({ ...form.filter })}` : null).data;
  useTitle(old?.name ?? "New segment");
  if (error) return <Problem message={error} retry={reload} />;
  if (data && !old && !isNew(id)) return <Empty title="That segment isn't here any more">Go back to <Link to="/admin/segments">segments</Link>.</Empty>;
  if (!form) return <Loading />;
  const empty = !Object.values(form.filter).some(Boolean);
  const tag = tags.find((one) => one.id === tagId);
  return (
    <form class="narrow" onSubmit={(event) => { event.preventDefault(); void run(() => api(`/admin/segments/${old?.id ?? newId}`, { method: "PUT", body: form })); }}>
      <p><Link to="/admin/segments">Segments</Link></p>
      <h1>{old ? "Edit segment" : "New segment"}</h1>
      <label>Name<input required maxLength={40} value={form.name} onInput={(event) => setForm({ ...form, name: event.currentTarget.value })} /></label>
      <h2>Rules</h2>
      <p class="meta">People must match every rule. Listening is added up overnight.</p>
      <Filters filter={form.filter} onChange={(filter) => { setDone(null); setForm({ ...form, filter }); }} withSegments={false} />
      <p role="status"><strong>{empty ? "Choose at least one rule." : inside ? `${peopleCount(inside.length)} right now` : "Counting"}</strong></p>
      {!empty && inside && inside.length > 0 && <p class="meta">{inside.slice(0, 20).map(({ name, email }) => name ?? email).join(", ")}{inside.length > 20 && ` and ${(inside.length - 20).toLocaleString()} more`}</p>}
      <div class="actions"><button class="primary" disabled={busy || empty}>Save</button>{old && <Delete busy={busy} warning="Nobody loses anything. Notifications waiting for this segment won't reach anyone." onDelete={() => run(() => api(`/admin/segments/${id}`, { method: "DELETE" }))} />}</div>
      {!empty && inside && inside.length > 0 && tags.length > 0 && (
        <>
          <h2>Tag everyone here now</h2>
          <p class="meta">A segment doesn't open episodes, because people could lose one part-way through. A tag stays on them until you take it off.</p>
          <div class="own">
            <select aria-label="Tag to add" value={tagId} onChange={(event) => { setTagId(event.currentTarget.value); setDone(null); }}><option value="">Choose a tag</option>{tags.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select>
            <button type="button" class="quiet" disabled={busy || !tag} onClick={() => run(async () => { await api(`/admin/tags/${tagId}/people`, { method: "POST", body: { userIds: inside.map((one) => one.id), on: true } }); setDone(`${tag!.name} is now on ${peopleCount(inside.length)}.`); }, false)}>Tag {inside.length.toLocaleString()}</button>
          </div>
          {tag && tag.groups.length + tag.episodes.length > 0 && <p class="meta">This tag opens {whatOpens({ ...tag, tier: null })} for them.</p>}
        </>
      )}
      {done && <p role="status">{done}</p>}
      {problem && <Problem message={problem} />}
    </form>
  );
}
