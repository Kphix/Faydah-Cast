import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Member, MemberPage } from "../../../shared/types";
import { date } from "../format";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";

const PER_PAGE = 50;

function level({ access: given }: Member): string {
  if (!given) return "Free";
  const name = brand.tiers.find((tier) => tier.id === given.tier)?.name;
  return `${name}, given by you${given.expiresAt === null ? "" : ` until ${date(given.expiresAt)}`}`;
}

export function AdminMembersPage() {
  useTitle("Members");
  const [typed, setTyped] = useState("");
  const [find, setFind] = useState("");
  const [access, setAccess] = useState<"" | "yes" | "no">("");
  const [page, setPage] = useState(0);
  // Waits for a pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => { setFind(typed); setPage(0); }, 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const { data, error, reload } = useApi<MemberPage>(`/admin/members?${new URLSearchParams({ find, access, page: String(page) })}`);
  return (
    <>
      <h1>Members</h1>
      <p>Everyone with an account, newest first. What people write in their reflections is private, so it never appears here.</p>
      <label>Find by email or name<input type="search" value={typed} onInput={(event) => setTyped(event.currentTarget.value)} /></label>
      <div class="chips" role="group" aria-label="Show">
        {([["", "Everyone"], ["yes", "Members"], ["no", "Free"]] as const).map(([value, label]) => <button key={value} class="chip" aria-pressed={access === value} onClick={() => { setAccess(value); setPage(0); }}>{label}</button>)}
      </div>
      {error ? <Problem message={error} retry={reload} /> : !data ? <Loading /> : data.members.length === 0
        ? <Empty title="Nobody to show">{find || access ? "Try a different search." : "People appear here once they sign up."}</Empty> : (
          <>
            <p class="meta" role="status">{data.total === 1 ? "1 person" : `${data.total.toLocaleString()} people`}</p>
            <ul class="episodes">
              {data.members.map((member) => (
                <li class="episode" key={member.id}>
                  <div class="about">
                    <span class="name">{member.name ?? member.email}</span>
                    {member.name && <p class="meta">{member.email}</p>}
                    <p class="meta">{level(member)} · joined {date(member.joinedAt)}</p>
                    <p class="meta">{member.lastActiveAt === null ? "Hasn't listened yet" : `Last listened ${date(member.lastActiveAt)} · ${member.minutes.toLocaleString()} minutes · ${member.finished.toLocaleString()} finished`}</p>
                    <p class="meta">Marketing emails: {member.emailConsent ? "yes" : "no"} · Notifications: {member.notifications ? "on" : "off"}</p>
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
            <p class="meta">Listening is added up overnight. Only email people about news and offers if marketing emails says yes.</p>
          </>
        )}
    </>
  );
}
