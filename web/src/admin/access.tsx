import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { GivenAccess } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";

const tierName = (id: string) => brand.tiers.find((tier) => tier.id === id)?.name ?? "No longer offered";

function about({ tier, expiresAt, joined }: GivenAccess): string {
  const until = expiresAt === null ? "no end date" : `${expiresAt > Date.now() ? "until" : "ended"} ${date(expiresAt)}`;
  return `${tierName(tier)} · ${until}${joined ? "" : " · hasn't joined yet"}`;
}

export function AdminAccessPage() {
  useTitle("Private access");
  const { data, error, reload } = useApi<GivenAccess[]>("/admin/access");
  const [email, setEmail] = useState("");
  const [tier, setTier] = useState(brand.tiers[0]!.id);
  const [until, setUntil] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = (work: Promise<unknown>, message: string) => work.then(() => { setProblem(null); setDone(message); reload(); return true; }, (failure: Error) => { setDone(null); setProblem(failure.message); return false; });

  const give = async (event: Event) => {
    event.preventDefault();
    const to = email.trim().toLowerCase();
    // The chosen day is the last one, so access ends as that day does here.
    const expiresAt = until ? new Date(`${until}T23:59:59`).getTime() : null;
    if (await run(api("/admin/access", { method: "POST", body: { email: to, tier, expiresAt } }), `${to} now has access. Tell them to sign in with that email.`)) { setEmail(""); setUntil(""); }
  };
  return (
    <>
      <p><Link to="/admin">Manage</Link></p>
      <h1>Private access</h1>
      <p>Give someone access without payment. If they haven't joined yet, it starts when they sign in with this email. The app doesn't email them, so let them know yourself.</p>
      <form class="narrow" onSubmit={give}>
        <label>Email<input type="email" required maxLength={254} autocomplete="off" value={email} onInput={(event) => setEmail(event.currentTarget.value)} /></label>
        {brand.tiers.length > 1 && <label>Level<select value={tier} onChange={(event) => setTier(event.currentTarget.value)}>{brand.tiers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>}
        <label>Last day<input type="date" value={until} onInput={(event) => setUntil(event.currentTarget.value)} /><span class="meta">Leave empty for no end date.</span></label>
        <button class="primary">Give access</button>
      </form>
      {done && <p role="status">{done}</p>}
      {(error ?? problem) && <Problem message={(error ?? problem)!} retry={error ? reload : undefined} />}
      <h2>People with private access</h2>
      {!data ? !error && <Loading /> : data.length === 0 ? <Empty title="Nobody yet">People you give access to will appear here.</Empty> : (
        <ul class="episodes">
          {data.map((given) => (
            <li class="episode" key={given.id}>
              <div class="about"><span class="name">{given.email}</span><p class="meta">{about(given)}</p></div>
              {removing === given.id
                ? <><button class="quiet" onClick={() => setRemoving(null)}>Keep</button><button class="quiet danger" onClick={() => run(api(`/admin/access/${given.id}`, { method: "DELETE" }), `${given.email} no longer has private access.`).then(() => setRemoving(null))}>Remove access</button></>
                : <button class="quiet" aria-label={`Remove ${given.email}`} onClick={() => { setDone(null); setRemoving(given.id); }}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
