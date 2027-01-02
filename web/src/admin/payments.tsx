import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { leaving } from "../../../brand/leaving";
import type { AdminPrice, Leaving, PaymentsPage, Sale } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { opensAt } from "../levels";
import { Link } from "../router";
import { money } from "../shop";
import { useApi } from "../state";
import { Loading, Problem, useTitle } from "../ui";

const LABEL = { once: "Price", month: "Price a month", year: "Price a year" };

function PriceField({ kind, id, price }: { kind: string; id: string; price: AdminPrice }) {
  const [typed, setTyped] = useState(price.amount === null ? "" : (price.amount / 100).toFixed(2));
  const [days, setDays] = useState(String(price.trialDays));
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const save = async (event: Event) => {
    event.preventDefault();
    try {
      const amount = typed.trim() === "" ? null : Math.round(Number(typed) * 100);
      await api(`/admin/prices/${kind}/${id}`, { method: "PUT", body: { period: price.period, amount, trialDays: Number(days) } });
      setNote({ text: amount === null ? "Not for sale this way." : "Saved.", bad: false });
    } catch (problem) {
      setNote({ text: (problem as Error).message, bad: true });
    }
  };
  return (
    <form class="stack" onSubmit={save}>
      <label>{LABEL[price.period]} ({brand.payments.currency.toUpperCase()})<input inputMode="decimal" type="number" min={0.5} max={10000} step={0.01} value={typed} onInput={(event) => { setTyped(event.currentTarget.value); setNote(null); }} /></label>
      {price.period !== "once" && <label>Free days to try it<input type="number" min={0} max={90} value={days} onInput={(event) => { setDays(event.currentTarget.value); setNote(null); }} /></label>}
      <div class="actions"><button class="quiet">Save price</button></div>
      {note && (note.bad ? <Problem message={note.text} /> : <p role="status">{note.text}</p>)}
    </form>
  );
}

/** The prices of one episode, one show or one level. Emptying a box takes it off sale. */
export function PriceFields({ kind, id, note }: { kind: "episode" | "show" | "tier"; id: string; note: string }) {
  const { data, error, reload } = useApi<AdminPrice[]>(`/admin/prices/${kind}/${id}`);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  return <><p class="meta">{note}</p>{data.map((price) => <PriceField key={price.period} kind={kind} id={id} price={price} />)}</>;
}

function Connection({ data, reload }: { data: PaymentsPage; reload: () => void }) {
  const [emails, setEmails] = useState(data.testers.join(", "));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      setNote({ text: done, bad: false });
      reload();
    } catch (problem) {
      setNote({ text: (problem as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const said = note && (note.bad ? <Problem message={note.text} /> : <p role="status">{note.text}</p>);
  if (data.key === "none") {
    return <section class="offer"><h2>Not connected to Stripe</h2><p>Save your Stripe secret key in Cloudflare as STRIPE_SECRET_KEY, then come back here. You can set your prices already.</p></section>;
  }
  if (!data.connected) {
    return (
      <section class="offer">
        <h2>Your Stripe key is saved</h2>
        <p>One tap finishes it, so Stripe tells the app when someone pays, cancels or gets a refund.</p>
        <div class="actions"><button class="primary" disabled={busy} onClick={() => run(() => api("/admin/payments/connect", { method: "POST", body: {} }), "Connected.")}>Connect Stripe</button></div>
        {said}
      </section>
    );
  }
  if (data.key === "live") return null;
  return (
    <section class="offer">
      <h2>Test mode</h2>
      <p>No real money moves, and only the people you name here can buy. You can't test as yourself, because everything is already open to you. Use another email of yours.</p>
      <form class="stack" onSubmit={(event) => { event.preventDefault(); void run(() => api("/admin/payments/testers", { method: "PUT", body: { emails: emails.split(/[\s,;]+/).filter(Boolean) } }), "Saved."); }}>
        <label>Testers' emails<input value={emails} onInput={(event) => setEmails(event.currentTarget.value)} /></label>
        <p class="meta">They pay with the card 4242 4242 4242 4242, any future date and any three digits.</p>
        <div class="actions"><button class="primary" disabled={busy}>Save testers</button></div>
      </form>
      {said}
    </section>
  );
}

function outcome({ status, refunded, amount, currency }: Sale): string {
  if (status === "disputed") return " · disputed by their bank, so it is locked";
  if (status === "refunded") return " · refunded, so it is locked";
  return refunded > 0 && refunded < amount ? ` · ${money(refunded, currency)} refunded` : "";
}

const reasonName = (id: string) => leaving.reasons.find((one) => one.id === id)?.name ?? (id ? "An older reason" : "Didn't say");

function WhyTheyLeave({ data }: { data: Leaving }) {
  return (
    <>
      <h2>Why members leave</h2>
      {data.reasons.length === 0 ? <p class="meta">Nobody has cancelled in the app yet. Their reasons will appear here.</p> : (
        <>
          <div class="scroll"><table>
            <thead><tr><th>Reason</th><th>Cancelled</th><th>Stayed</th></tr></thead>
            <tbody>{data.reasons.map((row) => <tr key={row.reason}><th scope="row">{reasonName(row.reason)}</th><td>{row.cancelled.toLocaleString()}</td><td>{row.stayed.toLocaleString()}</td></tr>)}</tbody>
          </table></div>
          <p class="meta">Stayed means they told you a concern and kept their membership. {data.cameBack === 1 ? "1 person" : `${data.cameBack.toLocaleString()} people`} cancelled and came back.</p>
          <ul class="episodes">
            {data.answers.map((one) => (
              <li class="episode" key={one.id}><div class="about">
                <span class="name">{reasonName(one.reason)}</span>
                {one.note && <p dir="auto">{one.note}</p>}
                <p class="meta">{one.userId ? <Link to={`/admin/members/${one.userId}`}>{one.who}</Link> : "Deleted account"} · {date(one.at)} · {one.cancelled ? "cancelled" : "stayed"}</p>
              </div>{one.userId && <Link to={`/admin/messages/${one.userId}`} class="quiet" aria-label={`Write to ${one.who}`}>Write</Link>}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** What to know before putting a higher level on sale. */
const LevelNote = ({ id, name, below }: { id: string; name: string; below: string }) => (
  <p>{opensAt(id).length === 0 && `Nothing in the app is only for ${name} yet, so leave its prices empty until something is. `}Listeners see {name} once it has a price. It includes everything in {below}. Someone who pays for {below} by the month can move up if {name} has a monthly price, and the same goes for a yearly one. They pay only the difference for the time left.</p>
);

export function AdminPaymentsPage() {
  useTitle("Payments");
  const { data, error, reload } = useApi<PaymentsPage>("/admin/payments");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const figure = (label: string, value: string) => <div><dt>{label}</dt><dd>{value}</dd></div>;
  return (
    <>
      <h1>Payments</h1>
      <Connection key={String(data.connected)} data={data} reload={reload} />
      <dl class="figures">
        {figure("This month", money(data.thisMonth, data.currency))}{figure("In all", money(data.inAll, data.currency))}
        {figure("Paying members", (data.subscribers - data.trials).toLocaleString())}{figure("Trying it free", data.trials.toLocaleString())}
      </dl>
      <p class="meta">Money in, less refunds, before Stripe's fees.{data.key === "test" && " These are test payments, not real ones."}</p>
      {brand.tiers.map(({ id, name }, i) => <section key={id} aria-label={name}><h2>Membership: {name}</h2>{i > 0 && <LevelNote id={id} name={name} below={brand.tiers[i - 1]!.name} />}<PriceFields kind="tier" id={id} note="A new price is for new members. People who already pay keep theirs. Leave a box empty to not offer it." /></section>)}
      <h2>One episode or show</h2>
      <p>Open it from <Link to="/admin/shows">your shows</Link> to set its price.</p>
      <WhyTheyLeave data={data.leaving} />
      <h2>Payments received</h2>
      {data.sales.length === 0 ? <p class="meta">None yet.</p> : (
        <ul class="episodes">
          {data.sales.map((sale) => (
            <li class="episode" key={sale.id}><div class="about">
              <span class="name">{money(sale.amount, sale.currency)}, {sale.title}</span>
              <p class="meta">{sale.userId ? <Link to={`/admin/members/${sale.userId}`}>{sale.who}</Link> : "Deleted account"} · {date(sale.paidAt)}{sale.period !== "once" && ` · each ${sale.period}`}{outcome(sale)}</p>
            </div></li>
          ))}
        </ul>
      )}
      <p class="meta">Listeners are told you send their money back within {brand.payments.refundDays} working days of them asking. To give a refund, open the payment in Stripe. A full refund locks what it opened. To stop a membership from charging again, cancel it in Stripe too. If someone wants their money back after moving up a level, refund that payment, cancel the membership in Stripe, and give them the level they had under <Link to="/admin/access">Private access</Link> until the time they paid for runs out.</p>
    </>
  );
}
