import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { PeopleFilter, Member, MemberDetail, MemberPage, Tag } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Empty, Loading, Problem, Slide, useTitle } from "../ui";
import { howLong, whatOpens } from "./access";
import { MemberViews } from "./groups";
import { ANYONE, Filters, PAYING, peopleCount } from "./pick";

const PER_PAGE = 50;

function level({ access: given, paid }: Member): string {
  const nameOf = (id: string) => brand.tiers.find((tier) => tier.id === id)?.name;
  // Someone can pay for one level and be given a higher one.
  const rank = (id: string) => brand.tiers.findIndex((tier) => tier.id === id);
  if (paid && !(given && rank(given.tier) > rank(paid.tier))) return `${nameOf(paid.tier)}, ${paid.isTrial ? "on a free trial" : `paying by the ${paid.period}`}`;
  if (!given) return "Free";
  const name = nameOf(given.tier);
  return `${name}, given by you${given.expiresAt === null ? "" : ` until ${date(given.expiresAt)}`}`;
}

const WAYS: PeopleFilter["paying"][] = ["", "any", "subscription", "once", "trial", "past"];

/** Shows at a glance how someone pays. */
function PayMarks({ paid, bought }: Member) {
  if (!paid && bought.length === 0) return null;
  return <p class="marks">{paid && <span>{paid.isTrial ? "Free trial" : "Subscription"}</span>}{bought.length > 0 && <span>One-time purchase</span>}</p>;
}

export function AdminMembersPage() {
  useTitle("Members");
  const [typed, setTyped] = useState("");
  const [filter, setFilter] = useState(ANYONE);
  const [page, setPage] = useState(0);
  // Waits for a pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => { setFilter((current) => ({ ...current, find: typed })); setPage(0); }, 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const { data, error, reload } = useApi<MemberPage>(`/admin/members?${new URLSearchParams({ ...filter, page: String(page) })}`);
  // Kept while the next list loads, so the row doesn't jump.
  const [counts, setCounts] = useState<MemberPage["paying"] | null>(null);
  useEffect(() => { if (data) setCounts(data.paying); }, [data]);
  return (
    <>
      <h1>Members</h1>
      <MemberViews here="members" />
      <p>Everyone with an account, newest first. What people write in their reflections is private, so it never appears here.</p>
      <label>Find by name, email or tag<input type="search" value={typed} onInput={(event) => setTyped(event.currentTarget.value)} /></label>
      {counts && (
        <Slide class="chips views" label="Paying">
          {WAYS.map((way) => <button key={way} class="chip" aria-pressed={filter.paying === way} onClick={() => { setFilter({ ...filter, paying: way }); setPage(0); }}>{way === "" ? "Everyone" : PAYING[way]} <small>{counts[way || "all"].toLocaleString()}</small></button>)}
        </Slide>
      )}
      <Filters filter={filter} withPaying={false} onChange={(next) => { setFilter(next); setPage(0); }} />
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.members.length === 0
        ? <Empty title="Nobody to show">{Object.values(filter).some(Boolean) ? "Try a different search." : "People appear here once they sign up."}</Empty> : (
          <>
            <p class="meta" role="status">{peopleCount(data.total)}</p>
            <ul class="episodes">
              {data.members.map((member) => (
                <li class="episode" key={member.id}>
                  <div class="about">
                    <Link to={`/admin/members/${member.id}`} class="name">{member.name ?? member.email}</Link>
                    {member.name && <p class="meta">{member.email}</p>}
                    <PayMarks {...member} />
                    <p class="meta">{level(member)} · joined {date(member.joinedAt)}</p>
                    <p class="meta">{member.lastActiveAt === null ? "Hasn't listened yet" : `Last listened ${date(member.lastActiveAt)} · ${member.minutes.toLocaleString()} minutes · ${member.finished.toLocaleString()} finished`}</p>
                    {member.tags.length > 0 && <p class="meta">{member.tags.map(({ name }) => name).join(", ")}</p>}
                  </div>
                </li>
              ))}
            </ul>
            {data.total > PER_PAGE && (
              <div class="actions">
                <button class="quiet" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
                <button class="quiet" disabled={(page + 1) * PER_PAGE >= data.total} onClick={() => setPage(page + 1)}>Older</button>
              </div>
            )}
            <p class="meta">Listening is added up overnight.</p>
          </>
        )}
    </>
  );
}

export function MemberPageFor({ id }: { id: string }) {
  const { data, error, reload } = useApi<MemberDetail>(`/admin/members/${id}`);
  const tags = useApi<Tag[]>("/admin/tags").data ?? [];
  const [problem, setProblem] = useState<string | null>(null);
  const run = (work: Promise<unknown>) => work.then(() => { setProblem(null); reload(); }, (failure: Error) => setProblem(failure.message));
  useTitle(data?.name ?? data?.email ?? "Members");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const row = (label: string, value: string) => <div><dt>{label}</dt><dd>{value}</dd></div>;
  return (
    <div class="narrow">
      <h1>{data.name ?? data.email}</h1>
      {data.name && <p class="meta">{data.email}</p>}
      <div class="actions"><Link to={`/admin/messages/${id}`} class="quiet">Send a message</Link></div>
      <dl class="facts">
        {row("Level", level(data))}
        {data.bought.length > 0 && row("Bought once", data.bought.join(", "))}
        {row("Joined", date(data.joinedAt))}
        {row("Last listened", data.lastActiveAt === null ? "Not yet" : date(data.lastActiveAt))}
        {row("Listened in all", `${data.minutes.toLocaleString()} minutes, ${data.finished.toLocaleString()} finished`)}
        {row("Topics", data.topics.join(", ") || "None chosen")}
        {row("Marketing emails", data.emailConsent ? "Agreed" : "No, so don't email them news or offers")}
        {row("Notifications", data.notifications ? "On" : "Off")}
      </dl>
      <h2>Tags</h2>
      {tags.length === 0 ? <p><Link to="/admin/tags/new">Make your first tag</Link></p> : (
        <div class="chips" role="group" aria-label="Tags">
          {tags.map((tag) => {
            const on = data.tags.some((one) => one.id === tag.id);
            return <button key={tag.id} class="chip" aria-pressed={on} onClick={() => run(api(`/admin/tags/${tag.id}/people`, { method: "POST", body: { userIds: [id], on: !on } }))}>{tag.name}</button>;
          })}
        </div>
      )}
      <h2>Access you've given</h2>
      {data.given.length === 0 ? <p class="meta">None. <Link to="/admin/access/new">Give access</Link></p> : (
        <ul class="episodes">
          {data.given.map((given) => (
            <li class="episode" key={given.id}><div class="about"><span class="name">{whatOpens(given)}</span><p class="meta">{howLong(given.expiresAt)}{given.people.length > 1 && ` · given to ${peopleCount(given.people.length)} together`}</p></div>
              <button class="quiet" aria-label={`Remove ${whatOpens(given)}`} onClick={() => run(api(`/admin/access/${given.id}?email=${encodeURIComponent(data.email.toLowerCase())}`, { method: "DELETE" }))}>Remove</button></li>
          ))}
        </ul>
      )}
      {problem && <Problem message={problem} />}
      <p class="meta">What they write in their reflections is private, so it isn't shown.</p>
    </div>
  );
}
