import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { Given, Person } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { go, Link } from "../router";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";
import { endOfDay, OpensPicker, peopleCount, PeoplePicker } from "./pick";

const tierName = (id: string) => brand.tiers.find((tier) => tier.id === id)?.name ?? "No longer offered";
const NAMES_SHOWN = 5;

export function whatOpens({ tier, groups, episodes }: Pick<Given, "tier" | "groups" | "episodes">): string {
  return [...(tier ? [tierName(tier)] : []), ...groups.map(({ name }) => name), ...episodes.map(({ name }) => name)].join(", ") || "Nothing any more";
}
export const howLong = (expiresAt: number | null) => (expiresAt === null ? "no end date" : `${expiresAt > Date.now() ? "until" : "ended"} ${date(expiresAt)}`);

function listNames(people: { name: string | null; email: string }[]): string {
  const names = people.slice(0, NAMES_SHOWN).map(({ name, email }) => name ?? email).join(", ");
  return people.length > NAMES_SHOWN ? `${names} and ${(people.length - NAMES_SHOWN).toLocaleString()} more` : names;
}

export function AdminAccessPage() {
  useTitle("Access");
  const { data, error, reload } = useApi<Given[]>("/admin/access");
  const [removing, setRemoving] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = (given: Given) => api(`/admin/access/${given.id}`, { method: "DELETE" }).then(
    () => { setProblem(null); setRemoving(null); setDone(`${listNames(given.people)} no longer ${given.people.length === 1 ? "has" : "have"} this access.`); reload(); },
    (failure: Error) => setProblem(failure.message),
  );
  return (
    <>
      <h1>Access</h1>
      <p>Open paid episodes for people without payment. You can also open episodes for everyone with a tag.</p>
      <div class="actions"><Link to="/admin/access/new" class="primary">Give access</Link><Link to="/admin/groups" class="quiet">Groups of episodes</Link><Link to="/admin/tags" class="quiet">Tags</Link></div>
      {done && <p role="status">{done}</p>}
      {(error ?? problem) && <Problem message={(error ?? problem)!} retry={error ? reload : undefined} />}
      <h2>Access you've given</h2>
      {!data ? !error && <Loading /> : data.length === 0 ? <Empty title="None yet">People you give access to will appear here.</Empty> : (
        <ul class="episodes">
          {data.map((given) => {
            const waiting = given.people.filter(({ joined }) => !joined).length;
            return (
              <li class="episode" key={given.id}>
                <div class="about">
                  <span class="name">{listNames(given.people)}</span>
                  <p class="meta">{whatOpens(given)} · {howLong(given.expiresAt)}</p>
                  {waiting > 0 && <p class="meta">{given.people.length === 1 ? "Hasn't joined yet" : `${peopleCount(waiting)} haven't joined yet`}</p>}
                  {removing === given.id && <p class="meta">Remove this for {peopleCount(given.people.length)}? Anything a tag opens or they paid for stays.</p>}
                </div>
                {removing === given.id
                  ? <><button class="quiet" onClick={() => setRemoving(null)}>Keep</button><button class="quiet danger" onClick={() => remove(given)}>Remove access</button></>
                  : <button class="quiet" aria-label={`Remove ${listNames(given.people)}`} onClick={() => { setDone(null); setRemoving(given.id); }}>Remove</button>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function GiveAccessPage() {
  useTitle("Give access");
  const [people, setPeople] = useState<Person[]>([]);
  const [tier, setTier] = useState("");
  const [opens, setOpens] = useState({ groupIds: [] as string[], episodeIds: [] as string[] });
  const [until, setUntil] = useState("");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const what = [...(tier ? [`${tierName(tier)} level`] : []), ...(opens.groupIds.length ? [opens.groupIds.length === 1 ? "1 group of episodes" : `${opens.groupIds.length} groups of episodes`] : []), ...(opens.episodeIds.length ? [opens.episodeIds.length === 1 ? "1 episode" : `${opens.episodeIds.length} episodes`] : [])];
  const give = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api("/admin/access", { method: "POST", body: { emails: people.map(({ email }) => email), tier: tier || null, ...opens, expiresAt: endOfDay(until) } });
      go("/admin/access");
    } catch (failure) {
      setProblem((failure as Error).message);
      setBusy(false);
    }
  };
  if (checking) {
    return (
      <div class="narrow">
        <h1>Give access to {peopleCount(people.length)}?</h1>
        <p>{people.map(({ name, email }) => name ?? email).slice(0, 30).join(", ")}{people.length > 30 && ` and ${people.length - 30} more`}</p>
        <p><strong>Opens:</strong> {what.join(", ")}</p>
        <p><strong>For:</strong> {howLong(endOfDay(until))}</p>
        <p class="meta">This is only for the people listed here, so it won't change if a segment or tag does. The app doesn't tell them, so let them know yourself.</p>
        <div class="actions"><button class="primary" disabled={busy} onClick={give}>Give access</button><button class="quiet" onClick={() => setChecking(false)}>Go back</button></div>
        {problem && <Problem message={problem} />}
      </div>
    );
  }
  return (
    <form class="narrow" onSubmit={(event) => { event.preventDefault(); setChecking(true); scrollTo(0, 0); }}>
      <p><Link to="/admin/access">Access</Link></p>
      <h1>Give access</h1>
      <h2>1. Who</h2>
      <PeoplePicker chosen={people} onChange={setPeople} canAdd />
      <h2>2. What</h2>
      <label>Whole level<select value={tier} onChange={(event) => setTier(event.currentTarget.value)}><option value="">None, only what I tick below</option>{brand.tiers.map(({ id, name }) => <option key={id} value={id}>{name}, which opens everything at that level</option>)}</select></label>
      <OpensPicker value={opens} onChange={setOpens} />
      <h2>3. How long</h2>
      <label>Last day<input type="date" value={until} onInput={(event) => setUntil(event.currentTarget.value)} /><span class="meta">Leave empty for no end date.</span></label>
      <button class="primary" disabled={people.length === 0 || what.length === 0}>Continue</button>
      {(people.length === 0 || what.length === 0) && <p class="meta">{people.length === 0 ? "Tick at least one person." : "Choose what to open."}</p>}
    </form>
  );
}
